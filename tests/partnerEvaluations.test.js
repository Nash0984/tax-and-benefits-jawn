import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { replayArchivedPartnerMonthResult, runZ3 } from '../src/rules/z3Engine.js';
import { createPartnerEvaluationService } from '../src/rules/partnerEvaluationService.js';
import { evidenceHash } from '../src/rules/partnerEvaluationSnapshot.js';
import { createPartnerService } from '../src/partners/partnerService.js';
import { verifyAuditLog } from '../src/audit/auditLog.js';
import { openDatabase } from '../src/database/openDatabase.js';
import { startTestServer } from './helpers/startTestServer.js';
import { seedPartnerEvaluation } from './helpers/partnerEvaluationFixture.js';

const rules = JSON.parse(readFileSync(new URL('../rules/abawd/abawd-pl119-21.json', import.meta.url)));
const month = '2026-11';
const hour = (hours, extra = {}) => ({ recordType: 'hours', month, hours, reviewStatus: 'approved', superseded: false, ...extra });
const exemption = (extra = {}) => ({ recordType: 'exemption', startsOn: '2026-11-02', endsOn: '2026-11-05',
  reviewStatus: 'approved', superseded: false, ...extra });
// This is an actual completed partner-service run, including its original audit chain.
// Never regenerate it to make a compiler or solver upgrade pass.
const archived = JSON.parse(readFileSync(new URL('./fixtures/archivedPartnerMonthEvidence.json', import.meta.url), 'utf8'));
const archivedEvidence = () => ({ compilerVersion: archived.row.compiler_version, solver: JSON.parse(archived.row.solver_json) });
const savedOutputs = { outcome_code: 2, approved_hours: 61, approved_exemptions: 0, hours_deficit: 19 };
const staff = { id: 'synthetic-verifier' };

function restoreArchive(t, evaluation = archived.row) {
  const db = openDatabase(':memory:');
  t.after(() => db.close());
  const restoreRow = (table, row) => {
    const fields = Object.keys(row);
    db.prepare(`INSERT INTO ${table} (${fields.join(',')}) VALUES (${fields.map(() => '?').join(',')})`)
      .run(...Object.values(row));
  };
  for (const entry of archived.audit) restoreRow('audit_log', entry);
  restoreRow('partner_rules_evaluations', evaluation);
  return db;
}

function archiveService(db, agencyId = archived.row.agency_id) {
  const useLiveData = () => assert.fail('Archive replay must not use current evidence, policy, compiler input, or AI.');
  const blocked = new Proxy({}, { get: useLiveData, ownKeys: useLiveData });
  return createPartnerEvaluationService({
    db, agencyId, partners: blocked, rules: blocked, providerRegistry: blocked,
    providerSettings: blocked, environment: 'synthetic', solver: useLiveData,
  });
}

test('read-only partner replay verifies the frozen Z3 5.4.0 result with a different runtime, without current sources', async (t) => {
  const db = restoreArchive(t);
  const { captureHash, ...capture } = archived;
  assert.equal(evidenceHash(capture), captureHash);
  const { compilerVersion, solver } = archivedEvidence();
  assert.equal(compilerVersion, 'snap-partner-month-z3-v1');
  assert.equal(archived.bindingPackage, 'z3-solver@5.4.0');
  assert.match(solver.solver, /^5\.4\.0\.0 .* z3-5\.4\.0$/);
  assert.deepEqual(Object.fromEntries(Object.keys(savedOutputs).map((key) => [key, solver.model[key]])), savedOutputs);
  assert.equal(verifyAuditLog(db).head, archived.auditHead);
  assert.equal(db.prepare('SELECT count(*) AS count FROM partner_records').get().count, 0);
  db.exec('PRAGMA query_only = ON');
  const { person_id: personId, id } = archived.row;
  const service = archiveService(db);
  const checked = await service.replay(personId, id, staff);
  assert.equal(checked.status, 'verified');
  assert.equal(checked.satisfiability, 'sat');
  assert.equal(checked.uniqueness, 'unsat');
  assert.equal(checked.proofStatus, 'proof_format_unavailable');
  assert.equal(checked.compilerVersion, compilerVersion);
  assert.equal(checked.recordedSolverVersion, solver.solver);
  assert.ok(checked.replaySolverVersion);
  assert.notEqual(checked.replaySolverVersion, checked.recordedSolverVersion);
  await assert.rejects(service.replay('other-person', id, staff), { status: 404, code: 'partner_evaluation_not_found' });
  await assert.rejects(archiveService(db, 'another-agency').replay(personId, id, staff), { status: 404, code: 'partner_evaluation_not_found' });
  assert.equal(verifyAuditLog(db).head, archived.auditHead);
  // The archive is frozen. A column added later stays empty for an archived row and is not part of the archive.
  const { assistance_error_code: laterColumn, ...stored } = db.prepare('SELECT * FROM partner_rules_evaluations WHERE id = ?').get(id);
  assert.equal(laterColumn, null);
  assert.deepEqual({ ...stored }, archived.row);
});

test('the partner replay tests each saved output even if the old uniqueness assertion omits it', async () => {
  for (const [field, value] of Object.entries(savedOutputs)) {
    const evidence = archivedEvidence();
    evidence.solver.model[field] = field === 'outcome_code' ? 0 : value + 1;
    evidence.solver.uniquenessAssertion = '(distinct outcome_code 2)';
    const result = await replayArchivedPartnerMonthResult(evidence);
    assert.equal(result.status, 'result_mismatch', field);
    assert.equal(result.satisfiability, 'sat', field);
    assert.equal(result.uniqueness, 'sat', field);
  }
  const evidence = archivedEvidence();
  delete evidence.solver.model.hours_deficit;
  assert.equal((await replayArchivedPartnerMonthResult(evidence)).status, 'invalid_archive');
});

test('partner replay accepts older rows whose audit events used separate clock readings', async (t) => {
  const earlier = (date) => new Date(new Date(date).getTime() - 1).toISOString();
  const row = { ...archived.row, started_at: earlier(archived.row.started_at), completed_at: earlier(archived.row.completed_at) };
  const db = restoreArchive(t, row);
  db.exec('PRAGMA query_only = ON');
  assert.equal(verifyAuditLog(db).head, archived.auditHead);
  assert.equal((await archiveService(db).replay(row.person_id, row.id, staff)).status, 'verified');
  const { assistance_error_code: laterColumn, ...stored } = db.prepare('SELECT * FROM partner_rules_evaluations').get();
  assert.equal(laterColumn, null, 'A column added after the archive stays empty for an archived row.');
  assert.deepEqual({ ...stored }, row);
  assert.equal(verifyAuditLog(db).head, archived.auditHead);
});

test('partner replay distinguishes an unreadable archive format from a changed result', async () => {
  const evidence = archivedEvidence();
  const unsupported = { ...evidence, compilerVersion: 'unknown-partner-compiler' };
  const invalidSmtlib = structuredClone(evidence);
  invalidSmtlib.solver.smtlib += '(assert (unknown_partner_operation 0))';
  for (const snapshot of [unsupported, invalidSmtlib]) {
    const checked = await replayArchivedPartnerMonthResult(snapshot);
    assert.equal(checked.status, 'constraints_format_unavailable');
    assert.equal(checked.proofStatus, 'proof_format_unavailable');
  }
});

test('partner replay refuses evidence that is incomplete or no longer matches its audit record', async (t) => {
  const db = restoreArchive(t);
  const service = archiveService(db);
  const { person_id: personId, id } = archived.row;
  const edits = [
    "UPDATE partner_rules_evaluations SET status = 'failed'",
    "UPDATE partner_rules_evaluations SET rule_json = '{}'",
    "UPDATE partner_rules_evaluations SET input_json = '{'",
    "UPDATE partner_rules_evaluations SET compiler_version = 'unrecorded-compiler'",
    "UPDATE partner_rules_evaluations SET solver_json = json_set(solver_json, '$.model.approved_hours', 62)",
    "UPDATE audit_log SET details_json = '{}' WHERE event = 'partner.rules_evaluation_completed'",
  ];
  for (const sql of edits) {
    db.exec('SAVEPOINT changed_archive');
    try {
      db.exec(sql);
      assert.deepEqual(await service.replay(personId, id, staff), { status: 'invalid_archive' }, sql);
    } finally {
      db.exec('ROLLBACK TO changed_archive; RELEASE changed_archive');
    }
  }
});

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

test('staff can evaluate and verify a saved result after the current evidence changes without changing decisions', async (t) => {
  let time = Date.parse('2026-11-06T15:00:00Z');
  const app = await startTestServer({ clock: () => new Date(time++) });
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
  assert.equal(detail.json.evidence.actorId, `staff:${worker.json.user.id}`);
  const auditTimes = app.db.prepare(`SELECT at FROM audit_log
    WHERE event IN ('partner.rules_evaluation_started', 'partner.rules_evaluation_completed')
      AND json_extract(details_json, '$.runId') = ? ORDER BY seq`).all(completed.json.id).map(({ at }) => at);
  assert.deepEqual(auditTimes, [detail.json.startedAt, detail.json.completedAt]);
  assert.match(detail.json.explanation, /Staff must establish applicability/);
  assert.equal((await app.call(`${fixture.path}?month=${month}`)).json.evaluations.length, 2);
  await fixture.submit('synthetic-hours-002', 10, { replaces: 'synthetic-hours-001' });
  assert.equal((await app.call(`${fixture.path}/${completed.json.id}`)).json.isCurrent, false);
  const auditBeforeReplay = verifyAuditLog(app.db);
  const readEvaluationRows = () => app.db.prepare('SELECT * FROM partner_rules_evaluations ORDER BY id').all();
  const readPartnerRows = () => app.db.prepare('SELECT * FROM partner_records ORDER BY id').all();
  const evaluationsBeforeReplay = readEvaluationRows();
  const partnerRecordsBeforeReplay = readPartnerRows();
  const verifyPath = `${fixture.path}/${completed.json.id}/verify`;
  const replay = await app.call(verifyPath, { as: worker.cookie });
  assert.equal(replay.status, 200, replay.text);
  assert.equal(replay.json.status, 'verified');
  assert.equal(replay.json.proofStatus, 'proof_format_unavailable');
  assert.equal(replay.json.recordedSolverVersion, detail.json.solverVersion);
  assert.equal(replay.json.replaySolverVersion, detail.json.solverVersion);
  // The local test authentication middleware renews the staff session separately.
  assert.deepEqual(verifyAuditLog(app.db), auditBeforeReplay);
  assert.deepEqual(readEvaluationRows(), evaluationsBeforeReplay);
  assert.deepEqual(readPartnerRows(), partnerRecordsBeforeReplay);
  assert.equal((await app.call(verifyPath, { anonymous: true })).status, 401);
  assert.equal((await app.call(verifyPath.replace(fixture.personId, 'other-person'))).status, 404);
  assert.equal((await app.call('/api/admin/staff/worker/program-access', {
    method: 'PATCH', body: { programCode: 'SNAP', granted: false },
  })).status, 200);
  assert.equal((await app.call(verifyPath, { as: worker.cookie })).json.error, 'staff_program_access_required');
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
  // An invalid model answer is discarded and recorded. It must not block the evaluation.
  assert.equal(failed.status, 201, failed.text);
  assert.equal(failed.json.status, 'completed');
  assert.equal(failed.json.llmStatus, 'failed');
  assert.equal(failed.json.assistanceErrorCode, 'invalid_rules_assistance');
  assert.equal(failed.json.llmSummary, null);
  assert.equal(failed.json.outcome, result.json.outcome, 'The result is identical with the assistant completed and failed.');
  assert.equal(failed.json.errorCode, null);
  const failureDetail = (await app.call(`${fixture.path}/${failed.json.id}`)).json;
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
  assert.equal((await app.call(`${fixture.path}/${result.json.id}/verify`, { headers, as })).status, 404);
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
