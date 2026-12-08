import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { findRuleSet, loadRuleSets } from '../src/calculation/snapRules.js';
import { createPolicyControlService } from '../src/rules/policyControlService.js';
import { createIncomePolicyControlService } from '../src/rules/incomePolicyControlService.js';
import { DEFAULT_SNAP_INCOME_EVIDENCE_POLICY } from '../src/income/incomeEvidence.js';
import { validateEditableIncomePolicy } from '../src/rules/policyValidation.js';
import { installedSharedRules } from '../src/rules/shared/release.js';
import { canonicalJson } from '../src/partners/canonicalJson.js';
import { startTestServer, TEST_PASSWORD } from './helpers/startTestServer.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const baseRules = loadRuleSets(join(root, 'rules'));
const baseline = findRuleSet(baseRules, 'SNAP', '2027-01-01');

function annualPolicy() {
  const policy = structuredClone(baseline);
  policy.id = 'snap-fy2028-policy-test';
  policy.effective = { from: '2027-10-01', to: '2028-09-30' };
  policy.sources = [{ title: 'Test fixture source — not verified', url: 'https://www.ecfr.gov/current/title-7/section-273.9' }];
  policy.grossMonthlyIncomeLimit.bySize['1'] += 10;
  return policy;
}

test('policy packages reject out-of-scope fields, unsafe links and unscoped jurisdictions', async (t) => {
  const app = await startTestServer();
  t.after(() => app.close());
  const policy = annualPolicy();
  const extras = await app.call('/api/admin/policies', { method: 'POST', body: { ruleSet: { ...policy, executable: true } } });
  assert.equal(extras.status, 400);
  assert.equal(extras.json.error, 'invalid_policy_package');
  const local = structuredClone(policy);
  local.sources[0].url = 'https://127.0.0.1/internal';
  assert.equal((await app.call('/api/admin/policies', { method: 'POST', body: { ruleSet: local } })).status, 400);
  const otherState = structuredClone(policy);
  otherState.stateCodes = ['AK'];
  assert.equal((await app.call('/api/admin/policies', { method: 'POST', body: { ruleSet: otherState } })).status, 400);
  const worker = await app.signIn('worker', TEST_PASSWORD);
  assert.equal((await app.call('/api/admin/policies', { as: worker.cookie })).status, 403);
});

test('state-scoped document retention requires both federal and state or local sources', () => {
  const policy = {
    ...structuredClone(DEFAULT_SNAP_INCOME_EVIDENCE_POLICY),
    id: 'snap-state-retention-test-v1',
    jurisdictionCode: 'PA',
    documentRetention: {
      retentionMonths: 36,
      afterConsentWithdrawal: 'restrict_staff_access_until_expiry',
      sources: [{
        title: 'Federal SNAP retention minimum',
        url: 'https://www.ecfr.gov/current/title-7/section-272.1',
        level: 'federal',
      }],
    },
  };
  assert.ok(validateEditableIncomePolicy(policy, { jurisdictionCode: 'PA' })
    .some((error) => /state or local retention authority/i.test(error)));
  policy.documentRetention.sources.push({
    title: 'Pennsylvania state records schedule',
    url: 'https://www.pa.gov/',
    level: 'state',
  });
  assert.deepEqual(validateEditableIncomePolicy(policy, { jurisdictionCode: 'PA' }), []);
});

test('income policy scope follows the installed jurisdiction hierarchy, not exact code equality', () => {
  const hierarchy = installedSharedRules();
  const policy = {
    ...structuredClone(DEFAULT_SNAP_INCOME_EVIDENCE_POLICY),
    jurisdictionCode: 'US',
  };
  const options = {
    jurisdictionCode: 'PA',
    isJurisdictionWithin: hierarchy.isJurisdictionWithin,
  };
  assert.deepEqual(validateEditableIncomePolicy(policy, options), []);
  assert.ok(validateEditableIncomePolicy({ ...policy, jurisdictionCode: 'NY' }, options)
    .some((error) => /service area/i.test(error)));
});

test('activating a state income policy preserves the federal policy and exposes the missing relationship', async (t) => {
  const app = await startTestServer({ seedDocumentRetentionPolicy: false });
  t.after(() => app.close());
  const policyService = createIncomePolicyControlService({
    db: app.db, agencyId: 'synthetic-demo', jurisdictionCode: 'MD',
    clock: () => new Date('2026-11-06T15:00:00Z'),
  });
  const federal = {
    ...structuredClone(DEFAULT_SNAP_INCOME_EVIDENCE_POLICY),
    id: 'snap-income-federal-test',
    jurisdictionCode: 'US',
    effective: { from: '2026-01-01', to: '2027-12-31' },
  };
  const state = {
    ...structuredClone(DEFAULT_SNAP_INCOME_EVIDENCE_POLICY),
    id: 'snap-income-state-test',
    jurisdictionCode: 'MD',
    effective: { from: '2026-01-01', to: '2027-12-31' },
  };
  const federalJson = canonicalJson(federal);
  const stateJson = canonicalJson(state);
  const federalHash = createHash('sha256').update(federalJson).digest('hex');
  const stateHash = createHash('sha256').update(stateJson).digest('hex');
  app.db.prepare(`INSERT INTO income_policy_revisions
    (id, agency_id, program, policy_id, policy_json, policy_hash, status, created_by, created_at, activated_by, activated_at)
    VALUES (?, ?, 'SNAP', ?, ?, ?, 'activated', ?, ?, ?, ?)`)
    .run('federal-revision', 'synthetic-demo', federal.id, federalJson, federalHash,
      'test-operator', '2026-01-01T00:00:00.000Z', 'test-operator', '2026-01-01T00:00:00.000Z');
  app.db.prepare(`INSERT INTO income_policy_revisions
    (id, agency_id, program, policy_id, policy_json, policy_hash, status, latest_test_id, created_by, created_at)
    VALUES (?, ?, 'SNAP', ?, ?, ?, 'tested', ?, ?, ?)`)
    .run('state-revision', 'synthetic-demo', state.id, stateJson, stateHash, 'completed-test',
      'test-operator', '2026-01-02T00:00:00.000Z');
  app.db.prepare(`INSERT INTO income_policy_test_runs
    (id, agency_id, policy_revision_id, policy_hash, status, artifact_json, artifact_hash, actor, started_at, completed_at)
    VALUES (?, ?, ?, ?, 'completed', '{}', ?, ?, ?, ?)`)
    .run('completed-test', 'synthetic-demo', 'state-revision', stateHash, createHash('sha256').update('{}').digest('hex'),
      'test-operator', '2026-01-02T00:00:00.000Z', '2026-01-02T00:00:01.000Z');

  policyService.activate('state-revision', {
    sourceReviewed: true,
    reason: 'Reviewed the state policy scope and its effective dates.',
  }, 'test-operator');
  assert.equal(app.db.prepare('SELECT status FROM income_policy_revisions WHERE id=?')
    .get('federal-revision').status, 'activated');
  assert.throws(() => policyService.policyForDate('2026-11-06'), {
    code: 'income_policy_authority_required',
  });
});

test('an administrator stages, tests and activates a SNAP policy with actual Z3 evidence and restart-safe history', async (t) => {
  const llmCalls = [];
  const app = await startTestServer({ aiProviderAdapters: [{
    id: 'policy-impact-reviewer', displayName: 'Synthetic Policy Impact Reviewer',
    capabilities: ['text', 'structured-output'], tasks: ['explanation'],
    validateModelId: (id) => id === 'policy-impact-test-v1',
    generate: async (call) => {
      llmCalls.push(call);
      return { schemaVersion: 'policy-impact-assistance-v1', summary: 'The candidate changes the synthetic gross-limit case only where expected.', flags: [] };
    },
  }] });
  t.after(() => app.close());

  const initial = await app.call('/api/admin/policies');
  assert.equal(initial.status, 200);
  assert.equal(initial.json.scope.boundRuleSetId, baseline.id);
  const settings = await app.call('/api/admin/ai-provider-settings');
  const enabled = await app.call('/api/admin/ai-provider-settings', { method: 'PUT', body: {
    ...settings.json.policy, revision: settings.json.revision, enabled: true,
    profiles: [{ profileId: 'policy-impact', providerId: 'policy-impact-reviewer', modelId: 'policy-impact-test-v1', enabled: true }],
    taskRoutes: { ...settings.json.policy.taskRoutes, explanation: 'policy-impact' },
  } });
  assert.equal(enabled.status, 200, enabled.text);

  const policy = annualPolicy();
  policy.stateCodes = policy.stateCodes.map((code) => code.toLowerCase());
  const staged = await app.call('/api/admin/policies', { method: 'POST', body: { ruleSet: policy } });
  assert.equal(staged.status, 201, staged.text);
  const duplicate = await app.call('/api/admin/policies', { method: 'POST', body: { ruleSet: policy } });
  assert.equal(duplicate.status, 409);
  assert.equal((await app.call(`/api/admin/policies/${staged.json.id}/activate`, { method: 'POST',
    body: { sourceReviewed: true, reason: 'Activation without impact testing must be blocked.' } })).status, 409);

  const tested = await app.call(`/api/admin/policies/${staged.json.id}/test`, { method: 'POST', body: {} });
  assert.equal(tested.status, 200, tested.text);
  assert.equal(tested.json.status, 'completed');
  assert.equal(tested.json.llmStatus, 'completed');
  assert.match(tested.json.artifactHash, /^[a-f0-9]{64}$/);
  assert.equal(tested.json.artifact.scenarioCount, 8);
  assert.ok(tested.json.artifact.comparisons.every((item) => item.baseline.solver.proof && item.candidate.solver.proof));
  assert.equal(llmCalls.length, 1);
  assert.equal(llmCalls[0].input.comparisons.length, 8);
  assert.equal(JSON.stringify(llmCalls[0].input).includes('household_name'), false);
  assert.equal(JSON.stringify(llmCalls[0].input).includes('ecfr.gov'), false);

  const badActivation = await app.call(`/api/admin/policies/${staged.json.id}/activate`, { method: 'POST',
    body: { sourceReviewed: false, reason: 'not reviewed' } });
  assert.equal(badActivation.status, 400);
  const activated = await app.call(`/api/admin/policies/${staged.json.id}/activate`, { method: 'POST',
    body: { sourceReviewed: true, reason: 'I reviewed the source citation and scheduled jurisdiction effective date.' } });
  assert.equal(activated.status, 200, activated.text);
  assert.equal(activated.json.status, 'activated');

  const historical = await app.call('/api/rules/tools/snap_limits', {
    method: 'POST', body: { jurisdiction: 'MD', householdSize: 1, date: '2027-09-30' },
  });
  const current = await app.call('/api/rules/tools/snap_limits', {
    method: 'POST', body: { jurisdiction: 'MD', householdSize: 1, date: '2027-10-01' },
  });
  assert.equal(historical.json.ruleSetId, baseline.id);
  assert.equal(current.json.ruleSetId, policy.id);
  const persistedRules = loadRuleSets(join(root, 'rules')).filter((item) => item.area === baseline.area);
  const restarted = createPolicyControlService({ db: app.db, agencyId: 'synthetic-demo', ruleSets: persistedRules,
    boundRuleSetId: baseline.id, explainPolicyImpact: async () => ({ status: 'disabled' }) });
  assert.equal(findRuleSet(persistedRules, 'SNAP', '2027-10-01').id, policy.id);
  assert.equal(restarted.getRevision(staged.json.id).status, 'activated');
  assert.equal((await app.call('/api/audit/verify')).json.ok, true);
});

test('policy revisions are isolated to the agency database', async (t) => {
  const app = await startTestServer({ multiAgency: true });
  t.after(() => app.close());
  const first = annualPolicy();
  const saved = await app.call('/api/admin/policies', { method: 'POST', body: { ruleSet: first } });
  assert.equal(saved.status, 201, saved.text);
  const alternateAdmin = await app.signIn('tester', TEST_PASSWORD, 'synthetic-alt.localhost');
  const otherAgency = await app.call('/api/admin/policies', {
    headers: { host: 'synthetic-alt.localhost' }, as: alternateAdmin.cookie,
  });
  assert.equal(otherAgency.status, 200);
  assert.equal(otherAgency.json.revisions.length, 0);
});

test('income evidence policies have their own synthetic solver evidence and human activation lifecycle', async (t) => {
  const app = await startTestServer({ multiAgency: true, seedDocumentRetentionPolicy: false });
  t.after(() => app.close());
  const initial = await app.call('/api/admin/income-policies');
  assert.equal(initial.status, 200);
  assert.equal(initial.json.program, 'SNAP');
  assert.equal(initial.json.activePolicy.id, DEFAULT_SNAP_INCOME_EVIDENCE_POLICY.id);
  const policy = {
    ...structuredClone(DEFAULT_SNAP_INCOME_EVIDENCE_POLICY),
    id: 'snap-income-evidence-test-v2',
    jurisdictionCode: 'MD',
    effective: { from: '2026-01-01', to: '2027-09-30' },
    maximumMonthlyAmount: 2400,
    documentRetention: {
      retentionMonths: 48,
      afterConsentWithdrawal: 'restrict_staff_access_until_expiry',
      sources: [{
        title: '7 CFR 272.1(f) — SNAP program records',
        url: 'https://www.ecfr.gov/current/title-7/section-272.1',
        level: 'federal',
      }, {
        title: 'Synthetic Maryland retention authority — test fixture, not legal approval',
        url: 'https://example.invalid/synthetic-md-retention',
        level: 'state',
      }],
    },
  };
  const wrongProgram = { ...structuredClone(policy), program: 'Medicaid' };
  const tooShort = { ...structuredClone(policy), documentRetention: { ...policy.documentRetention, retentionMonths: 12 } };
  const wrongJurisdiction = { ...structuredClone(policy), jurisdictionCode: 'PA' };
  const genericJurisdiction = {
    ...structuredClone(policy),
    id: 'snap-income-evidence-federal-test-v2',
    jurisdictionCode: 'US',
  };
  assert.equal((await app.call('/api/admin/income-policies', { method: 'POST', body: { policy: wrongProgram } })).status, 400);
  assert.equal((await app.call('/api/admin/income-policies', { method: 'POST', body: { policy: tooShort } })).status, 400);
  assert.equal((await app.call('/api/admin/income-policies', { method: 'POST', body: { policy: wrongJurisdiction } })).status, 400);
  assert.equal((await app.call('/api/admin/income-policies', { method: 'POST', body: { policy: genericJurisdiction } })).status, 201);
  assert.equal((await app.call('/api/admin/income-policies', { method: 'POST', body: { ruleSet: policy } })).status, 400);
  const worker = await app.signIn('worker', TEST_PASSWORD);
  assert.equal((await app.call('/api/admin/income-policies', { as: worker.cookie })).status, 403);

  const staged = await app.call('/api/admin/income-policies', { method: 'POST', body: { policy } });
  assert.equal(staged.status, 201, staged.text);
  assert.equal(staged.json.policyId, policy.id);
  const alternateAdmin = await app.signIn('tester', TEST_PASSWORD, 'synthetic-alt.localhost');
  const otherAgency = await app.call('/api/admin/income-policies', {
    headers: { host: 'synthetic-alt.localhost' }, as: alternateAdmin.cookie,
  });
  assert.equal(otherAgency.status, 200, otherAgency.text);
  assert.equal(otherAgency.json.revisions.length, 0);
  assert.equal(otherAgency.json.activePolicy.id, DEFAULT_SNAP_INCOME_EVIDENCE_POLICY.id);
  assert.equal((await app.call(`/api/admin/income-policies/${staged.json.id}/activate`, {
    method: 'POST', body: { sourceReviewed: true, reason: 'I reviewed the cited rule and effective dates.' },
  })).status, 409);
  const tested = await app.call(`/api/admin/income-policies/${staged.json.id}/test`, { method: 'POST', body: {} });
  assert.equal(tested.status, 200, tested.text);
  assert.equal(tested.json.syntheticOnly, true);
  assert.match(tested.json.artifactHash, /^[a-f0-9]{64}$/);
  assert.equal(tested.json.artifact.scenarioCount, 12);
  assert.equal(tested.json.artifact.candidate.id, policy.id);
  assert.equal(tested.json.artifact.candidate.exactPolicy.maximumMonthlyAmount, 2400);
  assert.equal(tested.json.artifact.llmAssistance.status, 'not_used');
  assert.ok(tested.json.artifact.comparisons.every((item) =>
    item.baseline.solver.proof && item.candidate.solver.proof
      && /^[a-f0-9]{64}$/.test(item.factsHash)
      && /^[a-f0-9]{64}$/.test(item.candidate.solverHash)
      && item.baseline.reference.status === ['verified', 'conflict', 'unknown'][item.baseline.solver.model.outcome_code]
      && item.candidate.reference.status === ['verified', 'conflict', 'unknown'][item.candidate.solver.model.outcome_code]));

  const rejectedActivation = await app.call(`/api/admin/income-policies/${staged.json.id}/activate`, {
    method: 'POST', body: { sourceReviewed: false, reason: 'Not reviewed.' },
  });
  assert.equal(rejectedActivation.status, 400);
  const activated = await app.call(`/api/admin/income-policies/${staged.json.id}/activate`, {
    method: 'POST', body: { sourceReviewed: true, reason: 'I reviewed the cited rule and the effective dates for this SNAP version.' },
  });
  assert.equal(activated.status, 200, activated.text);
  assert.equal(app.db.prepare('SELECT program FROM income_policy_revisions WHERE id=?').get(staged.json.id).program, 'SNAP');
  assert.equal(app.db.prepare('SELECT COUNT(*) AS n FROM income_policy_test_runs WHERE policy_revision_id=?').get(staged.json.id).n, 1);
  assert.equal((await app.call('/api/admin/income-policies')).json.activePolicy.id, policy.id);
  assert.deepEqual((await app.call('/api/admin/income-policies')).json.activePolicy.documentRetention, policy.documentRetention);
  const applicant = await app.applicantSession('4826');
  const consent = await app.incomeConsent('4826', 'synthetic_payroll', applicant.cookie);
  const lookup = await app.call('/api/applications/4826/income-lookup', {
    method: 'POST', as: applicant.cookie, body: { consentId: consent.json.consentId },
  });
  assert.equal(lookup.status, 200, lookup.text);
  assert.equal(lookup.json.verification.ruleVersion, policy.id);
  const evaluationRun = app.db.prepare('SELECT * FROM rules_engine_runs WHERE id=?')
    .get(lookup.json.verification.rulesEvaluation.id);
  assert.equal(evaluationRun.rule_version, policy.id);
  assert.equal(JSON.parse(evaluationRun.input_json).rules.maximumMonthlyAmount, policy.maximumMonthlyAmount);
  assert.equal(app.db.prepare('SELECT COUNT(*) AS n FROM decisions').get().n, 0);
  assert.equal((await app.call('/api/audit/verify')).json.ok, true);
});

