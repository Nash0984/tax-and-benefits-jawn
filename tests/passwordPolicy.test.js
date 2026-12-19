import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { verifyAuditLog } from '../src/audit/auditLog.js';
import { DEFAULT_MINIMUM_PASSWORD_LENGTH, PASSWORD_LENGTH_CEILING, PASSWORD_LENGTH_FLOOR } from '../src/auth/passwordPolicy.js';
import { startTestServer, TEST_PASSWORD } from './helpers/startTestServer.js';

const PATH = '/api/admin/settings/password-minimum-length';
const put = (app, cookie, body) => app.call(PATH, { method: 'PUT', body, as: cookie });
const policyEvents = (app) => app.db.prepare("SELECT actor, details_json FROM audit_log WHERE event = 'settings.password_minimum_length_changed' ORDER BY seq")
  .all().map((row) => ({ actor: row.actor, ...JSON.parse(row.details_json) }));

describe('minimum password length', () => {
  let app;
  let owner;
  let admin;
  let caseworker;
  before(async () => {
    app = await startTestServer({ signedIn: false });
    app.staff.assignOwner('tester', 'test setup');
    app.staff.createUser({ username: 'second-admin', displayName: 'Second Admin', role: 'admin', password: TEST_PASSWORD }, 'test setup');
    owner = (await app.signIn('tester')).cookie;
    admin = (await app.signIn('second-admin')).cookie;
    caseworker = (await app.signIn('worker')).cookie;
  });
  after(() => app.close());

  test('the default is 8 and the public policy route says so', async () => {
    assert.equal(DEFAULT_MINIMUM_PASSWORD_LENGTH, 8);
    const result = await app.call('/api/auth/password-policy', { anonymous: true });
    assert.equal(result.status, 200);
    assert.deepEqual(result.json, { minimumLength: 8, maximumLength: 200 });
  });

  test('with the default, 8 characters pass and 7 fail on create and on password change', async () => {
    const tooShort = await app.call('/api/admin/staff', { method: 'POST', as: owner,
      body: { username: 'short-pass', displayName: 'Short Pass', role: 'caseworker', password: 'abcdefg' } });
    assert.equal(tooShort.status, 400);
    assert.equal(tooShort.json.error, 'weak_password');
    assert.match(tooShort.json.message, /at least 8 characters/);
    const eight = await app.call('/api/admin/staff', { method: 'POST', as: owner,
      body: { username: 'eight-pass', displayName: 'Eight Pass', role: 'caseworker', password: 'abcdefgh' } });
    assert.equal(eight.status, 201);
    const change = await app.call('/api/auth/password', { method: 'POST', as: caseworker,
      body: { currentPassword: TEST_PASSWORD, newPassword: 'abcdefg' } });
    assert.equal(change.status, 400);
    assert.equal(change.json.error, 'weak_password');
  });

  test('the other password rules still apply at the lower minimum', () => {
    app.staff.createUser({ username: 'rule-check', displayName: 'Rule Check', role: 'caseworker' }, 'test setup');
    assert.doesNotThrow(() => app.staff.resetPassword('rule-check', 'test', 'zebra-kite-9'), 'a valid 12 character password is accepted');
    assert.doesNotThrow(() => app.staff.resetPassword('rule-check', 'test', 'zebra-k9'), 'a valid 8 character password is accepted');
    assert.throws(() => app.staff.resetPassword('rule-check', 'test', 'my-rule-check-pass'), { code: 'weak_password' }, 'a password with the username is refused');
    assert.throws(() => app.staff.resetPassword('rule-check', 'test', 'x'.repeat(201)), { code: 'weak_password' });
  });

  test('the owner can set the floor of 6 and the ceiling of 64, and nothing outside them', async () => {
    assert.equal(PASSWORD_LENGTH_FLOOR, 6);
    assert.equal(PASSWORD_LENGTH_CEILING, 64);
    for (const value of [6, 64, 10]) {
      const saved = await put(app, owner, { minimumLength: value });
      assert.equal(saved.status, 200, `value ${value}`);
      assert.equal(saved.json.minimumLength, value);
      assert.equal((await app.call('/api/auth/password-policy', { anonymous: true })).json.minimumLength, value);
    }
    for (const bad of [5, 0, -1, 65, 8.5, '8', null, true, [8]]) {
      const refused = await put(app, owner, { minimumLength: bad });
      assert.equal(refused.status, 400, `value ${JSON.stringify(bad)}`);
      assert.equal(refused.json.error, 'invalid_value');
    }
    assert.equal((await put(app, owner, { minimumLength: 8, extra: 1 })).status, 400);
    assert.equal((await app.call('/api/auth/password-policy', { anonymous: true })).json.minimumLength, 10);
  });

  test('a damaged stored value falls back to the default, never below the floor', async () => {
    app.db.prepare("UPDATE agency_settings SET value = '2' WHERE key = 'password_minimum_length'").run();
    assert.equal((await app.call('/api/auth/password-policy', { anonymous: true })).json.minimumLength, 8);
    app.db.prepare("UPDATE agency_settings SET value = 'abc' WHERE key = 'password_minimum_length'").run();
    assert.equal((await app.call('/api/auth/password-policy', { anonymous: true })).json.minimumLength, 8);
    await put(app, owner, { minimumLength: 10 });
  });

  test('the new minimum applies to the next new or changed password, and a lower one applies too', async () => {
    const refused = await app.call('/api/auth/password', { method: 'POST', as: caseworker,
      body: { currentPassword: TEST_PASSWORD, newPassword: 'ninechars' } });
    assert.equal(refused.status, 400);
    assert.match(refused.json.message, /at least 10 characters/);
    await put(app, owner, { minimumLength: 6 });
    const accepted = await app.call('/api/auth/password', { method: 'POST', as: caseworker,
      body: { currentPassword: TEST_PASSWORD, newPassword: 'sixsix' } });
    assert.equal(accepted.status, 200);
  });

  test('raising the minimum never locks out existing users', async () => {
    await put(app, owner, { minimumLength: 64 });
    const signedIn = await app.signIn('worker', 'sixsix');
    assert.equal(signedIn.status, 200, 'a 6 character password still signs in under a 64 character minimum');
    assert.equal((await app.signIn('tester')).status, 200);
    await put(app, owner, { minimumLength: 8 });
  });

  test('only the owner can read or change it', async () => {
    for (const cookie of [admin, caseworker]) {
      assert.equal((await put(app, cookie, { minimumLength: 12 })).status, 403);
      assert.equal((await app.call(PATH, { as: cookie })).status, 403);
      assert.equal((await put(app, cookie, { minimumLength: 12 })).json.error, 'owner_required');
    }
    assert.equal((await put(app, null, { minimumLength: 12 })).status, 401);
    assert.equal((await app.call('/api/auth/password-policy', { anonymous: true })).json.minimumLength, 8);
    const settings = await app.call(PATH, { as: owner });
    assert.equal(settings.status, 200);
    assert.deepEqual([settings.json.floor, settings.json.ceiling, settings.json.defaultLength], [6, 64, 8]);
  });

  test('each change is audited with the old value, the new value and who made it, and the log still verifies', async () => {
    const before = policyEvents(app).length;
    await put(app, owner, { minimumLength: 9 });
    await put(app, owner, { minimumLength: 9 });
    await put(app, owner, { minimumLength: 12 });
    const added = policyEvents(app).slice(before);
    assert.equal(added.length, 2, 'saving the same value again adds no entry');
    assert.deepEqual(added.map(({ oldValue, newValue }) => [oldValue, newValue]), [[8, 9], [9, 12]]);
    assert.ok(added.every((entry) => entry.actor === 'Test Caseworker' && /^staff:\d+$/.test(entry.changedBy)));
    assert.equal(verifyAuditLog(app.db).ok, true);
    await put(app, owner, { minimumLength: 8 });
  });

  test('a refused change adds nothing to the audit log', async () => {
    const before = policyEvents(app).length;
    await put(app, owner, { minimumLength: 5 });
    await put(app, admin, { minimumLength: 12 });
    assert.equal(policyEvents(app).length, before);
  });
});

test('under Clerk the setting is refused because local passwords are not accepted', async (t) => {
  const app = await startTestServer({ signedIn: false, staffAuthMode: 'clerk' });
  t.after(() => app.close());
  app.staff.assignOwner('tester', 'test setup');
  app.server.prependListener('request', (request) => { request.staffClerkId = 'user_VerifiedTest'; });
  const link = app.staff.issueClerkLink('tester', 'test operator', 'verifiedtest@example.invalid');
  assert.equal((await app.call('/api/staff/link', { method: 'POST', body: { code: link.code }, anonymous: true })).status, 200);
  const refused = await app.call(PATH, { method: 'PUT', body: { minimumLength: 12 }, anonymous: true });
  assert.equal(refused.status, 409);
  assert.equal(refused.json.error, 'not_applicable');
  assert.equal((await app.call(PATH, { anonymous: true })).status, 409);
  assert.equal(app.db.prepare("SELECT COUNT(*) AS n FROM audit_log WHERE event = 'settings.password_minimum_length_changed'").get().n, 0);
});
