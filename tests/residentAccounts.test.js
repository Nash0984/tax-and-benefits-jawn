import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { startTestServer } from './helpers/startTestServer.js';
import { verifyAuditLog } from '../src/audit/auditLog.js';

function identityRequest(app, clerkId, path, options = {}) {
  return app.call(path, {
    ...options,
    anonymous: true,
    headers: { ...options.headers, 'x-test-clerk-user': clerkId },
  });
}

function injectTestClerkIdentity(app) {
  app.server.prependListener('request', (request) => {
    const identity = request.headers['x-test-clerk-user'];
    if (typeof identity === 'string') request.staffClerkId = identity;
  });
}

test('resident account links only explicitly proven income cases and never grant staff access', async (t) => {
  const app = await startTestServer({ signedIn: false });
  injectTestClerkIdentity(app);
  t.after(() => app.close());
  const clerkId = 'user_ResidentAlpha';
  assert.equal((await app.call('/api/resident/account', { anonymous: true })).status, 401);
  assert.equal((await identityRequest(app, clerkId, '/api/resident/account')).json.account, null);
  assert.equal(
    (await identityRequest(app, clerkId, '/api/resident/workspace')).json.applications.length,
    0,
  );

  const opened = await identityRequest(app, clerkId, '/api/resident/account', {
    method: 'POST',
    body: {},
  });
  assert.equal(opened.status, 201, opened.text);
  assert.equal(opened.json.account.agencyId, 'synthetic-demo');
  assert.equal(
    (await identityRequest(app, clerkId, '/api/resident/account', { method: 'POST', body: {} }))
      .json.account.createdAt,
    opened.json.account.createdAt,
    'opening again is idempotent',
  );

  const staff = await app.signIn('tester');
  const targetCaseId = app.caseIdFor('4826');
  const issued = await app.call(`/api/cases/${targetCaseId}/applicant-access`, {
    method: 'POST',
    body: {},
    as: staff.cookie,
  });
  const mistaken = await identityRequest(app, clerkId, '/api/resident/links', {
    method: 'POST',
    body: { kind: 'income', applicationNumber: '4821', code: issued.json.code },
  });
  assert.equal(mistaken.status, 401);
  const linked = await identityRequest(app, clerkId, '/api/resident/links', {
    method: 'POST',
    body: { kind: 'income', applicationNumber: '4826', code: issued.json.code },
  });
  assert.equal(linked.status, 201, linked.text);
  const replay = await identityRequest(app, clerkId, '/api/resident/links', {
    method: 'POST',
    body: { kind: 'income', applicationNumber: '4826', code: issued.json.code },
  });
  assert.equal(replay.status, 401, 'link proof is single-use');

  assert.equal((await identityRequest(app, clerkId, '/api/applications/4826')).status, 200);
  assert.equal((await identityRequest(app, clerkId, '/api/applications/4821')).status, 401);
  const legacyApplicant = await app.applicantSession('4821');
  assert.equal(legacyApplicant.status, 200);
  assert.equal(
    (await app.call('/api/applications/4821', { as: legacyApplicant.cookie })).status,
    200,
    'existing code-based applicant access remains available during the transition',
  );
  assert.equal(
    (await identityRequest(app, clerkId, '/api/cases')).status,
    401,
    'resident membership is not a staff grant',
  );
  assert.equal(
    (
      await identityRequest(app, clerkId, `/api/cases/${targetCaseId}/applicant-access`, {
        method: 'POST',
        body: {},
      })
    ).status,
    401,
  );
  assert.equal(
    app.db.prepare('SELECT COUNT(*) AS n FROM staff_users WHERE clerk_user_id=?').get(clerkId).n,
    0,
  );
  assert.equal(
    app.db
      .prepare('SELECT COUNT(*) AS n FROM resident_memberships WHERE clerk_user_id=?')
      .get(clerkId).n,
    1,
  );
  const workspace = await identityRequest(app, clerkId, '/api/resident/workspace');
  assert.deepEqual(
    workspace.json.applications.map((item) => item.id),
    ['4826'],
  );
  assert.equal(workspace.json.applications[0].kind, 'income');
  assert.equal(workspace.json.applications[0].requests[0].status, 'open');

  const removed = await identityRequest(app, clerkId, '/api/resident/links/income/4826', {
    method: 'DELETE',
  });
  assert.equal(removed.status, 200, removed.text);
  assert.equal((await identityRequest(app, clerkId, '/api/applications/4826')).status, 401);
  assert.equal(
    app.db.prepare('SELECT COUNT(*) AS n FROM cases').get().n,
    6,
    'unlinking does not delete the application',
  );
  assert.equal(verifyAuditLog(app.db).ok, true);
});

test('resident program-case links bind the exact person and retain requests and filing receipts', async (t) => {
  const app = await startTestServer({ signedIn: false });
  injectTestClerkIdentity(app);
  t.after(() => app.close());
  const clerkId = 'user_ResidentProgram';
  const staff = await app.signIn('tester');
  const catalog = (await app.call('/api/program-cases/catalog', { as: staff.cookie })).json;
  const packageValue = catalog.packages.find((item) => item.programCode === 'nm_medicaid');
  const created = await app.call('/api/program-cases', {
    method: 'POST',
    body: { packageId: packageValue.id, policyDate: '2026-11-10' },
    as: staff.cookie,
  });
  assert.equal(created.status, 201, created.text);
  const id = created.json.id;
  const path = `/api/program-cases/${id}`;
  const code = await app.call(`${path}/access-code`, {
    method: 'POST',
    body: {},
    as: staff.cookie,
  });
  assert.equal(code.status, 201, code.text);

  const at = '2026-11-10T12:00:00.000Z';
  const requestId = randomUUID();
  app.db
    .prepare(
      `INSERT INTO program_case_information_requests
    (id,case_id,agency_id,items_json,due_on,responsible_party,status,actor,requested_at)
    VALUES(?,?,?,?,?,'applicant','open','staff:test',?)`,
    )
    .run(
      requestId,
      id,
      'synthetic-demo',
      JSON.stringify(['Provide a current address.']),
      '2026-12-01',
      at,
    );
  const filingId = randomUUID();
  app.db
    .prepare(
      `INSERT INTO program_case_filings
    (id,case_id,agency_id,input_hash,snapshot_json,actor,filed_at)
    VALUES(?,?,?,?,?,'person:test',?)`,
    )
    .run(filingId, id, 'synthetic-demo', 'a'.repeat(64), '{}', at);
  app.db
    .prepare(
      `INSERT INTO program_case_decisions (id,case_id,agency_id,decision_json,created_at)
    VALUES(?,?,?,?,?)`,
    )
    .run(
      randomUUID(),
      id,
      'synthetic-demo',
      JSON.stringify({ decision: 'request_information', note: 'A retained historical note.', at }),
      at,
    );
  const decisionsBefore = app.db
    .prepare('SELECT COUNT(*) AS n FROM program_case_decisions WHERE case_id=?')
    .get(id).n;
  const filingsBefore = app.db
    .prepare('SELECT COUNT(*) AS n FROM program_case_filings WHERE case_id=?')
    .get(id).n;

  await identityRequest(app, clerkId, '/api/resident/account', { method: 'POST', body: {} });
  const wrongPerson = await identityRequest(app, clerkId, '/api/resident/links', {
    method: 'POST',
    body: { kind: 'program-case', caseId: id, personId: 'pc-wrong-person', code: code.json.code },
  });
  assert.equal(wrongPerson.status, 401);
  const wrongCase = await identityRequest(app, clerkId, '/api/resident/links', {
    method: 'POST',
    body: {
      kind: 'program-case',
      caseId: randomUUID(),
      personId: code.json.personId,
      code: code.json.code,
    },
  });
  assert.equal(wrongCase.status, 401);
  const replacement = await app.call(`${path}/access-code`, {
    method: 'POST',
    body: {},
    as: staff.cookie,
  });
  const linked = await identityRequest(app, clerkId, '/api/resident/links', {
    method: 'POST',
    body: {
      kind: 'program-case',
      caseId: id,
      personId: replacement.json.personId,
      code: replacement.json.code,
    },
  });
  assert.equal(linked.status, 201, linked.text);
  assert.equal(
    (
      await identityRequest(app, clerkId, '/api/resident/links', {
        method: 'POST',
        body: {
          kind: 'program-case',
          caseId: id,
          personId: replacement.json.personId,
          code: replacement.json.code,
        },
      })
    ).status,
    401,
    'program-case proof cannot be replayed',
  );
  const session = await identityRequest(app, clerkId, '/api/person/session');
  assert.equal(session.json.person.residentAccount, true);
  const listed = await identityRequest(app, clerkId, '/api/person/program-cases');
  assert.deepEqual(
    listed.json.cases.map((item) => item.id),
    [id],
  );
  const own = await identityRequest(app, clerkId, `/api/person/program-cases/${id}`);
  assert.equal(own.status, 200, own.text);
  assert.equal(
    own.json.informationRequests.find((item) => item.id === requestId).items[0],
    'Provide a current address.',
  );
  assert.equal(own.json.filings.find((item) => item.id === filingId).authorityReceipt, false);
  assert.equal(own.json.decisions[0].note, 'A retained historical note.');
  const response = await identityRequest(
    app,
    clerkId,
    `/api/person/program-cases/${id}/information-requests/${requestId}/response`,
    {
      method: 'POST',
      body: {
        version: own.json.version,
        note: 'The resident confirmed the requested address.',
      },
    },
  );
  assert.equal(response.status, 200, response.text);
  assert.equal(
    response.json.informationRequests.find((item) => item.id === requestId).response.note,
    'The resident confirmed the requested address.',
  );
  const filed = await identityRequest(app, clerkId, `/api/person/program-cases/${id}/file`, {
    method: 'POST',
    body: { version: response.json.version },
  });
  assert.equal(filed.status, 200, filed.text);
  assert.equal(filed.json.filings.length, filingsBefore + 1);
  assert.equal(
    filed.json.filings.every((item) => item.authorityReceipt === false),
    true,
  );
  const workspace = await identityRequest(app, clerkId, '/api/resident/workspace');
  assert.deepEqual(
    workspace.json.applications[0].requests,
    [],
    'completed requests are not mislabeled as outstanding',
  );
  assert.equal(workspace.json.applications[0].receipts[0].authorityReceipt, false);
  assert.equal(
    app.db.prepare('SELECT COUNT(*) AS n FROM program_case_decisions WHERE case_id=?').get(id).n,
    decisionsBefore,
  );
  assert.equal(
    app.db.prepare('SELECT COUNT(*) AS n FROM program_case_filings WHERE case_id=?').get(id).n,
    filingsBefore + 1,
  );
});

test('resident proof codes expire and agency-local identity cannot use another agency code', async (t) => {
  let milliseconds = Date.parse('2026-11-10T12:00:00.000Z');
  const app = await startTestServer({
    signedIn: false,
    multiAgency: true,
    clock: () => new Date(milliseconds),
  });
  injectTestClerkIdentity(app);
  t.after(() => app.close());
  const clerkId = 'user_ResidentScope';
  const staff = await app.signIn('tester');
  const targetCaseId = app.caseIdFor('4826');
  const access = await app.call(`/api/cases/${targetCaseId}/applicant-access`, {
    method: 'POST',
    body: {},
    as: staff.cookie,
  });
  await identityRequest(app, clerkId, '/api/resident/account', { method: 'POST', body: {} });
  milliseconds += 24 * 60 * 60 * 1000 + 1;
  const expired = await identityRequest(app, clerkId, '/api/resident/links', {
    method: 'POST',
    body: { kind: 'income', applicationNumber: '4826', code: access.json.code },
  });
  assert.equal(expired.status, 401);

  milliseconds = Date.parse('2026-11-10T12:00:00.000Z');
  const fresh = await app.call(`/api/cases/${targetCaseId}/applicant-access`, {
    method: 'POST',
    body: {},
    as: staff.cookie,
  });
  const otherAgency = app.tenants.find((tenant) => tenant.agencyId !== 'synthetic-demo');
  const otherHost = otherAgency.hostnames[0];
  const otherAccount = await identityRequest(app, clerkId, '/api/resident/account', {
    method: 'POST',
    body: {},
    headers: { host: otherHost },
  });
  assert.equal(otherAccount.status, 201, otherAccount.text);
  const crossAgency = await identityRequest(app, clerkId, '/api/resident/links', {
    method: 'POST',
    body: { kind: 'income', applicationNumber: '4826', code: fresh.json.code },
    headers: { host: otherHost },
  });
  assert.equal(crossAgency.status, 401);
  assert.equal(
    app.agencyDbs
      .get(otherAgency.agencyId)
      .prepare('SELECT COUNT(*) AS n FROM resident_case_links')
      .get().n,
    0,
  );
});
