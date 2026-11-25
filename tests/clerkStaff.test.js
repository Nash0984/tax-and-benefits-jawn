import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createStaffAuth } from '../src/auth/staffAuth.js';
import { openDatabase } from '../src/database/openDatabase.js';
import { verifyAuditLog } from '../src/audit/auditLog.js';
import { createServer } from '../src/server/createServer.js';
import { startTestServer, TEST_PASSWORD } from './helpers/startTestServer.js';

function fixture(t, clock) {
  const db = openDatabase(':memory:');
  t.after(() => db.close());
  return { db, auth: createStaffAuth({ db, clock }) };
}
const account = { username: 'existing', displayName: 'Synthetic Staff', role: 'admin', password: TEST_PASSWORD };
const post = (body) => ({ method: 'POST', body, anonymous: true });

test('application startup refuses to guess a staff authentication mode', () => {
  assert.throws(() => createServer({}), /Set staffAuthMode explicitly/);
});

test('Clerk signup alone grants no agency access; first owner requires private proof', (t) => {
  const { db, auth } = fixture(t);
  assert.equal(auth.userForClerkId('user_NewSignup'), null);
  assert.throws(() => auth.completeClerkOwnerSetup({ code: 'wrong', username: 'ownername', displayName: 'Synthetic Owner' }, 'user_NewSignup'), { code: 'invalid_owner_setup' });
  assert.equal(auth.countUsers(), 0);
  const { code } = auth.issueOwnerSetup('test operator');
  assert.throws(() => auth.completeClerkOwnerSetup({ code, username: 'ownername', displayName: 'Synthetic Owner' }, null), { code: 'sign_in_required' });
  const { user } = auth.completeClerkOwnerSetup({ code, username: 'ownername', displayName: 'Synthetic Owner' }, 'user_NewSignup');
  assert.equal(user.isOwner, true);
  assert.equal(user.role, 'admin');
  assert.equal(user.mustChangePassword, false);
  assert.equal(auth.userForClerkId('user_NewSignup').id, user.id);
  assert.throws(() => auth.completeClerkOwnerSetup({ code, username: 'otherowner', displayName: 'Other' }, 'user_Other'), { code: 'owner_already_set' });
  assert.equal(JSON.stringify(db.prepare('SELECT * FROM audit_log').all()).includes(code), false);
});

test('linking an existing owner preserves its identity, password hash, role, and audit history', (t) => {
  const { db, auth } = fixture(t);
  const before = auth.createUser(account, 'test operator').user;
  auth.assignOwner(account.username, 'test operator');
  const hash = db.prepare('SELECT password_hash FROM staff_users WHERE id = ?').get(before.id).password_hash;
  const oldSession = auth.signIn(account.username, TEST_PASSWORD);
  const { code } = auth.issueClerkLink(account.username, 'test operator');
  assert.notEqual(db.prepare('SELECT code_hash FROM staff_clerk_links').get().code_hash, code);
  const { user } = auth.linkClerkAccount({ code }, 'user_ExistingOwner');
  assert.equal(user.id, before.id);
  assert.equal(user.isOwner, true);
  assert.equal(user.role, 'admin');
  assert.equal(db.prepare('SELECT password_hash FROM staff_users WHERE id = ?').get(before.id).password_hash, hash);
  assert.equal(auth.userForToken(oldSession.token), null);
  assert.throws(() => auth.linkClerkAccount({ code }, 'user_Thief'), { code: 'invalid_staff_link' });
  assert.throws(() => auth.issueClerkLink(account.username, 'test operator'), { code: 'staff_already_linked' });
  assert.equal(JSON.stringify(db.prepare('SELECT * FROM audit_log').all()).includes(code), false);
  assert.equal(verifyAuditLog(db).ok, true);
});

test('link codes expire, can be replaced, cannot change roles, and cannot rebind an identity', (t) => {
  let time = new Date('2026-11-10T12:00:00Z');
  const { auth } = fixture(t, () => time);
  auth.createUser(account, 'test operator');
  auth.createUser({ ...account, username: 'worker', role: 'caseworker' }, 'test operator');
  const first = auth.issueClerkLink('existing', 'test operator');
  const second = auth.issueClerkLink('existing', 'test operator');
  assert.throws(() => auth.linkClerkAccount({ code: first.code }, 'user_One'), { code: 'invalid_staff_link' });
  time = new Date(second.expiresAt);
  assert.throws(() => auth.linkClerkAccount({ code: second.code }, 'user_One'), { code: 'invalid_staff_link' });
  const worker = auth.issueClerkLink('worker', 'test operator');
  assert.throws(() => auth.linkClerkAccount({ code: worker.code, role: 'admin' }, 'user_One'), { code: 'invalid_staff_link' });
  assert.equal(auth.linkClerkAccount({ code: worker.code }, 'user_One').user.role, 'caseworker');
  const admin = auth.issueClerkLink('existing', 'test operator');
  assert.throws(() => auth.linkClerkAccount({ code: admin.code }, 'user_One'), { code: 'staff_already_linked' });
  auth.setDisabled('worker', true, 'test operator');
  assert.equal(auth.userForClerkId('user_One'), null);
});

test('a Clerk identity needs a separate grant in each agency; codes do not cross stores', (t) => {
  const a = fixture(t);
  const b = fixture(t);
  a.auth.createUser(account, 'test operator');
  b.auth.createUser({ ...account, role: 'caseworker' }, 'test operator');
  const code = a.auth.issueClerkLink('existing', 'test operator').code;
  assert.throws(() => b.auth.linkClerkAccount({ code }, 'user_SharedIdentity'), { code: 'invalid_staff_link' });
  a.auth.linkClerkAccount({ code }, 'user_SharedIdentity');
  assert.equal(b.auth.userForClerkId('user_SharedIdentity'), null);
  const otherCode = b.auth.issueClerkLink('existing', 'test operator').code;
  assert.equal(b.auth.linkClerkAccount({ code: otherCode }, 'user_SharedIdentity').user.role, 'caseworker');
  assert.equal(a.auth.userForClerkId('user_SharedIdentity').role, 'admin');
});

test('Clerk-mode APIs reject legacy staff cookies and forged identity headers', async (t) => {
  const app = await startTestServer({ signedIn: false, staffAuthMode: 'clerk' });
  t.after(() => app.close());
  const legacy = app.staff.signIn('tester', TEST_PASSWORD);
  assert.equal((await app.call('/api/cases', { as: `ivs_session=${legacy.token}` })).status, 401);
  assert.equal((await app.call('/api/cases', { anonymous: true, headers: { 'x-clerk-user-id': 'user_Attacker', 'staffClerkId': 'user_Attacker' } })).status, 401);
  assert.equal((await app.call('/api/auth/signin', post({ username: 'tester', password: TEST_PASSWORD }))).status, 410);
  assert.equal((await app.call('/api/auth/setup-owner', post({}))).status, 410);
  assert.equal((await app.call('/api/staff/link', post({ code: 'wrong' }))).status, 401);
});

test('verified Clerk requests stay forbidden until linked; authorization remains server-side', async (t) => {
  const app = await startTestServer({ signedIn: false, staffAuthMode: 'clerk' });
  t.after(() => app.close());
  // The production gateway supplies this property only after Clerk verification.
  // This is a test-only in-process listener, never an HTTP header or app bypass.
  app.server.prependListener('request', (request) => { request.staffClerkId = 'user_VerifiedTest'; });
  assert.equal((await app.call('/api/cases', { anonymous: true })).status, 403);
  assert.equal((await app.call('/api/session', { anonymous: true })).json.user, null);
  const link = app.staff.issueClerkLink('tester', 'test operator', 'verifiedtest@example.invalid');
  assert.equal((await app.call('/api/staff/link', post({ code: link.code }))).status, 200);
  assert.equal((await app.call('/api/cases', { anonymous: true })).status, 200);
  assert.equal((await app.call('/api/applications/4826', { anonymous: true })).status, 401);
  const result = await app.call('/api/admin/staff', post({
    username: 'newworker', displayName: 'Synthetic Worker', role: 'caseworker',
    inviteEmail: 'newworker@example.invalid', identityVerified: true,
  }));
  assert.equal(result.status, 201);
  assert.equal(result.json.invitation.sent, true);
  assert.equal(result.json.link, undefined);
  assert.equal(result.text.includes(app.sentStaffInvites.at(-1).code), false);
  assert.equal(result.json.temporaryPassword, undefined);
  assert.equal(result.json.user.isOwner, false);
});
