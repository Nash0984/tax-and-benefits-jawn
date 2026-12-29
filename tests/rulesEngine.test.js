import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { runZ3 } from '../src/rules/z3Engine.js';
import { calculateSnapBenefit } from '../src/calculation/calculateSnapBenefit.js';
import { findRuleSet, loadRuleSets } from '../src/calculation/snapRules.js';
import { createRulesEngine } from '../src/rules/rulesEngine.js';
import { createAiProviderRegistry } from '../src/ai/providerRegistry.js';
import {
  DEFAULT_SNAP_INCOME_EVIDENCE_POLICY,
  evaluateExtractionCandidate,
  evaluateIncomeEvidence,
} from '../src/income/incomeEvidence.js';
import { startTestServer } from './helpers/startTestServer.js';

const lockedZ3Package = JSON.parse(readFileSync(new URL('../node_modules/z3-solver/package.json', import.meta.url), 'utf8'));
const lockedZ3VersionPattern = new RegExp(lockedZ3Package.version.replaceAll('.', '\\.'));
const rules = findRuleSet(loadRuleSets(fileURLToPath(new URL('../rules/', import.meta.url))), 'SNAP', '2026-01-15');
const base = { householdSize: 1, hasElderlyOrDisabledMember: false, categoricallyEligible: false,
  earnedIncome: 0, unearnedIncome: 0, dependentCare: 0, medicalExpenses: 0, shelterCosts: 0, initialMonth: true };

test('real Z3 independently derives SNAP thresholds, deductions, rounding and minimum-benefit outcomes', async () => {
  const fixtures = [
    {}, { earnedIncome: 1200 }, { earnedIncome: 1696 }, { earnedIncome: 1697 },
    { householdSize: 3, earnedIncome: 2000, shelterCosts: 1200, dependentCare: 100 },
    { hasElderlyOrDisabledMember: true, unearnedIncome: 1900, medicalExpenses: 400, shelterCosts: 1400 },
    { categoricallyEligible: true, earnedIncome: 8000, initialMonth: false },
    { householdSize: 2, categoricallyEligible: true, earnedIncome: 8000, initialMonth: false },
    { householdSize: 3, categoricallyEligible: true, earnedIncome: 8000 },
    { householdSize: 17, earnedIncome: 1000000 },
    { earnedIncome: 5, unearnedIncome: 209, shelterCosts: 103 },
  ];
  for (const changes of fixtures) {
    const facts = { ...base, ...changes };
    const expected = calculateSnapBenefit(facts, rules);
    const solved = await runZ3({ kind: 'snap', facts, rules });
    assert.equal(solved.status, 'sat');
    assert.equal(solved.uniqueness, 'unsat', 'No different constrained output can satisfy these same facts and rules.');
    assert.match(solved.solver, lockedZ3VersionPattern);
    assert.match(solved.smtlib, /assert/);
    assert.ok(solved.proof);
    assert.match(solved.uniquenessAssertion, /distinct/);
    assert.equal(solved.model.benefit, expected.benefit, JSON.stringify(changes));
    assert.equal(solved.model.net_income, expected.netIncome);
    assert.equal(solved.model.household_share, expected.householdShare);
    assert.equal(solved.model.outcome_code,
      ['benefit', 'not_eligible_gross', 'not_eligible_net', 'no_benefit_initial_month', 'no_benefit'].indexOf(expected.outcome));
  }
});

test('real Z3 and the reference calculation apply the dated 18-plus allotment cap', async () => {
  const fy2027 = findRuleSet(loadRuleSets(fileURLToPath(new URL('../rules/', import.meta.url))), 'SNAP', '2026-10-01');
  for (const householdSize of [17, 18, 30]) {
    const facts = { ...base, householdSize };
    const expected = calculateSnapBenefit(facts, fy2027);
    const solved = await runZ3({ kind: 'snap', facts, rules: fy2027 });
    assert.equal(solved.status, 'sat');
    assert.equal(solved.uniqueness, 'unsat');
    assert.equal(solved.model.benefit, expected.benefit);
    assert.equal(expected.benefit, householdSize === 17 ? 3866 : 3887);
  }
});

test('Z3 candidate evidence can expose a conflict but never turns model confidence into verified income', async () => {
  const item = { grossPayCents: 110000, payFrequency: 'monthly', payPeriodStart: '2026-10-01', payPeriodEnd: '2026-10-31' };
  const matching = await runZ3({ kind: 'candidate', facts: { reportedMonthlyIncome: 1100, candidate: { items: [item] } } });
  assert.equal(matching.model.outcome_code, 2);
  const conflict = await runZ3({ kind: 'candidate', facts: { reportedMonthlyIncome: 1100,
    candidate: { items: [item, { ...item, grossPayCents: 120000 }] } } });
  assert.equal(conflict.model.outcome_code, 1);
});

test('Z3 income checks match the reference on missing, invalid, conflicting and unverified evidence', async () => {
  const evidence = { program: 'SNAP', sourceAdapterId: 'synthetic-source', sourceRecordId: 'test-record',
    sourceEnvironment: 'synthetic', monthlyPay: 1100, sourceVerified: true, periodStart: '2026-10-01', periodEnd: '2026-10-31' };
  for (const candidate of [null, evidence, { ...evidence, program: 'Medicaid' }, { ...evidence, sourceRecordId: null },
    { ...evidence, periodStart: '2026-02-30' }, { ...evidence, monthlyPay: -1 },
    { ...evidence, sourceVerified: false }, { ...evidence, monthlyPay: 1200 }]) {
    const facts = { reportedMonthlyIncome: 1100, evidence: candidate };
    const reference = evaluateIncomeEvidence(facts);
    const result = await runZ3({ kind: 'income', facts });
    assert.equal(result.status, 'sat');
    assert.equal(result.model.outcome_code, ['verified', 'conflict', 'unknown'].indexOf(reference.status));
    assert.ok(result.proof);
  }
});

test('income-policy thresholds are versioned independently and the actual Z3 run records that exact version', async (t) => {
  const app = await startTestServer();
  t.after(() => app.close());
  const policy = { ...structuredClone(DEFAULT_SNAP_INCOME_EVIDENCE_POLICY),
    id: 'snap-income-threshold-test', maximumMonthlyAmount: 900 };
  const facts = { reportedMonthlyIncome: 901, evidence: {
    program: 'SNAP', sourceAdapterId: 'synthetic-source', sourceRecordId: 'test-record',
    sourceEnvironment: 'synthetic', monthlyPay: 901, sourceVerified: true,
    periodStart: '2026-10-01', periodEnd: '2026-10-31',
  } };
  assert.equal(evaluateIncomeEvidence(facts, policy).status, 'unknown');
  const solved = await runZ3({ kind: 'income', facts, rules: policy });
  assert.equal(solved.status, 'sat');
  assert.equal(solved.uniqueness, 'unsat');
  assert.ok(solved.proof);
  assert.equal(solved.model.outcome_code, 2);

  const engine = createRulesEngine({ db: app.db, agencyId: 'synthetic-demo', environment: 'synthetic',
    providerRegistry: createAiProviderRegistry(), incomePolicyForDate: () => policy,
    providerSettings: { read: () => ({
      revision: 0, policy: { enabled: false, profiles: [], taskRoutes: {}, clientOverrides: [] },
    }) } });
  const result = await engine.evaluateIncome({ caseId: app.caseIdFor('4821'), actor: 'synthetic test', facts });
  assert.equal(result.rulesEvaluation.ruleVersion, policy.id);
  assert.equal(result.status, 'unknown');
  const run = app.db.prepare('SELECT * FROM rules_engine_runs WHERE id=?').get(result.rulesEvaluation.id);
  assert.equal(run.rule_version, policy.id);
  assert.deepEqual(JSON.parse(run.input_json).rules, policy);

  const candidateFacts = { reportedMonthlyIncome: 901, candidate: { items: [{
    documentIndex: 0, grossPayCents: 90100, payFrequency: 'monthly',
    payPeriodStart: '2026-10-01', payPeriodEnd: '2026-10-31', payDate: null,
    confidence: 0.99, pageNumber: 1,
  }] } };
  const candidateReference = evaluateExtractionCandidate(candidateFacts, policy);
  const candidateSolver = await runZ3({ kind: 'candidate', facts: candidateFacts, rules: policy });
  assert.equal(candidateReference.status, 'unknown');
  assert.equal(candidateSolver.model.outcome_code, 2);
  const candidateRun = await engine.evaluateCandidate({
    caseId: app.caseIdFor('4821'), actor: 'synthetic test', facts: candidateFacts,
  });
  assert.equal(candidateRun.ruleVersion, policy.id);
  assert.equal(candidateRun.status, 'unknown');
  assert.equal(app.db.prepare('SELECT rule_version FROM rules_engine_runs WHERE id=?').get(candidateRun.rulesEvaluation.id).rule_version, policy.id);
});

test('tenant LLM controls, audit replay, schema rejection, owner recovery and human decisions work together', async (t) => {
  let mode = 'valid';
  const calls = [];
  const app = await startTestServer({ aiProviderAdapters: [{
    id: 'synthetic-rules', displayName: 'Synthetic Rules Reviewer', capabilities: ['text', 'structured-output'],
    tasks: ['explanation'], validateModelId: (id) => id === 'rules-test-v1',
    generate: async (input) => {
      calls.push(input);
      const result = { schemaVersion: 'rules-assistance-v1', summary: 'Review the cited calculation steps before making the staff decision.', flags: [] };
      return mode === 'valid' ? result : { ...result, decision: 'approve' };
    },
  }] });
  t.after(() => app.close());
  const id = app.caseIdFor('4821');
  const first = await app.call(`/api/cases/${id}/evaluate`, { method: 'POST' });
  assert.equal(first.status, 200, first.text);
  assert.equal(first.json.rulesEvaluation.llmStatus, 'disabled');
  assert.equal(calls.length, 0);
  const settings = await app.call('/api/admin/ai-provider-settings');
  const enabled = await app.call('/api/admin/ai-provider-settings', { method: 'PUT', body: {
    ...settings.json.policy, revision: settings.json.revision, enabled: true,
    profiles: [{ profileId: 'rules-review', providerId: 'synthetic-rules', modelId: 'rules-test-v1', enabled: true }],
    taskRoutes: { ...settings.json.policy.taskRoutes, explanation: 'rules-review' },
  } });
  assert.equal(enabled.status, 200, enabled.text);
  const evaluated = await app.call(`/api/cases/${id}/evaluate`, { method: 'POST' });
  assert.equal(evaluated.status, 200, evaluated.text);
  assert.equal(evaluated.json.rulesEvaluation.llmStatus, 'completed');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].input.program, 'SNAP');
  assert.equal(calls[0].input.householdName, undefined);
  assert.equal(calls[0].tools, undefined);
  assert.equal((await app.call('/api/cases')).json.cases.find((c) => c.id === id).status, 'ready');
  const run = await app.call(`/api/cases/${id}/rules-evaluations/${evaluated.json.rulesEvaluation.id}`);
  assert.equal(run.status, 200);
  assert.ok(run.json.solver.smtlib);
  assert.ok(run.json.reference.steps.every((step) => step.cite));
  assert.match(run.json.llm_output_hash, /^[0-9a-f]{64}$/);
  assert.equal((await app.call(`/api/cases/${id}/rules-evaluations/${run.json.id}`, { anonymous: true })).status, 401);
  assert.equal((await app.call(`/api/cases/${app.caseIdFor('4823')}/rules-evaluations/${run.json.id}`)).status, 404);

  mode = 'invalid';
  const failed = await app.call(`/api/cases/${id}/evaluate`, { method: 'POST' });
  // An invalid model answer is discarded and recorded. It must not block the authoritative result.
  assert.equal(failed.status, 200, failed.text);
  assert.equal(failed.json.rulesEvaluation.status, 'completed');
  assert.equal(failed.json.rulesEvaluation.llmStatus, 'failed');
  assert.equal(failed.json.rulesEvaluation.assistanceErrorCode, 'invalid_rules_assistance');
  assert.equal(failed.json.rulesEvaluation.summary, null);
  assert.deepEqual(failed.json.rulesEvaluation.flags, []);
  assert.equal(app.db.prepare('SELECT COUNT(*) AS n FROM decisions WHERE case_id = ?').get(id).n, 0);
  const failedRun = app.db.prepare('SELECT status, llm_status, llm_output_hash FROM rules_engine_runs WHERE id = ?').get(failed.json.rulesEvaluation.id);
  assert.equal(failedRun.status, 'completed');
  assert.equal(failedRun.llm_status, 'failed');
  assert.match(failedRun.llm_output_hash, /^[0-9a-f]{64}$/, 'The rejected output stays recorded for audit.');
  assert.equal((await app.call('/api/session')).status, 200);

  const disabled = await app.call('/api/admin/ai-provider-settings', { method: 'PUT', body: {
    ...enabled.json.policy, revision: enabled.json.revision, enabled: false,
    profiles: enabled.json.policy.profiles.map(({ adapterAvailable, ...profile }) => profile),
  } });
  assert.equal(disabled.status, 200, disabled.text);
  const off = await app.call(`/api/cases/${id}/evaluate`, { method: 'POST' });
  assert.equal(off.status, 200, off.text);
  assert.equal(off.json.rulesEvaluation.llmStatus, 'disabled');
  assert.equal(calls.length, 2, 'No hidden provider call after an explicit toggle off.');
  assert.deepEqual(failed.json.calculation, off.json.calculation, 'The result is identical with assistance on, failed and off.');
  assert.deepEqual(evaluated.json.calculation, off.json.calculation, 'The result is identical with assistance completed and off.');
  const decision = await app.call(`/api/cases/${id}/decision`, { method: 'POST',
    headers: { 'idempotency-key': 'human-rules-decision' }, body: { action: 'approve', amount: off.json.calculation.benefit } });
  assert.equal(decision.status, 201, decision.text);
  assert.ok(decision.json.decision.rulesRunId);
  assert.equal((await app.call('/api/audit/verify')).json.ok, true);
});

test('a model provider outage does not block the rules result or the human decision', async (t) => {
  const app = await startTestServer({ aiProviderAdapters: [{
    id: 'outage-reviewer', displayName: 'Synthetic Outage Reviewer', capabilities: ['text', 'structured-output'],
    tasks: ['explanation'], validateModelId: (id) => id === 'outage-v1',
    generate: async () => { throw Object.assign(new Error('Provider unavailable.'), { code: 'provider_service_error' }); },
  }] });
  t.after(() => app.close());
  const settings = await app.call('/api/admin/ai-provider-settings');
  assert.equal((await app.call('/api/admin/ai-provider-settings', { method: 'PUT', body: {
    ...settings.json.policy, revision: settings.json.revision, enabled: true,
    profiles: [{ profileId: 'outage', providerId: 'outage-reviewer', modelId: 'outage-v1', enabled: true }],
    taskRoutes: { ...settings.json.policy.taskRoutes, explanation: 'outage' },
  } })).status, 200);
  const id = app.caseIdFor('4821');
  const evaluated = await app.call(`/api/cases/${id}/evaluate`, { method: 'POST' });
  assert.equal(evaluated.status, 200, evaluated.text);
  assert.equal(evaluated.json.rulesEvaluation.status, 'completed');
  assert.equal(evaluated.json.rulesEvaluation.llmStatus, 'failed');
  assert.equal(evaluated.json.rulesEvaluation.assistanceErrorCode, 'provider_service_error');
  assert.equal(evaluated.json.rulesEvaluation.errorCode, null);
  assert.equal(evaluated.json.rulesEvaluation.solverStatus, 'sat');
  const decision = await app.call(`/api/cases/${id}/decision`, { method: 'POST',
    headers: { 'idempotency-key': 'outage-human-decision' }, body: { action: 'approve', amount: evaluated.json.calculation.benefit } });
  assert.equal(decision.status, 201, decision.text);
  assert.ok(app.db.prepare("SELECT COUNT(*) AS n FROM audit_log WHERE event = 'ai.rules_assistance_failed'").get().n >= 1,
    'The outage is recorded in the audit log.');
  assert.equal((await app.call('/api/audit/verify')).json.ok, true);
});

test('withdrawn consent during a model call still blocks the evaluation and the decision', async (t) => {
  let applicant;
  let consent;
  const app = await startTestServer({ aiProviderAdapters: [{
    id: 'withdrawal-reviewer', displayName: 'Synthetic Withdrawal Reviewer', capabilities: ['text', 'structured-output'],
    tasks: ['explanation'], validateModelId: (id) => id === 'withdrawal-v1',
    generate: async ({ signal }) => {
      assert.equal((await app.call('/api/applications/4821/income-consent/revoke', {
        method: 'POST', as: applicant.cookie, body: { consentId: consent.json.consentId },
      })).status, 200);
      await new Promise((_resolve, reject) => {
        const abort = () => reject(Object.assign(new Error('The provider request was aborted.'), { code: 'provider_request_aborted' }));
        if (signal.aborted) abort(); else signal.addEventListener('abort', abort, { once: true });
      });
    },
  }] });
  t.after(() => app.close());
  const settings = await app.call('/api/admin/ai-provider-settings');
  assert.equal((await app.call('/api/admin/ai-provider-settings', { method: 'PUT', body: {
    ...settings.json.policy, revision: settings.json.revision, enabled: true,
    profiles: [{ profileId: 'withdrawal', providerId: 'withdrawal-reviewer', modelId: 'withdrawal-v1', enabled: true }],
    taskRoutes: { ...settings.json.policy.taskRoutes, explanation: 'withdrawal' },
  } })).status, 200);
  applicant = await app.applicantSession('4821');
  consent = await app.incomeConsent('4821', 'synthetic_payroll', applicant.cookie);
  assert.equal(consent.status, 201, consent.text);
  const id = app.caseIdFor('4821');
  const blocked = await app.call(`/api/cases/${id}/evaluate`, { method: 'POST' });
  assert.equal(blocked.status, 409, blocked.text);
  assert.equal(blocked.json.error, 'income_consent_required');
  assert.equal(app.db.prepare('SELECT COUNT(*) AS n FROM decisions WHERE case_id = ?').get(id).n, 0);
});

test('a reference calculation disagreement fails closed and is recorded', async (t) => {
  const app = await startTestServer();
  t.after(() => app.close());
  const engine = createRulesEngine({ db: app.db, agencyId: 'synthetic-demo', environment: 'synthetic',
    providerRegistry: createAiProviderRegistry(), providerSettings: { read: () => ({
      revision: 0, policy: { enabled: false, profiles: [], taskRoutes: {}, clientOverrides: [] },
    }) } });
  await assert.rejects(() => engine.evaluateSnap({ caseId: app.caseIdFor('4821'), actor: 'synthetic test',
    facts: base, rules, reference: { ...calculateSnapBenefit(base, rules), benefit: 9999 } }),
  { code: 'rules_implementation_conflict' });
  assert.equal(app.db.prepare("SELECT COUNT(*) AS n FROM rules_engine_runs WHERE status = 'failed'").get().n, 1);
});

test('staff model calls respect later withdrawal and provider-specific renewal and block unmarked data', async (t) => {
  let calls = 0;
  const app = await startTestServer({ aiProviderAdapters: [{
    id: 'consent-reviewer', displayName: 'Synthetic Consent Reviewer', capabilities: ['text', 'structured-output'],
    tasks: ['explanation'], validateModelId: (id) => id === 'review-v1',
    generate: async () => { calls++; return { schemaVersion: 'rules-assistance-v1', summary: 'Check the cited derivation.', flags: [] }; },
  }] });
  t.after(() => app.close());
  const settings = await app.call('/api/admin/ai-provider-settings');
  assert.equal((await app.call('/api/admin/ai-provider-settings', { method: 'PUT', body: {
    ...settings.json.policy, revision: settings.json.revision, enabled: true,
    profiles: [{ profileId: 'review', providerId: 'consent-reviewer', modelId: 'review-v1', enabled: true }],
    taskRoutes: { ...settings.json.policy.taskRoutes, explanation: 'review' },
  } })).status, 200);
  const applicant = await app.applicantSession('4821');
  const consent = await app.incomeConsent('4821', 'synthetic_payroll', applicant.cookie);
  assert.equal(consent.status, 201, consent.text);
  const id = app.caseIdFor('4821');
  assert.equal((await app.call('/api/applications/4821/income-consent/revoke', {
    method: 'POST', as: applicant.cookie, body: { consentId: consent.json.consentId },
  })).status, 200);
  const blocked = await app.call(`/api/cases/${id}/evaluate`, { method: 'POST' });
  assert.equal(blocked.status, 409, blocked.text);
  assert.equal(blocked.json.error, 'income_consent_required');
  assert.equal(calls, 0);
  assert.equal((await app.incomeConsent('4821', 'synthetic_payroll', applicant.cookie)).status, 201);
  assert.equal((await app.call(`/api/cases/${id}/evaluate`, { method: 'POST' })).status, 200);
  assert.equal(calls, 1);
  app.db.prepare('UPDATE cases SET is_synthetic = 0 WHERE id = ?').run(id);
  const realBlocked = await app.call(`/api/cases/${id}/evaluate`, { method: 'POST' });
  assert.equal(realBlocked.status, 503);
  assert.equal(realBlocked.json.error, 'real_data_ai_not_authorized');
  assert.equal(calls, 1);
});
