import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createStaffAuth } from '../src/auth/staffAuth.js';
import { verifyAuditLog } from '../src/audit/auditLog.js';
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
