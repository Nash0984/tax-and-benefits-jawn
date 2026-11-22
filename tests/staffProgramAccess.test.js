import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { startTestServer } from './helpers/startTestServer.js';

test('signed-in same-agency staff get only their assigned programs across HTTP and MCP', async (t) => {
  const app = await startTestServer({ seedStaffProgramAccess: false });
  t.after(() => app.close());
  const worker = (await app.signIn('worker')).cookie;
  const admin = (await app.signIn('tester')).cookie;
  assert.ok(worker && admin && worker !== admin);
  const call = (path, as = worker, method = 'GET', body) => app.call(path, { as, method, body });
  const base = '/api/program-cases';
  const assignment = (username, programCode, granted, as = admin) =>
    call(`/api/admin/staff/${username}/program-access`, as, 'PATCH', { programCode, granted });
  const mcp = async (name, args = {}) => (await call('/api/mcp', worker, 'POST', {
    jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args },
  })).json.result;
  const packages = (await call(`${base}/catalog`)).json.packages;
  const medicaid = packages.find((item) => item.programCode === 'nm_medicaid');
  const snap = packages.find((item) => item.programCode === 'SNAP' && item.jurisdictionCode === 'US');
  const create = (pkg, as = admin) => call(base, as, 'POST', { packageId: pkg.id, policyDate: '2026-11-10' });

  assert.deepEqual((await call(base, admin)).json.cases, []);
  assert.equal((await create(medicaid)).json.error, 'staff_program_access_required', 'administrator role alone gives no case access');
  assert.equal((await assignment('worker', 'NM_MEDICAID', true, worker)).status, 403);
  assert.equal((await assignment('worker', 'ALL', true)).status, 400);
  assert.equal((await assignment('tester', 'NM_MEDICAID', true)).status, 200);
  assert.equal((await assignment('tester', 'SNAP', true)).status, 200);
  const a = await create(medicaid);
  const b = await create(snap);
  assert.equal(a.status, 201, a.text);
  assert.equal(b.status, 201, b.text);
  const allowed = `${base}/${a.json.id}`;
  const other = `${base}/${b.json.id}`;
  const stubId = randomUUID();
  assert.equal((await call(allowed)).status, 404);
  assert.equal((await assignment('worker', 'NM_MEDICAID', true)).status, 200);
  assert.deepEqual((await call(base)).json.cases.map(({ id }) => id), [a.json.id]);
  assert.deepEqual((await mcp('list_program_cases')).structuredContent.cases.map(({ id }) => id), [a.json.id]);
  assert.equal((await call(allowed)).status, 200);
  assert.equal((await mcp('read_program_case', { caseId: a.json.id })).isError, false);
  const otherCase = await call(other);
  assert.equal(otherCase.status, 404);
  assert.deepEqual(otherCase.json, (await call(`${base}/${stubId}`)).json);
  assert.equal((await create(snap, worker)).status, 403);
  assert.equal((await call('/api/cases')).status, 403);
  assert.equal((await call(`/api/admin/people/${b.json.personId}/access-code`, worker, 'POST', {})).status, 404);
  assert.equal((await call('/api/consents', worker, 'POST', { personId: b.json.personId, partnerId: 'example' })).status, 404);
  for (const suffix of ['/decision', '/submit', '/notices', '/access-code', `/partner-evidence/${stubId}/review`,
    `/lifecycle-events/${stubId}/evaluate`, `/lifecycle-events/${stubId}/status`]) {
    assert.equal((await call(`${other}${suffix}`, worker, 'POST', {})).status, 404, suffix);
  }
  assert.equal((await call(`${other}/lifecycle-events/${stubId}/evidence/${stubId}/file`)).status, 404);
  assert.equal((await call(`/api/program-case-appeals/${stubId}/review`, worker, 'POST', { action: 'start_review' })).status, 404);
  for (const [name, args] of [['read_program_case', { caseId: b.json.id }],
    ['evaluate_program_case', { caseId: b.json.id, version: b.json.version }]]) {
    const found = await mcp(name, args);
    assert.equal(found.isError, true);
    assert.equal(found.structuredContent.error, 'program_case_not_found');
  }
  assert.equal((await call(`${allowed}/access-code`, worker, 'POST', {})).status, 201);
  assert.equal((await assignment('worker', 'SNAP', true)).status, 200);
  assert.equal((await call(other)).status, 200);
  assert.equal((await call('/api/cases')).status, 200);
  assert.equal((await assignment('worker', 'SNAP', false)).status, 200);
  assert.equal((await call(other)).status, 404, 'revocation applies to the session already in use');
  assert.equal((await call(allowed)).status, 200);
  assert.equal((await assignment('worker', 'NM_MEDICAID', false)).status, 200);
  assert.deepEqual((await call(base)).json.cases, []);
  assert.deepEqual((await mcp('list_program_cases')).structuredContent.cases, []);
  const history = (await call('/api/admin/staff/history', admin)).json.history;
  assert.equal(history.filter(({ targetAccount, action }) => targetAccount === 'worker'
    && action === 'Program assignment removed: SNAP').length, 1);
});
