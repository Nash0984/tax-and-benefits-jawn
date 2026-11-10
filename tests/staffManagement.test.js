import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createStaffAuth } from '../src/auth/staffAuth.js';
import { appendAudit, verifyAuditLog } from '../src/audit/auditLog.js';
import { startTestServer, TEST_PASSWORD } from './helpers/startTestServer.js';

const grant = (username, role = 'caseworker') => ({
  username, displayName: 'Synthetic Staff', role, identityVerified: true,
});
const post = (body) => ({ method: 'POST', body, anonymous: true });

async function clerkApp(t, options = {}) {
  const app = await startTestServer({ signedIn: false, staffAuthMode: 'clerk', ...options });
  t.after(() => app.close());
  let identity = null;
  app.server.prependListener('request', (request) => { request.staffClerkId = identity; });
  function link(auth, username, id) {
    auth.linkClerkAccount({ code: auth.issueClerkLink(username, 'synthetic operator').code }, id);
  }
  link(app.staff, 'tester', 'user_Admin');
  link(app.staff, 'worker', 'user_Worker');
  return { ...app, identity: (id) => { identity = id; }, link };
}

test('every staff management API rejects anonymous, unapproved, caseworker and disabled administrator requests', async (t) => {
  const app = await clerkApp(t);
  app.staff.createUser({ username: 'secondadmin', displayName: 'Other Admin', role: 'admin', password: TEST_PASSWORD }, 'test');
  const operations = [
    ['/api/admin/staff', { anonymous: true }],
    ['/api/admin/staff/history', { anonymous: true }],
    ['/api/admin/staff', post(grant('created'))],
    ['/api/admin/staff/worker/link', post({ identityVerified: true })],
    ['/api/admin/staff/worker/status', post({ disabled: true })],
  ];
  for (const [id, expected] of [[null, 401], ['user_Unapproved', 403], ['user_Worker', 403]]) {
    app.identity(id);
    for (const [path, init] of operations) assert.equal((await app.call(path, init)).status, expected);
  }
  app.identity('user_Admin');
  assert.equal((await app.call('/api/admin/staff', { anonymous: true })).status, 200);
  app.staff.setDisabled('tester', true, 'test');
  for (const [path, init] of operations) assert.equal((await app.call(path, init)).status, 403);
  assert.equal(app.staff.countUsers(), 3);
  assert.equal(app.db.prepare('SELECT disabled_at FROM staff_users WHERE username = ?').get('worker').disabled_at, null);
});

test('administrators create validated local grants, issue once-only codes and cannot grant ownership or rebind linked identities', async (t) => {
  const app = await clerkApp(t);
  app.identity('user_Admin');
  for (const body of [
    { ...grant('badowner'), isOwner: true },
    { ...grant('badid'), clerk_user_id: 'user_Admin' },
    { ...grant('badpassword'), password: TEST_PASSWORD },
    { ...grant('badrole'), role: 'owner' },
    { ...grant('unchecked'), identityVerified: false },
    { ...grant('badname'), displayName: ' ' },
  ]) assert.equal((await app.call('/api/admin/staff', post(body))).status, 400);
  assert.equal(app.staff.countUsers(), 2);
  const created = await app.call('/api/admin/staff', post(grant('newworker')));
  assert.equal(created.status, 201);
  assert.equal(created.headers.get('cache-control'), 'no-store');
  assert.equal(created.json.temporaryPassword, undefined);
  assert.equal(created.json.user.isOwner, false);
  assert.equal(created.json.user.role, 'caseworker');
  const code = created.json.link.code;
  assert.ok(code);
  assert.equal((await app.call('/api/admin/staff', post(grant('newworker')))).status, 409);
  const list = await app.call('/api/admin/staff', { anonymous: true });
  const row = list.json.staff.find((staff) => staff.username === 'newworker');
  assert.equal(row.linked, false);
  assert.equal(row.disabled, false);
  assert.equal(row.linkExpiresAt, created.json.link.expiresAt);
  assert.equal(list.text.includes(code), false);
  assert.equal(/password_hash|code_hash|clerk_user_id/.test(list.text), false);
  assert.equal((await app.call('/api/admin/staff/newworker/link', post({ identityVerified: false }))).status, 400);
  const replacement = await app.call('/api/admin/staff/newworker/link', post({ identityVerified: true }));
  assert.equal(replacement.status, 201);
  assert.equal(replacement.headers.get('cache-control'), 'no-store');
  app.identity('user_NewWorker');
  assert.equal((await app.call('/api/staff/link', post({ code }))).status, 401);
  assert.equal((await app.call('/api/staff/link', post({ code: replacement.json.code }))).json.user.role, 'caseworker');
  app.identity('user_Replay');
  assert.equal((await app.call('/api/staff/link', post({ code: replacement.json.code }))).status, 401);
  app.identity('user_Admin');
  assert.equal((await app.call('/api/admin/staff/newworker/link', post({ identityVerified: true }))).status, 409);
  const after = (await app.call('/api/admin/staff', { anonymous: true })).json.staff.find((staff) => staff.username === 'newworker');
  assert.equal(after.linked, true);
  assert.equal(after.linkExpiresAt, null);
  const administrator = await app.call('/api/admin/staff', post(grant('delegatedadmin', 'admin')));
  assert.equal(administrator.status, 201);
  assert.equal(administrator.json.user.role, 'admin');
  assert.equal(administrator.json.user.isOwner, false);
  assert.equal(JSON.stringify(app.db.prepare('SELECT * FROM audit_log').all()).includes(replacement.json.code), false);
  assert.equal(verifyAuditLog(app.db).ok, true);
});

test('owner protection, exact status validation, immediate revocation and pending-code invalidation are server enforced', async (t) => {
  const app = await clerkApp(t);
  app.staff.assignOwner('tester', 'test');
  app.identity('user_Admin');
  const status = (name, body) => app.call(`/api/admin/staff/${name}/status`, post(body));
  assert.equal((await status('tester', { disabled: true })).json.error, 'owner_protected');
  for (const body of [{}, { disabled: 'false' }, { disabled: true, isOwner: false }]) {
    assert.equal((await status('worker', body)).status, 400);
  }
  assert.equal((await status('missing', { disabled: true })).status, 404);
  assert.equal((await status('worker', { disabled: true })).status, 200);
  app.identity('user_Worker');
  assert.equal((await app.call('/api/cases', { anonymous: true })).status, 403);
  app.identity('user_Admin');
  assert.equal((await status('worker', { disabled: false })).status, 200);
  app.identity('user_Worker');
  assert.equal((await app.call('/api/cases', { anonymous: true })).status, 200);
  app.identity('user_Admin');
  const created = (await app.call('/api/admin/staff', post(grant('pending')))).json;
  assert.equal((await status('pending', { disabled: true })).status, 200);
  assert.equal(app.db.prepare('SELECT COUNT(*) AS n FROM staff_clerk_links').get().n, 0);
  assert.equal((await app.call('/api/admin/staff/pending/link', post({ identityVerified: true }))).status, 404);
  assert.equal((await status('pending', { disabled: false })).status, 200);
  app.identity('user_Pending');
  assert.equal((await app.call('/api/staff/link', post({ code: created.link.code }))).status, 401);
  app.identity('user_Admin');
  const list = (await app.call('/api/admin/staff', { anonymous: true })).json.staff;
  assert.equal(list.find((staff) => staff.username === 'tester').isOwner, true);
  assert.equal(list.find((staff) => staff.username === 'pending').linkExpiresAt, null);
});

test('management-issued link codes expire at the exact deadline and never appear in listings again', async (t) => {
  let time = new Date('2026-11-10T12:00:00Z');
  const app = await clerkApp(t, { clock: () => time });
  app.identity('user_Admin');
  const issued = (await app.call('/api/admin/staff', post(grant('expiring')))).json.link;
  assert.equal(issued.expiresAt, '2026-11-10T12:30:00.000Z');
  time = new Date(issued.expiresAt);
  app.identity('user_Expired');
  assert.equal((await app.call('/api/staff/link', post({ code: issued.code }))).status, 401);
  app.identity('user_Admin');
  const row = (await app.call('/api/admin/staff', { anonymous: true })).json.staff.find((staff) => staff.username === 'expiring');
  assert.equal(row.linkExpiresAt, null);
});

test('staff management stays within the exact-host agency, even with forged scope and forwarding headers', async (t) => {
  const app = await clerkApp(t, { multiAgency: true });
  const alternate = createStaffAuth({ db: app.agencyDbs.get('synthetic-alt') });
  app.link(alternate, 'worker', 'user_Admin');
  app.identity('user_Admin');
  const created = await app.call('/api/admin/staff', {
    ...post(grant('agencyone')), headers: { 'x-forwarded-host': 'synthetic-alt.localhost', 'x-agency-id': 'synthetic-alt' },
  });
  assert.equal(created.status, 201);
  const otherHost = { host: 'synthetic-alt.localhost' };
  assert.equal((await app.call('/api/admin/staff', { anonymous: true, headers: otherHost })).status, 403);
  assert.equal((await app.call('/api/admin/staff/worker/status', { ...post({ disabled: true }), headers: otherHost })).status, 403);
  app.link(alternate, 'tester', 'user_AltAdmin');
  app.identity('user_AltAdmin');
  const list = await app.call('/api/admin/staff?agencyId=synthetic-demo', { anonymous: true, headers: otherHost });
  assert.equal(list.status, 200);
  assert.equal(list.json.staff.some((staff) => staff.username === 'agencyone'), false);
  assert.equal((await app.call('/api/admin/staff/agencyone/link', { ...post({ identityVerified: true }), headers: otherHost })).status, 404);
  assert.equal((await app.call('/api/admin/staff/agencyone/status', { ...post({ disabled: true }), headers: otherHost })).status, 404);
  app.identity('user_Fresh');
  assert.equal((await app.call('/api/staff/link', { ...post({ code: created.json.link.code }), headers: otherHost })).status, 401);
  app.identity('user_Admin');
  assert.equal((await app.call('/api/admin/staff', { ...post({ ...grant('forged'), agencyId: 'synthetic-alt' }) })).status, 400);
  assert.equal((await app.call('/api/admin/staff/worker/status', {
    ...post({ disabled: true }), headers: { origin: 'https://untrusted.invalid' },
  })).status, 403);
  assert.equal(alternate.listUsers().find((staff) => staff.username === 'worker').disabled, false);
});

test('owners and administrators review only safe staff access fields without changing the audit chain', async (t) => {
  const app = await clerkApp(t);
  app.staff.assignOwner('tester', 'test');
  app.identity('user_Admin');
  const created = (await app.call('/api/admin/staff', post(grant('historyworker')))).json;
  const replacement = (await app.call('/api/admin/staff/historyworker/link', post({ identityVerified: true }))).json;
  app.identity('user_HistoryWorker');
  assert.equal((await app.call('/api/staff/link', post({ code: replacement.code }))).status, 200);
  app.identity('user_Admin');
  for (const disabled of [true, false]) {
    assert.equal((await app.call('/api/admin/staff/historyworker/status', post({ disabled }))).status, 200);
  }
  const secrets = {
    code: 'sensitive-code-fixture', code_hash: 'sensitive-hash-fixture',
    clerk_user_id: 'user_PrivateFixture', household: 'private-household-fixture',
  };
  appendAudit(app.db, { actor: 'private-household-actor', event: 'household.updated', caseId: 1, details: secrets });
  appendAudit(app.db, { actor: 'private-case-actor', event: 'staff.disabled', caseId: 1, details: secrets });
  // Even extra data on a permitted event is not serialized.
  appendAudit(app.db, { actor: 'user_PrivateFixture', event: 'staff.enabled', details: { username: 'historyworker', ...secrets } });
  appendAudit(app.db, { actor: 'staff:99999', event: 'staff.clerk_link_issued', details: { userId: 99999 } });
  const before = app.db.prepare('SELECT * FROM audit_log ORDER BY seq').all();
  const response = await app.call('/api/admin/staff/history', { anonymous: true });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.deepEqual(Object.keys(response.json).sort(), ['history', 'nextBefore']);
  assert.equal(response.json.nextBefore, null);
  const targetHistory = response.json.history.filter((row) => row.targetAccount === 'historyworker');
  assert.deepEqual(targetHistory.slice(1).map((row) => [row.actor, row.action]), [
    ['tester', 'Staff access enabled'],
    ['tester', 'Staff access disabled'],
    ['historyworker', 'Access link consumed'],
    ['tester', 'Access link issued'],
    ['tester', 'Access link issued'],
    ['tester', 'Staff grant created'],
  ]);
  assert.equal(targetHistory[0].actor, 'Agency operator (legacy record)');
  assert.equal(response.json.history[0].targetAccount, 'Unavailable account');
  for (const row of response.json.history) {
    assert.deepEqual(Object.keys(row).sort(), ['action', 'actor', 'targetAccount', 'timestamp']);
    assert.ok(Number.isFinite(Date.parse(row.timestamp)));
  }
  for (const value of [...Object.values(secrets), created.link.code, replacement.code, 'private-case-actor', 'private-household-actor']) {
    assert.equal(response.text.includes(value), false);
  }
  assert.equal(/details_json|previous_hash|clerk_user_id|code_hash|case_id|"hash"/.test(response.text), false);
  assert.deepEqual(app.db.prepare('SELECT * FROM audit_log ORDER BY seq').all(), before);
  assert.equal(verifyAuditLog(app.db).ok, true);
  app.staff.createUser({ username: 'reviewadmin', displayName: 'Reviewer', role: 'admin', password: TEST_PASSWORD }, 'test');
  app.link(app.staff, 'reviewadmin', 'user_ReviewAdmin');
  app.identity('user_ReviewAdmin');
  assert.equal((await app.call('/api/admin/staff/history', { anonymous: true })).status, 200);
});

test('staff history uses bounded stable newest-first pages and rejects invalid cursors', async (t) => {
  const app = await clerkApp(t);
  app.identity('user_Admin');
  const start = app.db.prepare('SELECT MAX(seq) AS n FROM audit_log').get().n;
  for (let index = 0; index < 55; index++) {
    appendAudit(app.db, {
      actor: 'staff:1', event: 'staff.enabled', details: { username: 'worker' },
      at: new Date(Date.UTC(2026, 10, 10, 12, 0, index)).toISOString(),
    });
  }
  const first = (await app.call('/api/admin/staff/history', { anonymous: true })).json;
  assert.equal(first.history.length, 50);
  assert.equal(first.history[0].timestamp, '2026-11-10T12:00:54.000Z');
  assert.equal(first.history[49].timestamp, '2026-11-10T12:00:05.000Z');
  assert.equal(first.nextBefore, start + 6);
  appendAudit(app.db, { actor: 'staff:1', event: 'staff.disabled', details: { username: 'worker' } });
  const second = (await app.call(`/api/admin/staff/history?before=${first.nextBefore}`, { anonymous: true })).json;
  assert.equal(second.history[0].timestamp, '2026-11-10T12:00:04.000Z');
  assert.equal(second.nextBefore, null);
  assert.equal(second.history.some((row) => row.action === 'Staff access disabled'), false);
  const empty = await app.call('/api/admin/staff/history?before=1', { anonymous: true });
  assert.deepEqual(empty.json, { history: [], nextBefore: null });
  for (const cursor of ['', '0', '-1', '1.5', 'NaN', '1e3', '9007199254740992', '1%20OR%201=1', '2&before=3']) {
    assert.equal((await app.call(`/api/admin/staff/history?before=${cursor}`, { anonymous: true })).status, 400);
  }
});

test('history resolves legacy actors without guessing between duplicate display names', async (t) => {
  const app = await clerkApp(t);
  app.identity('user_Admin');
  for (const actor of ['Plain Caseworker', 'staff-admin script', 'owner setup']) {
    appendAudit(app.db, { actor, event: 'staff.enabled', details: { username: 'worker' } });
  }
  let history = (await app.call('/api/admin/staff/history', { anonymous: true })).json.history;
  assert.deepEqual(history.slice(0, 3).map((row) => row.actor), ['Owner setup', 'Private staff administration', 'worker']);
  app.staff.createUser({ username: 'duplicate', displayName: 'Plain Caseworker', role: 'caseworker', password: TEST_PASSWORD }, 'staff:1');
  history = (await app.call('/api/admin/staff/history', { anonymous: true })).json.history;
  assert.equal(history.find((row) => row.action === 'Staff access enabled' && row.targetAccount === 'worker').actor, 'Owner setup');
  assert.equal(history[3].actor, 'Agency operator (legacy record)');
});

test('staff history follows exact-host agency permissions and ignores forged scope', async (t) => {
  const app = await clerkApp(t, { multiAgency: true });
  const alternateDb = app.agencyDbs.get('synthetic-alt');
  const alternate = createStaffAuth({ db: alternateDb });
  app.link(alternate, 'worker', 'user_Admin');
  app.link(alternate, 'tester', 'user_AltAdmin');
  app.staff.createClerkGrant(grant('onlydefault'), 'staff:1');
  alternate.createClerkGrant(grant('onlyalternate'), 'staff:1');
  app.identity('user_Admin');
  const forged = {
    anonymous: true, headers: { 'x-forwarded-host': 'synthetic-alt.localhost', 'x-agency-id': 'synthetic-alt' },
  };
  const primary = await app.call('/api/admin/staff/history?agencyId=synthetic-alt', forged);
  assert.equal(primary.status, 200);
  assert.equal(primary.text.includes('onlydefault'), true);
  assert.equal(primary.text.includes('onlyalternate'), false);
  const headers = { host: 'synthetic-alt.localhost', 'x-forwarded-host': 'synthetic-demo.localhost', 'x-agency-id': 'synthetic-demo' };
  assert.equal((await app.call('/api/admin/staff/history', { anonymous: true, headers })).status, 403);
  app.identity('user_AltAdmin');
  const other = await app.call('/api/admin/staff/history?agencyId=synthetic-demo', { anonymous: true, headers });
  assert.equal(other.status, 200);
  assert.equal(other.text.includes('onlyalternate'), true);
  assert.equal(other.text.includes('onlydefault'), false);
  assert.equal((await app.call('/api/admin/staff/history', { anonymous: true })).status, 403);
  assert.equal((await app.call('/api/admin/staff/history', { anonymous: true, headers: { host: 'untrusted.invalid' } })).status, 403);
  assert.equal(verifyAuditLog(app.db).ok, true);
  assert.equal(verifyAuditLog(alternateDb).ok, true);
});
