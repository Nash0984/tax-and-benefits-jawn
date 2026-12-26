import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { startTestServer } from './helpers/startTestServer.js';
import { loadPortfolioCatalog } from '../src/rules/portfolioCatalog.js';
import { createProgramEmergencyOrders, emergencyOrderFamily } from '../src/programs/programEmergencyOrders.js';
import { openDatabase } from '../src/database/openDatabase.js';
import { verifyAuditLog } from '../src/audit/auditLog.js';

// The test server's clock reads November 6, 2026.
const packages = loadPortfolioCatalog().list().filter((item) => item.current);
const byProgram = (code) => packages.find((item) => item.programCode === code);
const ORDERS = '/api/admin/program-emergency-orders';
const order = (overrides = {}) => ({ title: 'Executive Order 26-08', issuedBy: 'Governor', issuedOn: '2026-11-03',
  reason: 'Flooding closed county offices.', sourceUrl: 'https://example.gov/orders/26-08', families: ['MEDICAID', 'TANF'],
  jurisdictionCode: null, kinds: ['renewal', 'change_report', 'information_request', 'review_request'],
  dueFrom: '2026-11-01', dueThrough: '2026-11-30', newDueOn: '2027-01-15', approvals: [], ...overrides });
const ok = (result) => { assert.ok([200, 201].includes(result.status), result.text); return result.json; };
const post = (app, path, body, options = {}) => app.call(path, { method: 'POST', body, ...options });

async function openCase(app, programCode) {
  const view = ok(await post(app, '/api/program-cases', { packageId: byProgram(programCode).id, policyDate: '2026-11-05' }));
  return { id: view.id, path: `/api/program-cases/${view.id}`, own: `/api/person/program-cases/${view.id}`, version: view.version, personId: view.personId };
}
const ask = async (app, item, dueOn) => ok(await post(app, `${item.path}/information-requests`,
  { version: ok(await app.call(item.path)).version, items: ['A recent pay statement.'], dueOn, responsibleParty: 'applicant' }));
async function person(app, item) {
  const issued = ok(await post(app, `${item.path}/access-code`, {}));
  return { as: (await app.personSignIn(issued.personId, issued.code)).cookie };
}
const requestOf = async (app, item, options) => ok(await app.call(options ? item.own : item.path, options)).informationRequests[0];

// Stands in for the rule check and staff decision that a notice needs; other tests cover those.
async function approvedNotice(app, item, appealDeadlineOn) {
  const decision = JSON.stringify({ decision: 'deny', note: 'Recorded for this test.', at: '2026-11-05T15:00:00.000Z' });
  app.db.prepare("UPDATE program_cases SET state='decided',decision_json=? WHERE id=?").run(decision, item.id);
  app.db.prepare('INSERT INTO program_case_decisions(id,case_id,agency_id,decision_json,created_at) VALUES(?,?,?,?,?)')
    .run(randomUUID(), item.id, 'synthetic-demo', decision, '2026-11-05T15:00:00.000Z');
  const { version } = ok(await app.call(item.path));
  const notice = ok(await post(app, `${item.path}/notices`, { version, kind: 'denial', title: 'Decision on your case',
    body: 'Your application was denied. You can ask for a review.', appealDeadlineOn,
    deadlineSource: { title: 'Agency manual', url: 'https://example.gov/manual', checkedOn: '2026-11-05' } }));
  const { revisions: [{ checklist }] } = ok(await post(app, `${item.path}/notices/${notice.id}/submit`, { revision: 1 }));
  const reviewer = await app.signIn('worker');
  return ok(await post(app, `${item.path}/notices/${notice.id}/review`, { revision: 1, decision: 'approve',
    note: 'Checked against the decision.', checkedParts: checklist.parts.map(({ id }) => id) }, { as: reviewer.cookie }));
}

test('one order moves every kind of open due date, keeps the first date and says why', async (t) => {
  const app = await startTestServer(); t.after(() => app.close());
  const medicaid = await openCase(app, 'nm_medicaid');
  const tanf = await openCase(app, 'nj_tanf');
  for (const eventType of ['renewal', 'change_report']) ok(await post(app, '/api/admin/program-lifecycle-deadlines', {
    packageId: byProgram('nm_medicaid').id, eventType, expectedRevision: 0, effectiveFrom: '2026-01-01', effectiveTo: null, dueOn: '2026-11-20',
    citation: 'Agency manual 4.2', sourceUrl: 'https://example.gov/manual', sourceExcerpt: 'Renewals are due on the 20th.' }));
  const resident = await person(app, medicaid);
  const renewal = ok(await post(app, `${medicaid.own}/lifecycle-events`, { eventType: 'renewal' }, resident));
  ok(await post(app, `${medicaid.own}/lifecycle-events`, { eventType: 'change_report' }, resident));
  await ask(app, tanf, '2026-11-30');
  const denied = await openCase(app, 'nj_medicaid');
  const notice = await approvedNotice(app, denied, '2026-11-25');

  const preview = ok(await post(app, `${ORDERS}/preview`, order()));
  assert.deepEqual(preview, { moves: 4, movesByKind: { renewal: 1, change_report: 1, information_request: 1, review_request: 1 }, waiting: 0, waitingByFamily: {} });
  assert.equal((await requestOf(app, tanf)).dueOn, '2026-11-30', 'a check changes nothing');
  assert.equal(app.db.prepare('SELECT COUNT(*) AS n FROM program_emergency_orders').get().n, 0);

  const saved = ok(await post(app, ORDERS, order()));
  assert.equal(saved.moved, 4);
  const request = await requestOf(app, tanf);
  assert.equal(request.dueOn, '2027-01-15');
  const why = { id: saved.id, title: 'Executive Order 26-08', issuedBy: 'Governor', issuedOn: '2026-11-03',
    reason: 'Flooding closed county offices.', sourceUrl: 'https://example.gov/orders/26-08' };
  assert.deepEqual(request.dueDateChanges, [{ previousDueOn: '2026-11-30', newDueOn: '2027-01-15', changedAt: '2026-11-06T15:00:00.000Z', order: why }]);

  const seen = ok(await app.call(medicaid.own, resident)).lifecycleEvents.find(({ id }) => id === renewal.id);
  assert.equal(seen.dueOn, '2027-01-15');
  assert.equal(seen.deadline.dueOn, '2026-11-20', 'the agency’s own date stays with its source');
  assert.deepEqual(seen.dueDateChanges[0].order, why, 'the resident sees the reason too');
  assert.equal(seen.version, renewal.version, 'a resident’s open draft can still be saved');
  ok(await app.call(`${medicaid.own}/lifecycle-events/${renewal.id}`, { method: 'PUT', ...resident,
    body: { version: renewal.version, effectiveOn: '2026-12-01', summary: 'No change.', facts: {} } }));
  const queue = ok(await app.call('/api/program-cases/lifecycle-queue')).events.find(({ id }) => id === renewal.id);
  assert.equal(queue.dueDateChanges.length, 1);

  const revision = ok(await app.call(denied.path)).notices[0].revisions[0];
  assert.equal(revision.appealDeadlineOn, '2026-11-25', 'an approved notice is never rewritten');
  assert.equal(revision.dueDateChanges[0].newDueOn, '2027-01-15');
  const deniedPerson = await person(app, denied);
  const appeal = ok(await post(app, `${denied.own}/notices/${notice.id}/appeal`,
    { revisionId: notice.revisions[0].revisionId, statement: 'Please look at my income again.' }, deniedPerson));
  assert.equal(appeal.dueDateChanges[0].previousDueOn, '2026-11-25');
  const snapshot = JSON.parse(app.db.prepare('SELECT evidence_snapshot_json FROM program_case_appeals WHERE id=?').get(appeal.id).evidence_snapshot_json);
  assert.equal(snapshot.deadline.date, '2026-11-25');
  assert.equal(snapshot.deadline.movedTo, '2027-01-15');
  assert.equal(app.db.prepare("SELECT COUNT(*) AS n FROM audit_log WHERE event='program.due_date_moved_by_emergency_order'").get().n, 4);
  assert.equal(verifyAuditLog(app.db).ok, true);
});

test('dates outside the order, finished work, other programs and later dates stay where they are', async (t) => {
  const app = await startTestServer(); t.after(() => app.close());
  const cases = { before: ['nm_medicaid', '2026-10-31'], first: ['nj_medicaid', '2026-11-01'], last: ['ut_medicaid', '2026-11-30'],
    after: ['va_medicaid', '2026-12-01'], none: ['wi_medicaid', null], otherProgram: ['PA_LIHEAP', '2026-11-15'], answered: ['tn_medicaid', '2026-11-15'] };
  for (const [name, [program, dueOn]] of Object.entries(cases)) {
    cases[name] = await openCase(app, program);
    await ask(app, cases[name], dueOn);
  }
  const waiting = ok(await app.call(cases.answered.path));
  ok(await post(app, `${cases.answered.path}/information-requests/${waiting.informationRequests[0].id}/response`,
    { version: waiting.version, note: 'The pay statement arrived.' }));
  assert.equal(ok(await post(app, ORDERS, order())).moved, 2);
  const dueOn = async (name) => (await requestOf(app, cases[name])).dueOn;
  assert.deepEqual([await dueOn('before'), await dueOn('first'), await dueOn('last'), await dueOn('after'), await dueOn('none'), await dueOn('otherProgram'), await dueOn('answered')],
    ['2026-10-31', '2027-01-15', '2027-01-15', '2026-12-01', null, '2026-11-15', '2026-11-15']);

  // A later order can move the same date again; one with an earlier new date cannot move it back.
  ok(await post(app, ORDERS, order({ title: 'Executive Order 26-11', dueThrough: '2027-01-31', newDueOn: '2027-02-28' })));
  assert.deepEqual((await requestOf(app, cases.first)).dueDateChanges.map(({ previousDueOn, newDueOn }) => [previousDueOn, newDueOn]),
    [['2026-11-01', '2027-01-15'], ['2027-01-15', '2027-02-28']]);
  assert.equal(ok(await post(app, ORDERS, order({ title: 'Local order 9', dueThrough: '2026-12-15', newDueOn: '2026-12-31' }))).moved, 0);
  assert.equal(await dueOn('first'), '2027-02-28');
});

test('a jurisdiction limit moves dates only there', async (t) => {
  const app = await startTestServer(); t.after(() => app.close());
  const newJersey = await openCase(app, 'nj_medicaid');
  const newMexico = await openCase(app, 'nm_medicaid');
  await ask(app, newJersey, '2026-11-15'); await ask(app, newMexico, '2026-11-15');
  assert.equal(ok(await post(app, ORDERS, order({ jurisdictionCode: 'NJ' }))).moved, 1);
  assert.equal((await requestOf(app, newJersey)).dueOn, '2027-01-15');
  assert.equal((await requestOf(app, newMexico)).dueOn, '2026-11-15');
  assert.equal((await post(app, ORDERS, order({ title: 'Another order', jurisdictionCode: 'ZZ' }))).status, 400);
});

test('SNAP dates wait for the federal approval, then move', async (t) => {
  const app = await startTestServer(); t.after(() => app.close());
  const snap = await openCase(app, 'nj_snap');
  const tanf = await openCase(app, 'nj_tanf');
  await ask(app, snap, '2026-11-15'); await ask(app, tanf, '2026-11-15');
  const saved = ok(await post(app, ORDERS, order({ families: ['SNAP', 'TANF'] })));
  assert.equal(saved.moved, 1);
  assert.deepEqual(saved.waitingByFamily, { SNAP: 1 });
  assert.equal((await requestOf(app, snap)).dueOn, '2026-11-15');
  const approval = { familyId: 'SNAP', reference: 'FNS waiver 2026-114', approvedOn: '2026-11-05', sourceUrl: null };
  assert.equal((await post(app, `${ORDERS}/${saved.id}/approvals`, { ...approval, approvedOn: '2026-12-05' })).status, 400, 'an approval cannot be dated ahead');
  assert.equal((await post(app, `${ORDERS}/${saved.id}/approvals`, { ...approval, familyId: 'MEDICAID' })).status, 400);
  const approved = ok(await post(app, `${ORDERS}/${saved.id}/approvals`, approval));
  assert.equal(approved.moved, 2);
  assert.equal(approved.waiting, 0);
  assert.equal((await requestOf(app, snap)).dueOn, '2027-01-15');
  assert.equal((await post(app, `${ORDERS}/${saved.id}/approvals`, approval)).status, 409);
});

test('a Medicaid review date past 90 days from the notice waits for the federal approval', async (t) => {
  const app = await startTestServer(); t.after(() => app.close());
  const denied = await openCase(app, 'nm_medicaid');
  await approvedNotice(app, denied, '2026-11-25');
  // The notice was approved November 6, so day 90 is February 4.
  assert.equal(ok(await post(app, `${ORDERS}/preview`, order({ newDueOn: '2027-02-04' }))).moves, 1);
  assert.deepEqual(ok(await post(app, `${ORDERS}/preview`, order({ newDueOn: '2027-02-05' }))).waitingByFamily, { MEDICAID: 1 });
  assert.equal(ok(await post(app, `${ORDERS}/preview`, order({ newDueOn: '2027-02-05',
    approvals: [{ familyId: 'MEDICAID', reference: 'Section 1135 approval', approvedOn: '2026-11-05', sourceUrl: null }] }))).moves, 1);
});

test('an order in force covers due dates given later, and ending it moves nothing back', async (t) => {
  const app = await startTestServer(); t.after(() => app.close());
  const early = await openCase(app, 'nm_medicaid');
  const saved = ok(await post(app, ORDERS, order()));
  assert.equal(saved.moved, 0);
  const view = await ask(app, early, '2026-11-20');
  assert.equal(view.informationRequests[0].dueOn, '2027-01-15');
  assert.equal(view.informationRequests[0].dueDateChanges[0].previousDueOn, '2026-11-20');
  const denied = await openCase(app, 'nj_medicaid');
  await approvedNotice(app, denied, '2026-11-25');
  assert.equal(ok(await app.call(denied.path)).notices[0].revisions[0].dueDateChanges.length, 1);

  assert.equal((await post(app, `${ORDERS}/${saved.id}/end`, { note: 'short' })).status, 400);
  const ended = ok(await post(app, `${ORDERS}/${saved.id}/end`, { note: 'The county offices are open again.' }));
  assert.ok(ended.endedAt);
  assert.equal(ended.moved, 2);
  assert.equal((await requestOf(app, early)).dueOn, '2027-01-15');
  const late = await openCase(app, 'ut_medicaid');
  assert.equal((await ask(app, late, '2026-11-20')).informationRequests[0].dueOn, '2026-11-20');
  assert.equal((await post(app, `${ORDERS}/${saved.id}/end`, { note: 'The county offices are open again.' })).status, 409);
});

test('only an administrator assigned to the programs records an order, and every field is checked', async (t) => {
  const app = await startTestServer(); t.after(() => app.close());
  const worker = await app.signIn('worker');
  assert.equal((await post(app, ORDERS, order(), { as: worker.cookie })).status, 403);
  const listed = ok(await app.call('/api/program-cases/emergency-orders', { as: worker.cookie }));
  assert.equal(listed.canManage, false);
  assert.deepEqual(listed.programs.filter(({ id, name }) => id === name), [], 'every program has a name people know');
  for (const wrong of [{ title: '' }, { issuedBy: 'G' }, { issuedOn: '2026-11-07' }, { reason: 'Flood' }, { sourceUrl: 'http://example.gov' },
    { families: [] }, { families: ['TANF', 'TANF'] }, { families: ['NOT_A_PROGRAM'] }, { kinds: [] }, { kinds: ['decision'] },
    { dueFrom: '2026-12-01' }, { newDueOn: '2026-11-30' }, { newDueOn: '2027-02-30' }, { extra: true },
    { approvals: [{ familyId: 'SNAP', reference: 'FNS 1', approvedOn: '2026-11-05', sourceUrl: null }] }]) {
    assert.equal((await post(app, ORDERS, order(wrong))).status, 400, JSON.stringify(wrong));
  }
  ok(await post(app, ORDERS, order()));
  assert.equal((await post(app, ORDERS, order())).json.error, 'emergency_order_already_recorded');

  await openCase(app, 'nj_tanf');
  app.db.prepare("DELETE FROM staff_program_assignments WHERE program_code='NJ_TANF' AND staff_id=(SELECT id FROM staff_users WHERE username='tester')").run();
  assert.equal((await post(app, ORDERS, order({ title: 'Second order' }))).json.error, 'staff_program_access_required');
});

test('an order is refused when the program assignments cannot be read', (t) => {
  const db = openDatabase(':memory:'); t.after(() => db.close());
  const orders = createProgramEmergencyOrders({ db, agencyId: 'agency', catalog: loadPortfolioCatalog(),
    store: { now: () => '2026-11-06T15:00:00.000Z' } });
  assert.throws(() => orders.record(order(), { id: 1, role: 'admin' }), { code: 'staff_program_access_required' });
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM program_emergency_orders').get().n, 0);
});

test('every current program belongs to a family an order can name', () => {
  assert.equal(emergencyOrderFamily('nyc_snap'), 'SNAP');
  assert.equal(emergencyOrderFamily('nyc_medicaid'), 'MEDICAID');
  assert.equal(emergencyOrderFamily('MD_CCAP'), 'CCDF');
  assert.equal(emergencyOrderFamily('SEBT'), 'SUMMER_EBT');
  for (const { programCode } of packages) assert.match(emergencyOrderFamily(programCode), /^[A-Z][A-Z0-9_]*$/, programCode);
});
