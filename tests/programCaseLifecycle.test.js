import test from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer } from './helpers/startTestServer.js';
import { loadPortfolioCatalog } from '../src/rules/portfolioCatalog.js';
import { verifyAuditLog } from '../src/audit/auditLog.js';
import { migrateProgramCaseSchema } from '../src/programs/programCaseSchema.js';

const packageValue = loadPortfolioCatalog().list().find((item) => item.programCode === 'nm_medicaid');
async function createCase(app) {
  const result = await app.call('/api/program-cases', { method: 'POST',
    body: { packageId: packageValue.id, policyDate: '2026-11-10' } });
  assert.equal(result.status, 201, result.text);
  return result.json;
}

test('filing needs no approval or complete staff inputs and retains dated revisions', async (t) => {
  const app = await startTestServer(); t.after(() => app.close());
  let view = await createCase(app);
  const staff = `/api/program-cases/${view.id}`;
  const issued = (await app.call(`${staff}/access-code`, { method: 'POST', body: {} })).json;
  const person = await app.personSignIn(issued.personId, issued.code);
  const path = `/api/person/program-cases/${view.id}`;
  const saved = await app.call(`${path}/facts`, { method: 'PUT', as: person.cookie,
    body: { version: view.version, facts: { magiIncome: 70000 } } });
  assert.equal(saved.status, 200, saved.text); view = saved.json;
  const filed = await app.call(`${path}/file`, { method: 'POST', as: person.cookie, body: { version: view.version } });
  assert.equal(filed.status, 200, filed.text); view = filed.json;
  assert.equal(view.workflowState, 'filed');
  assert.equal(view.decision, null);
  assert.equal(view.filings.length, 1);
  assert.equal(view.filings[0].authorityReceipt, false);
  assert.deepEqual(view.history, []);
  const retained = app.db.prepare('SELECT snapshot_json FROM program_case_filings').get().snapshot_json;
  assert.equal(JSON.parse(retained).facts.magiIncome, 70000);
  assert.equal((await app.call(`${path}/facts`, { method: 'PUT', as: person.cookie,
    body: { version: view.version, facts: { magiIncome: 1, federalPovertyLevel: 999999 } } })).status, 403);
  const edited = await app.call(`${path}/facts`, { method: 'PUT', as: person.cookie,
    body: { version: view.version, facts: { magiIncome: 80000 } } });
  assert.equal(edited.status, 200, edited.text);
  assert.equal(edited.json.workflowState, 'draft');
  assert.equal(edited.json.filings.length, 1);
  assert.equal(app.db.prepare('SELECT snapshot_json FROM program_case_filings').get().snapshot_json, retained);
  assert.equal(verifyAuditLog(app.db).ok, true);
});

test('information request is pending, scoped, resumable and invalidates the previous proof', async (t) => {
  const app = await startTestServer(); t.after(() => app.close());
  let view = await createCase(app);
  const path = `/api/program-cases/${view.id}`;
  const issued = (await app.call(`${path}/access-code`, { method: 'POST', body: {} })).json;
  const person = await app.personSignIn(issued.personId, issued.code);
  const own = `/api/person/program-cases/${view.id}`;
  const call = async (suffix, body, options = {}) => {
    const result = await app.call(`${path}/${suffix}`, { method: 'POST', body: { version: view.version, ...body }, ...options });
    assert.ok([200, 201].includes(result.status), result.text);
    view = result.json; return view;
  };
  await call('information-requests', { items: ['Provide the current income period.'], dueOn: '2026-12-01', responsibleParty: 'applicant' });
  assert.equal(view.workflowState, 'awaiting_information');
  assert.equal(view.decision, null);
  assert.equal(view.informationRequests[0].dueOn, '2026-12-01');
  const requestId = view.informationRequests[0].id;
  const unrelated = await app.personSession('unrelated-program-person');
  assert.equal((await app.call(`${own}/information-requests/${requestId}/response`, { method: 'POST', as: unrelated.cookie,
    body: { version: view.version, note: 'Must not reach another person.' } })).status, 404);
  assert.equal((await app.call(`${path}/decision`, { method: 'POST', body: { version: view.version,
    decision: 'deny', note: 'Pending request cannot be a final denial.', manualRulesReviewed: true } })).json.error, 'program_information_pending');
  const saved = await app.call(`${path}/facts`, { method: 'PUT',
    body: { version: view.version, facts: { magiIncome: 70000, federalPovertyLevel: 100000 } } });
  assert.equal(saved.status, 200, saved.text); view = saved.json;
  assert.equal(view.workflowState, 'awaiting_information', 'saving facts does not silently close a request');
  await call('evaluate', {});
  const firstRun = view.history[0].id;
  const responded = await app.call(`${own}/information-requests/${requestId}/response`, { method: 'POST', as: person.cookie,
    body: { version: view.version, note: 'The current income period is now recorded.' } });
  assert.equal(responded.status, 200, responded.text);
  view = (await app.call(path)).json;
  assert.equal(view.informationRequests[0].status, 'responded');
  assert.equal(view.history[0].current, false, 'a material response requires a new auditable evaluation');
  assert.equal((await app.call(`${path}/decision`, { method: 'POST', body: {
    version: view.version, decision: 'approve', note: 'Cannot reuse an earlier evaluation.', manualRulesReviewed: true } })).status, 409);
  await call('evaluate', {});
  assert.notEqual(view.history[0].id, firstRun);
  await call('decision', { decision: 'approve', note: 'Staff reviewed the response and current source evidence.', manualRulesReviewed: true });
  assert.equal(view.workflowState, 'determined');
  assert.equal(view.decisions.length, 1);
  assert.equal(view.history.length, 2);
  assert.equal(verifyAuditLog(app.db).ok, true);
});

test('legacy information requests retain history, migrate idempotently and have no final-decision status', async (t) => {
  const app = await startTestServer(); t.after(() => app.close());
  const view = await createCase(app);
  const decision = { decision: 'request_information', actor: 'staff:retained', at: '2026-11-10T12:00:00.000Z', note: 'Retained request for income evidence.' };
  app.db.prepare("UPDATE program_cases SET state='decided',decision_json=? WHERE id=?").run(JSON.stringify(decision), view.id);
  migrateProgramCaseSchema(app.db); migrateProgramCaseSchema(app.db);
  const current = (await app.call(`/api/program-cases/${view.id}`)).json;
  assert.equal(current.workflowState, 'awaiting_information');
  assert.equal(current.informationRequests.length, 1);
  assert.equal(current.decisions.length, 1);
  assert.equal(current.decision.note, decision.note);
});

test('request input validation, staff-only response and optimistic concurrency are enforced', async (t) => {
  const app = await startTestServer(); t.after(() => app.close());
  let view = await createCase(app);
  const path = `/api/program-cases/${view.id}`;
  const request = { version: view.version, items: ['Verify the dated income parameter.'], dueOn: '2026-02-30', responsibleParty: 'staff' };
  assert.equal((await app.call(`${path}/information-requests`, { method: 'POST', body: request })).status, 400);
  const created = await app.call(`${path}/information-requests`, { method: 'POST', body: { ...request, dueOn: null } });
  assert.equal(created.status, 201, created.text); view = created.json;
  assert.equal((await app.call(`${path}/information-requests`, { method: 'POST', body: { ...request, dueOn: null } })).status, 409);
  const issued = (await app.call(`${path}/access-code`, { method: 'POST', body: {} })).json;
  const person = await app.personSignIn(issued.personId, issued.code);
  const response = { version: view.version, note: 'Verified the dated policy input.' };
  const suffix = `information-requests/${view.informationRequests[0].id}/response`;
  assert.equal((await app.call(`/api/person/program-cases/${view.id}/${suffix}`, { method: 'POST', as: person.cookie, body: response })).status, 403);
  assert.equal((await app.call(`${path}/${suffix}`, { method: 'POST', body: response })).status, 200);
  assert.equal(verifyAuditLog(app.db).ok, true);
});
