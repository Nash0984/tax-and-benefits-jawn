import assert from 'node:assert/strict';
import test from 'node:test';
import { verifyAuditLog } from '../src/audit/auditLog.js';
import { startTestServer } from './helpers/startTestServer.js';

const route = '/api/resident/benefit-interview';
const pa = 'pennsylvania-demo.localhost';
const ca = 'california-demo.localhost';
const owner = 'user_TestInterviewOwner';
const other = 'user_TestOtherResident';
const answers = {
  firstName: 'Example', lastName: 'Resident', county: 'Philadelphia', city: 'Philadelphia',
  householdSize: '3', children: '1', employmentStatus: 'Employed', grossMonthlyIncome: '1200',
  monthlyRent: '750', snapExpeditedLiquidResources: '100', tanfWorkActivity: 'Working',
  currentHealthInsurance: 'No', childCoverageNeeded: 'Yes',
};

function residentRequest(app, identity = owner, host = pa) {
  return (path, method = 'GET', body) => app.call(path, {
    method, body, anonymous: true, headers: { host, 'x-test-clerk-user': identity },
  });
}

async function start(t) {
  const app = await startTestServer({ multiAgency: true, signedIn: false, rateLimits: { signInsPerMinute: 100 } });
  app.server.prependListener('request', (request) => {
    if (request.headers['x-test-clerk-user']) request.staffClerkId = request.headers['x-test-clerk-user'];
  });
  t.after(() => app.close());
  return app;
}

function assertOK(response, status = 200) {
  assert.equal(response.status, status, response.text);
  return response.json;
}

const sign = (version) => ({ version, typedSignature: 'Example Resident', confirmed: true });

test('resident can resume and sign a Pennsylvania interview; retry does not duplicate filed program cases', async (t) => {
  const app = await start(t);
  const resident = residentRequest(app);
  const neighbor = residentRequest(app, other);
  const california = residentRequest(app, owner, ca);
  const db = app.agencyDbs.get('synthetic-alt');
  assert.equal((await app.call(route, { anonymous: true, headers: { host: pa } })).status, 401);
  assert.equal((await resident(route, 'POST', {})).status, 403);
  for (const request of [resident, neighbor, california]) assertOK(await request('/api/resident/account', 'POST', {}), 201);
  const options = assertOK(await resident(route));
  assert.deepEqual(options.availablePrograms.map((item) => item.code), ['SNAP', 'TANF', 'LIHEAP', 'CHIP']);
  assert.deepEqual(assertOK(await california(route)).availablePrograms.map((item) => item.name),
    ['CalFresh food assistance', 'CalWORKs cash assistance']);
  const { interview: draft } = assertOK(await resident(route, 'POST', {}));
  assert.equal(assertOK(await resident(route, 'POST', {})).interview.id, draft.id);
  const draftUrl = `${route}/${draft.id}`;
  const save = { version: draft.version, step: 8, answers, programs: ['CHIP', 'SNAP', 'TANF'] };
  assert.equal((await resident(draftUrl, 'PUT', { ...save, programs: ['VITA'] })).status, 400);
  assert.equal((await resident(draftUrl, 'PUT', { ...save, answers: { ...answers, ssn: '000000000' } })).status, 400);
  assert.equal((await neighbor(draftUrl, 'PUT', save)).status, 404);
  assert.equal((await california(draftUrl, 'PUT', { ...save, programs: ['SNAP'] })).status, 404);
  assert.deepEqual(assertOK(await resident(draftUrl, 'PUT', save)).interview.answers, answers);
  assert.equal((await resident(draftUrl, 'PUT', save)).status, 409);
  const resumed = assertOK(await resident(route)).interview;
  assert.equal(resumed.step, 8);
  assert.equal(assertOK(await neighbor(route)).interview, null);
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM program_cases').get().count, 0);
  assert.equal((await resident(`${draftUrl}/submit`, 'POST', { ...sign(resumed.version), confirmed: false })).status, 400);
  assert.equal((await resident(`${draftUrl}/submit`, 'POST', { ...sign(resumed.version), typedSignature: 'Wrong Name' })).status, 400);

  const results = await Promise.all(Array.from({ length: 5 }, () => resident(`${draftUrl}/submit`, 'POST', sign(resumed.version))));
  const receipt = assertOK(results[0]).interview.receipt;
  assert.equal(receipt.authorityReceipt, false);
  assert.equal(receipt.kind, 'local-test-application');
  assert.equal(receipt.cases.length, 3);
  for (const result of results) assert.deepEqual(assertOK(result).interview.receipt, receipt);
  assert.deepEqual(assertOK(await resident(route)).interview.receipt, receipt);
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM program_case_filings').get().count, 3);
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM program_case_submissions').get().count, 0);
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM resident_case_links').get().count, 3);
  assert.deepEqual(assertOK(await resident(route)).interview.answers, {});
  assert.equal((await neighbor(`${draftUrl}/submit`, 'POST', sign(resumed.version))).status, 404);
  assert.equal((await california(`${draftUrl}/submit`, 'POST', sign(resumed.version))).status, 404);

  const staff = await app.signIn('tester', undefined, pa);
  assert.equal(staff.status, 200);
  for (const entry of receipt.cases) {
    const read = `/api/person/program-cases/${entry.id}`;
    assert.equal((await neighbor(read)).status, 401);
    assert.equal((await california(read)).status, 401);
    const detail = assertOK(await resident(read));
    assert.equal(detail.workflowState, 'filed');
    assert.equal(detail.decision, null);
    assert.equal(detail.filings[0].receiptId, entry.receiptId);
    assert.equal(detail.residentInterview.signedName, 'Example Resident');
    const keys = detail.residentInterview.answers.map(({ key }) => key);
    assert.equal(keys.includes('snapExpeditedLiquidResources'), detail.programCode === 'PA_SNAP');
    assert.equal(keys.includes('currentHealthInsurance'), detail.programCode === 'PA_CHIP');
    if (detail.programCode === 'PA_SNAP') assert.equal(detail.facts.monthlyGrossIncome, 1200);
    assert.equal((await resident(`/api/program-cases/${entry.id}`)).status, 401);
    const staffDetail = assertOK(await app.call(`/api/program-cases/${entry.id}`, { as: staff.cookie, headers: { host: pa } }));
    assert.deepEqual(staffDetail.residentInterview, detail.residentInterview);
  }
  assert.equal(assertOK(await resident('/api/resident/workspace')).applications.length, 3);
  assert.equal(verifyAuditLog(db).ok, true);
});

test('failed second program filing rolls back all California cases and leaves a retryable draft', async (t) => {
  const app = await start(t);
  const resident = residentRequest(app, owner, ca);
  const db = app.agencyDbs.get('california-demo');
  assertOK(await resident('/api/resident/account', 'POST', {}), 201);
  const { interview: draft } = assertOK(await resident(route, 'POST', {}));
  const url = `${route}/${draft.id}`;
  const { interview: ready } = assertOK(await resident(url, 'PUT', {
    version: draft.version, step: 8, answers: { ...answers, county: 'Los Angeles' }, programs: ['SNAP', 'TANF'],
  }));
  db.exec(`CREATE TEMP TRIGGER fail_second_program BEFORE INSERT ON program_cases
    WHEN NEW.program_code='ca_tanf' BEGIN SELECT RAISE(ABORT, 'test second program failure'); END`);
  assert.equal((await resident(`${url}/submit`, 'POST', sign(ready.version))).status, 500);
  for (const table of ['program_cases', 'program_case_filings', 'resident_case_links']) {
    assert.equal(db.prepare(`SELECT COUNT(*) AS count FROM ${table}`).get().count, 0, table);
  }
  assert.deepEqual(assertOK(await resident(route)).interview, ready);
  db.exec('DROP TRIGGER fail_second_program');
  const { interview } = assertOK(await resident(`${url}/submit`, 'POST', sign(ready.version)));
  assert.deepEqual(interview.receipt.cases.map(({ program }) => program), ['CalFresh food assistance', 'CalWORKs cash assistance']);
  assert.equal(verifyAuditLog(db).ok, true);
});
