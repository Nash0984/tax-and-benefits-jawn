import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createStaffAuth, hashPassword } from '../src/auth/staffAuth.js';
import { openDatabase } from '../src/database/openDatabase.js';
import { verifyAuditLog } from '../src/audit/auditLog.js';
import { startTestServer, TEST_PASSWORD } from './helpers/startTestServer.js';

const ownerInput = (code) => ({ code, username: 'agencyboss', displayName: 'Synthetic Owner', password: TEST_PASSWORD });
const post = (body) => ({ method: 'POST', body, anonymous: true });
function fixture(t, options = {}) {
  const db = openDatabase(':memory:');
  t.after(() => db.close());
  return { db, auth: createStaffAuth({ db, ...options }) };
}

test('the owner is an exclusive protected administrator, with a single-use hashed setup code', (t) => {
  const { db, auth } = fixture(t);
  const { code } = auth.issueOwnerSetup('test setup');
  assert.notEqual(db.prepare('SELECT code_hash FROM staff_owner_setup').get().code_hash, code);
  assert.equal(auth.countUsers(), 0);
  const { user } = auth.completeOwnerSetup(ownerInput(code));
  assert.equal(user.role, 'admin');
  assert.equal(user.isOwner, true);
  assert.equal(user.mustChangePassword, false);
  assert.equal(auth.signIn(user.username, TEST_PASSWORD).user.isOwner, true);
  assert.equal(auth.hasOwner(), true);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM staff_owner_setup').get().n, 0);
  assert.throws(() => auth.completeOwnerSetup(ownerInput(code)), { code: 'owner_already_set' });
  assert.throws(() => auth.issueOwnerSetup('test setup'), { code: 'owner_already_set' });
  auth.createUser({ username: 'otheradmin', displayName: 'Other Test Admin', role: 'admin', password: TEST_PASSWORD, isOwner: true }, 'test setup');
  assert.equal(auth.listUsers().find((u) => u.username === 'otheradmin').isOwner, false);
  assert.throws(() => auth.setDisabled(user.username, true, 'test setup'), { code: 'owner_protected' });
  assert.throws(() => db.prepare("UPDATE staff_users SET is_owner = 1 WHERE username = 'otheradmin'").run());
  assert.equal(JSON.stringify(db.prepare('SELECT * FROM audit_log').all()).includes(code), false);
  assert.equal(verifyAuditLog(db).ok, true);
});

test('codes cannot be guessed, reused after replacement, or used after expiry', (t) => {
  let time = new Date('2026-11-10T12:00:00Z');
  const { auth } = fixture(t, { clock: () => time });
  assert.throws(() => auth.completeOwnerSetup(ownerInput('invalid')), { code: 'invalid_owner_setup' });
  const old = auth.issueOwnerSetup('test setup');
  const current = auth.issueOwnerSetup('test setup');
  assert.throws(() => auth.completeOwnerSetup(ownerInput(old.code)), { code: 'invalid_owner_setup' });
  time = new Date(current.expiresAt);
  assert.throws(() => auth.completeOwnerSetup(ownerInput(current.code)), { code: 'invalid_owner_setup' });
  assert.equal(auth.countUsers(), 0);
});

test('invalid account details roll back without consuming the setup code', (t) => {
  const { auth } = fixture(t);
  const { code } = auth.issueOwnerSetup('test setup');
  for (const changed of [{ username: '../bad' }, { password: 'short' }, { displayName: '' }, { password: undefined }, { role: 'admin' }, { isOwner: true }]) {
    assert.throws(() => auth.completeOwnerSetup({ ...ownerInput(code), ...changed }));
  }
  assert.equal(auth.countUsers(), 0);
  assert.equal(auth.completeOwnerSetup(ownerInput(code)).user.isOwner, true);
});

test('private assignment preserves an existing admin account and rejects non-admin or disabled accounts', (t) => {
  const { db, auth } = fixture(t);
  auth.createUser({ username: 'existing', displayName: 'Existing Test Admin', role: 'admin', password: TEST_PASSWORD }, 'test setup');
  auth.createUser({ username: 'worker', displayName: 'Test Worker', role: 'caseworker', password: TEST_PASSWORD }, 'test setup');
  auth.createUser({ username: 'disabled', displayName: 'Disabled Test Admin', role: 'admin', password: TEST_PASSWORD }, 'test setup');
  auth.setDisabled('disabled', true, 'test setup');
  assert.throws(() => auth.assignOwner('worker', 'test setup'), { code: 'owner_needs_admin' });
  assert.throws(() => auth.assignOwner('disabled', 'test setup'), { code: 'owner_needs_admin' });
  const before = db.prepare("SELECT * FROM staff_users WHERE username = 'existing'").get();
  const signedIn = auth.signIn('existing', TEST_PASSWORD);
  assert.equal(auth.assignOwner('existing', 'test setup').user.isOwner, true);
  const after = db.prepare("SELECT * FROM staff_users WHERE username = 'existing'").get();
  assert.equal(after.password_hash, before.password_hash);
  assert.equal(after.id, before.id);
  assert.equal(auth.userForToken(signedIn.token).isOwner, true);
  assert.throws(() => auth.assignOwner('disabled', 'test setup'), { code: 'owner_already_set' });
});

test('one agency cannot claim ownership with another agency setup code', (t) => {
  const a = fixture(t);
  const b = fixture(t);
  const code = a.auth.issueOwnerSetup('test setup').code;
  assert.throws(() => b.auth.completeOwnerSetup(ownerInput(code)), { code: 'invalid_owner_setup' });
  assert.equal(b.auth.countUsers(), 0);
  a.auth.completeOwnerSetup(ownerInput(code));
  assert.equal(b.auth.hasOwner(), false);
});

test('public setup requires private proof and creates one signed-in owner without changing existing staff', async (t) => {
  const app = await startTestServer();
  t.after(() => app.close());
  const auth = createStaffAuth({ db: app.db });
  const staffBefore = app.db.prepare('SELECT id, password_hash FROM staff_users').all();
  assert.equal((await app.call('/api/session', { anonymous: true })).json.ownerSetupRequired, true);
  assert.equal((await app.call('/api/auth/setup-owner', post(ownerInput('wrong')))).status, 401);
  const { code } = auth.issueOwnerSetup('test setup');
  const responses = await Promise.all([
    app.call('/api/auth/setup-owner', post(ownerInput(code))),
    app.call('/api/auth/setup-owner', post(ownerInput(code))),
  ]);
  assert.deepEqual(responses.map((r) => r.status).sort(), [201, 409]);
  const result = responses.find((r) => r.status === 201);
  assert.equal(result.json.user.isOwner, true);
  const cookie = result.headers.get('set-cookie');
  assert.match(cookie, /HttpOnly/);
  assert.match(cookie, /Secure/);
  assert.match(cookie, /SameSite=Strict/);
  const access = await app.call('/api/admin/staff', { as: cookie.split(';')[0] });
  assert.equal(access.status, 200);
  assert.equal((await app.call('/api/session', { anonymous: true })).json.ownerSetupRequired, false);
  assert.deepEqual(app.db.prepare('SELECT id, password_hash FROM staff_users WHERE is_owner = 0').all(), staffBefore);
  assert.equal(JSON.stringify(result.json).includes(TEST_PASSWORD), false);
  assert.equal((await app.call('/api/auth/issue-owner-setup', post({}))).status, 404);
});

test('setup attempts are rate limited', async (t) => {
  const app = await startTestServer({ signedIn: false, rateLimits: { signInsPerMinute: 2 } });
  t.after(() => app.close());
  const attempt = () => app.call('/api/auth/setup-owner', post(ownerInput('wrong')));
  assert.equal((await attempt()).status, 401);
  assert.equal((await attempt()).status, 401);
  assert.equal((await attempt()).status, 429);
});

test('legacy staff are preserved without silently assigning ownership, and initialization can repeat', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'owner-migration-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, 'legacy.db');
  const old = new DatabaseSync(path);
  old.exec(`CREATE TABLE staff_users (
    id INTEGER PRIMARY KEY AUTOINCREMENT, username TEXT NOT NULL UNIQUE, display_name TEXT NOT NULL,
    role TEXT NOT NULL CHECK(role IN ('caseworker', 'admin')), password_hash TEXT NOT NULL,
    must_change_password INTEGER NOT NULL DEFAULT 0, failed_attempts INTEGER NOT NULL DEFAULT 0,
    locked_until TEXT, disabled_at TEXT, created_at TEXT NOT NULL)`);
  const hash = hashPassword(TEST_PASSWORD);
  old.prepare("INSERT INTO staff_users(username, display_name, role, password_hash, created_at) VALUES ('existing', 'Synthetic Admin', 'admin', ?, ?)").run(hash, new Date().toISOString());
  old.close();
  for (let n = 0; n < 2; n++) {
    const db = openDatabase(path);
    try {
      const auth = createStaffAuth({ db });
      assert.equal(auth.countUsers(), 1);
      assert.equal(auth.hasOwner(), false);
      assert.equal(db.prepare("SELECT password_hash FROM staff_users WHERE username = 'existing'").get().password_hash, hash);
    } finally { db.close(); }
  }
});
