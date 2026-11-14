import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runZ3 } from '../src/rules/z3Engine.js';
import { createPartnerEvaluationService } from '../src/rules/partnerEvaluationService.js';
import { createPartnerService } from '../src/partners/partnerService.js';
import { verifyAuditLog } from '../src/audit/auditLog.js';
import { startTestServer } from './helpers/startTestServer.js';
import { seedPartnerEvaluation } from './helpers/partnerEvaluationFixture.js';

const rules = JSON.parse(readFileSync(new URL('../rules/abawd/abawd-pl119-21.json', import.meta.url)));
const month = '2026-11';
const hour = (hours, extra = {}) => ({ recordType: 'hours', month, hours, reviewStatus: 'approved', superseded: false, ...extra });
const exemption = (extra = {}) => ({ recordType: 'exemption', startsOn: '2026-11-02', endsOn: '2026-11-05',
  reviewStatus: 'approved', superseded: false, ...extra });

test('partner Z3 compiler proves approved evidence arithmetic independently, with externally supplied thresholds', async () => {
  const fixtures = [
    { records: [hour(80), hour(100, { reviewStatus: 'pending' }), hour(200, { reviewStatus: 'declined' }), hour(50, { superseded: true })], code: 0, total: 80, count: 0, deficit: 0 },
    { records: [hour(40), exemption(), exemption({ startsOn: '2026-10-01', endsOn: '2026-10-31' })], code: 1, total: 40, count: 1, deficit: 0 },
    { records: [hour(80)], threshold: 100, code: 2, total: 80, count: 0, deficit: 20 },
    { records: [exemption({ reviewStatus: 'pending' }), hour(79)], code: 2, total: 79, count: 0, deficit: 1 },
  ];
  for (const fixture of fixtures) {
    const result = await runZ3({ kind: 'partner_month', facts: { month, records: fixture.records },
      rules: { ...rules, monthlyHoursRequired: fixture.threshold ?? rules.monthlyHoursRequired } });
    assert.equal(result.status, 'sat');
    assert.equal(result.uniqueness, 'unsat');
    assert.ok(result.proof);
    assert.equal(result.model.outcome_code, fixture.code);
    assert.equal(result.model.approved_hours, fixture.total);
    assert.equal(result.model.approved_exemptions, fixture.count);
    assert.equal(result.model.hours_deficit, fixture.deficit);
  }
  const malformed = await runZ3({ kind: 'partner_month', facts: { month, records: [hour(-1)] }, rules });
  assert.equal(malformed.status, 'failed');
});

test('staff can evaluate pending evidence, approve it, inspect replay evidence and detect changed sources without changing decisions', async (t) => {
  const app = await startTestServer();
  t.after(() => app.close());
  const fixture = await seedPartnerEvaluation(app);
  await fixture.submit('synthetic-hours-001', 80);
  const pending = await app.call(fixture.path, { method: 'POST', body: { month } });
  assert.equal(pending.status, 201, pending.text);
  assert.equal(pending.json.outcome, 'short');
  assert.equal(pending.json.pendingRecords, 1);
  assert.equal(pending.json.llmStatus, 'disabled');
  assert.equal(pending.json.humanDecisionRequired, true);
  assert.equal(pending.json.isCurrent, true);
  assert.equal((await fixture.approve('synthetic-hours-001')).status, 200);
  const worker = await app.signIn('worker');
  const completed = await app.call(fixture.path, { method: 'POST', body: { month }, as: worker.cookie });
  assert.equal(completed.status, 201, completed.text);
  assert.equal(completed.json.outcome, 'met');
  assert.equal(completed.json.hours, 80);
  const historical = await app.call(`${fixture.path}/${pending.json.id}`);
  assert.equal(historical.json.isCurrent, false);
  assert.ok(historical.json.staleReasons.includes('evidence_changed'));
  const detail = await app.call(`${fixture.path}/${completed.json.id}`);
  assert.equal(detail.status, 200);
  assert.equal(detail.json.evidence.solver.uniqueness, 'unsat');
  assert.ok(detail.json.evidence.solver.proof);
  assert.match(detail.json.evidence.solver.smtlib, /monthly_hours_required/);
  assert.deepEqual(detail.json.evidence.ruleSnapshot, rules);
  const replay = await runZ3({ kind: 'partner_month', facts: detail.json.evidence.input, rules: detail.json.evidence.ruleSnapshot });
  assert.deepEqual(replay.model, detail.json.evidence.solver.model, 'Recorded inputs and policy independently reproduce the solver result.');
  assert.equal(detail.json.evidence.actorId, `staff:${worker.json.user.id}`);
  assert.match(detail.json.explanation, /Staff must establish applicability/);
  assert.equal((await app.call(`${fixture.path}?month=${month}`)).json.evaluations.length, 2);
  await fixture.submit('synthetic-hours-002', 10, { replaces: 'synthetic-hours-001' });
  assert.equal((await app.call(`${fixture.path}/${completed.json.id}`)).json.isCurrent, false);
  const ledger = (await app.call(`/api/admin/people/${fixture.personId}/ledger`)).json;
  assert.equal(ledger.entries.find((item) => item.recordId === 'synthetic-hours-001').reviewStatus, 'approved');
  assert.equal(ledger.entries.find((item) => item.recordId === 'synthetic-hours-002').reviewStatus, 'pending');
  assert.equal(verifyAuditLog(app.db).ok, true);
  assert.equal((await app.call(fixture.path, { method: 'POST', body: { month, program: 'Medicaid' } })).status, 400);
  assert.equal((await app.call(`${fixture.path}?month=2026-13`)).status, 400);
  assert.equal((await app.call(`${fixture.path}?month=${month}&month=${month}`)).status, 400);
  assert.equal((await app.call(`${fixture.path}?month=${month}`, { anonymous: true })).status, 401);
  assert.equal((await app.call(`${fixture.path.replace(fixture.personId, 'other-person')}/${completed.json.id}`)).status, 404);
});

test('enabled LLM assistance is minimized, schema-bounded, recorded, and cannot issue a decision', async (t) => {
  let actualInput;
  let invalid = false;
  const app = await startTestServer({ aiProviderAdapters: [{
    id: 'synthetic-text', displayName: 'Synthetic fixture', tasks: ['explanation'], capabilities: ['text', 'structured-output'],
    validateModelId: (id) => id === 'synthetic-model-v1',
    generate: async (input) => {
      actualInput = input;
      return { schemaVersion: 'rules-assistance-v1', summary: 'The approved hours meet the supplied threshold; staff retain the decision.',
        flags: [], ...(invalid ? { decision: 'approve' } : {}) };
    },
  }] });
  t.after(() => app.close());
  const fixture = await seedPartnerEvaluation(app);
  await fixture.submit('synthetic-hours-001', 80);
  await fixture.approve('synthetic-hours-001');
  const configured = await app.call('/api/admin/ai-provider-settings', { method: 'PUT', body: {
    revision: 0, enabled: true, clientReference: null,
    profiles: [{ profileId: 'primary-text', providerId: 'synthetic-text', modelId: 'synthetic-model-v1', enabled: true }],
    taskRoutes: { explanation: 'primary-text', document_assistance: null, income_extraction: null, translation: null },
  } });
  assert.equal(configured.status, 200, configured.text);
  const result = await app.call(fixture.path, { method: 'POST', body: { month } });
  assert.equal(result.status, 201, result.text);
  assert.equal(result.json.llmStatus, 'completed');
  assert.equal(actualInput.task, 'explanation');
  assert.doesNotMatch(JSON.stringify(actualInput.input), /synthetic-evidence-person|synthetic-evidence-site|Checked synthetic source evidence/);
  assert.match(actualInput.instructions, /untrusted data/);
  const detail = (await app.call(`${fixture.path}/${result.json.id}`)).json;
  assert.equal(detail.evidence.llmOutput.schemaVersion, 'rules-assistance-v1');
  assert.ok(detail.evidence.promptHash);
  invalid = true;
  const failed = await app.call(fixture.path, { method: 'POST', body: { month } });
  assert.equal(failed.status, 503);
  assert.equal(failed.json.error, 'invalid_rules_assistance');
  assert.equal(failed.json.details.evaluation.status, 'failed');
  const failureDetail = (await app.call(`${fixture.path}/${failed.json.details.evaluation.id}`)).json;
  assert.equal(failureDetail.evidence.llmOutput.decision, 'approve', 'Rejected output is retained for audit, not acted on.');
  assert.equal(failureDetail.humanDecisionRequired, true);
  assert.equal(app.db.prepare('SELECT review_status FROM partner_records').get().review_status, 'approved');
  assert.equal(verifyAuditLog(app.db).ok, true);
});

test('evaluations and their proof snapshots cannot cross agency databases', async (t) => {
  const app = await startTestServer({ multiAgency: true });
  t.after(() => app.close());
  const fixture = await seedPartnerEvaluation(app);
  await fixture.submit('synthetic-hours-001', 80);
  await fixture.approve('synthetic-hours-001');
  const result = await app.call(fixture.path, { method: 'POST', body: { month } });
  assert.equal(result.status, 201, result.text);
  const other = app.tenants.find((tenant) => tenant.agencyId !== 'synthetic-demo');
  assert.ok(other);
  const headers = { host: other.hostnames[0] };
  const session = await app.call('/api/auth/signin', {
    method: 'POST', headers, anonymous: true, body: { username: 'tester', password: 'correct-horse-battery' },
  });
  assert.equal(session.status, 200, session.text);
  const as = session.headers.get('set-cookie').split(';')[0];
  assert.equal((await app.call(`${fixture.path}/${result.json.id}`, { headers, as })).status, 404);
  assert.deepEqual((await app.call(`${fixture.path}?month=${month}`, { headers, as })).json.evaluations, []);
  assert.equal((await app.call(fixture.path, { method: 'POST', body: { month }, headers, as })).status, 404);
  assert.equal(app.agencyDbs.get(other.agencyId).prepare('SELECT count(*) AS n FROM partner_rules_evaluations').get().n, 0);
});

test('source races, solver disagreement and unavailable solvers are retained failures, not silently successful checks', async (t) => {
  const app = await startTestServer();
  t.after(() => app.close());
  const fixture = await seedPartnerEvaluation(app);
  await fixture.submit('synthetic-hours-001', 80);
  await fixture.approve('synthetic-hours-001');
  const policy = { revision: 0, policy: { enabled: false, profiles: [], taskRoutes: {} } };
  const partners = createPartnerService({ db: app.db, rules, clock: () => new Date('2026-11-06T12:00:00Z') });
  const solverResult = { status: 'sat', uniqueness: 'unsat', proof: 'synthetic test injection, not a Z3 proof',
    model: { outcome_code: 0, approved_hours: 80, approved_exemptions: 0, hours_deficit: 0 } };
  const make = (solver) => createPartnerEvaluationService({ db: app.db, agencyId: 'synthetic-demo', partners, rules,
    providerSettings: { read: () => policy }, providerRegistry: { get: () => null }, environment: 'synthetic', solver });
  const user = { id: 'synthetic-staff' };
  const mismatch = make(async () => ({ ...solverResult, model: { ...solverResult.model, approved_hours: 81 } }));
  await assert.rejects(mismatch.evaluate(fixture.personId, { month }, user), { code: 'rules_implementation_conflict' });
  const unavailable = make(async () => { throw Object.assign(new Error('never expose provider credentials'), { code: 'solver_unavailable' }); });
  await assert.rejects(unavailable.evaluate(fixture.personId, { month }, user), { code: 'solver_unavailable' });
  const changed = make(async () => { policy.revision += 1; return solverResult; });
  await assert.rejects(changed.evaluate(fixture.personId, { month }, user), { code: 'rules_policy_changed' });
  const evidenceChanged = make(async () => {
    app.db.prepare("UPDATE partner_records SET review_status='declined'").run();
    return solverResult;
  });
  await assert.rejects(evidenceChanged.evaluate(fixture.personId, { month }, user), { code: 'partner_evidence_changed' });
  assert.equal(app.db.prepare("SELECT count(*) AS n FROM partner_rules_evaluations WHERE status='failed'").get().n, 4);
  assert.equal(verifyAuditLog(app.db).ok, true);
});
