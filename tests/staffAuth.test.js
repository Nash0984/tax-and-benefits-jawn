import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { verifyAuditLog } from '../src/audit/auditLog.js';
import { ABSOLUTE_TIMEOUT_MS, IDLE_TIMEOUT_MS, LOCK_MS, checkPassword, generatePassword, hashPassword } from '../src/auth/staffAuth.js';
import { startTestServer, TEST_PASSWORD } from './helpers/startTestServer.js';

test('passwords are salted scrypt hashes that check correctly', () => {
  const first = hashPassword('a long enough secret');
  const second = hashPassword('a long enough secret');
  assert.notEqual(first, second, 'each hash has its own salt');
  assert.ok(first.startsWith('scrypt$'));
  assert.equal(checkPassword('a long enough secret', first), true);
  assert.equal(checkPassword('a long enough secreT', first), false);
  assert.equal(checkPassword('x', 'not a hash'), false);
  assert.match(generatePassword(), /^[A-Za-z2-9]{16}$/);
});

describe('who can reach what', () => {
  let app;
  before(async () => { app = await startTestServer({ signedIn: false }); });
  after(() => app.close());

  test('staff routes are closed to a visitor who has not signed in', async () => {
    for (const [method, path] of [['GET', '/api/cases'], ['GET', '/api/cases/1'], ['GET', '/api/audit/verify'], ['GET', '/api/documents/1'], ['GET', '/api/admin/partner-records'],
      ['GET', '/api/admin/people/person-1/ledger'], ['GET', '/api/abawd/people/person-1/months?from=2026-01&to=2026-01'], ['POST', '/api/admin/partners'], ['GET', '/api/admin/staff']]) {
      const result = await app.call(path, { method, body: method === 'POST' ? {} : undefined });
      assert.equal(result.status, 401, `${method} ${path}`);
      assert.equal(result.json.error, 'sign_in_required');
    }
  });

  test('applicant, partner, consent and rules routes stay open', async () => {
    assert.equal((await app.call('/api/session')).status, 200);
    assert.equal((await app.call('/api/partner/rules')).status, 200);
    assert.equal((await app.call('/api/partner/spec')).status, 200);
    assert.equal((await app.call('/api/rules/tools')).status, 200);
    assert.equal((await app.call('/api/applications/1')).status, 401, 'applicant records need a separate applicant session');
    assert.equal((await app.call('/api/partner/records', { method: 'POST', body: {} })).status, 400, 'a partner record is checked by signature, not by cookie');
  });

  test('the session route says who is signed in and never shows a password hash', async () => {
    const anonymous = await app.call('/api/session');
    assert.equal(anonymous.json.user, null);
    const { cookie, json } = await app.signIn('tester');
    assert.equal(json.user.displayName, 'Test Caseworker');
    const signed = await app.call('/api/session', { as: cookie });
    assert.equal(signed.json.user.username, 'tester');
    assert.ok(!JSON.stringify(signed.json).includes('scrypt'));
  });

  test('the cookie is HttpOnly and SameSite=Strict, and the database stores only its hash', async () => {
    const response = await fetch(`${app.baseUrl}/api/auth/signin`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: 'worker', password: TEST_PASSWORD }) });
    const set = response.headers.get('set-cookie');
    assert.match(set, /HttpOnly/);
    assert.match(set, /SameSite=Strict/);
    const token = set.split(';')[0].split('=')[1];
    const rows = app.db.prepare('SELECT token_hash FROM staff_sessions').all();
    assert.ok(rows.every((row) => row.token_hash !== token && /^[0-9a-f]{64}$/.test(row.token_hash)));
  });

  test('a caseworker reviews records but cannot register partners or add staff', async () => {
    const { cookie } = await app.signIn('worker');
    assert.equal((await app.call('/api/admin/partner-records', { as: cookie })).status, 200);
    const partner = await app.call('/api/admin/partners', { method: 'POST', as: cookie, body: {} });
    assert.equal(partner.status, 403);
    assert.equal(partner.json.error, 'admin_only');
    assert.equal((await app.call('/api/admin/staff', { as: cookie })).status, 403);
  });

  test('the name on a decision is the signed-in person, not a setting', async () => {
    const { cookie } = await app.signIn('worker');
    const caseId = app.caseIdFor(app.db.prepare('SELECT application_number FROM cases LIMIT 1').get().application_number);
    const before = await app.call(`/api/cases/${caseId}`, { as: cookie });
    assert.equal(before.status, 200);
    const escalated = await app.call(`/api/cases/${caseId}/escalate`, { method: 'POST', as: cookie, body: { reason: 'Needs a supervisor.' } });
    assert.equal(escalated.status, 200, escalated.text);
    const audit = app.db.prepare("SELECT actor FROM audit_log WHERE event LIKE 'case.escalat%' ORDER BY seq DESC LIMIT 1").get();
    assert.equal(audit.actor, 'Plain Caseworker');
  });

  test('sign-out ends the session at once', async () => {
    const { cookie } = await app.signIn('worker');
    assert.equal((await app.call('/api/cases', { as: cookie })).status, 200);
    assert.equal((await app.call('/api/auth/signout', { method: 'POST', as: cookie, body: {} })).status, 200);
    assert.equal((await app.call('/api/cases', { as: cookie })).status, 401);
  });

  test('a made-up cookie is refused', async () => {
    assert.equal((await app.call('/api/cases', { as: 'ivs_session=not-a-real-token-at-all-0123456789' })).status, 401);
  });

  test('the audit log still verifies after sign-ins and failures', async () => {
    await app.signIn('worker', 'wrong-password-here');
    assert.equal(verifyAuditLog(app.db).ok, true);
    const events = app.db.prepare("SELECT event FROM audit_log WHERE event LIKE 'staff.%'").all().map((r) => r.event);
    assert.ok(events.includes('staff.signed_in') && events.includes('staff.sign_in_failed') && events.includes('staff.signed_out'));
    const failures = app.db.prepare("SELECT details_json FROM audit_log WHERE event = 'staff.sign_in_failed'").all();
    assert.ok(failures.every((row) => !row.details_json.includes('wrong-password-here')), 'a password never reaches the log');
  });
});

describe('sign-in limits and timeouts', () => {
  let app;
  let now = new Date('2026-11-06T15:00:00Z').getTime();
  before(async () => { app = await startTestServer({ signedIn: false, clock: () => new Date(now) }); });
  after(() => app.close());

  test('a wrong password and an unknown user get the same answer', async () => {
    const wrong = await app.signIn('tester', 'not-the-password');
    const unknown = await app.signIn('nobody-here', 'not-the-password');
    assert.equal(wrong.status, 401);
    assert.equal(unknown.status, 401);
    assert.equal(wrong.json.message, unknown.json.message);
  });

  test('five failures lock the account for 15 minutes, even for the right password', async () => {
    for (let i = 0; i < 5; i += 1) await app.signIn('worker', 'bad-password-guess');
    assert.equal((await app.signIn('worker')).status, 401, 'locked');
    now += LOCK_MS + 1000;
    assert.equal((await app.signIn('worker')).status, 200, 'unlocked after 15 minutes');
  });

  test('a session ends after 30 idle minutes, and activity keeps it alive', async () => {
    const { cookie } = await app.signIn('tester');
    now += IDLE_TIMEOUT_MS - 60 * 1000;
    assert.equal((await app.call('/api/cases', { as: cookie })).status, 200);
    now += IDLE_TIMEOUT_MS - 60 * 1000;
    assert.equal((await app.call('/api/cases', { as: cookie })).status, 200, 'the last call reset the idle clock');
    now += IDLE_TIMEOUT_MS + 1000;
    assert.equal((await app.call('/api/cases', { as: cookie })).status, 401);
  });

  test('a session ends after 8 hours even when it is used all the time', async () => {
    const { cookie } = await app.signIn('tester');
    const start = now;
    while (now + 25 * 60 * 1000 - start < ABSOLUTE_TIMEOUT_MS) {
      now += 25 * 60 * 1000;
      assert.equal((await app.call('/api/cases', { as: cookie })).status, 200);
    }
    now = start + ABSOLUTE_TIMEOUT_MS + 1000; // under 30 idle minutes since the last call, past 8 hours in all
    assert.equal((await app.call('/api/cases', { as: cookie })).status, 401);
  });
});

describe('accounts, temporary passwords and disabling', () => {
  let app;
  before(async () => { app = await startTestServer(); });
  after(() => app.close());

  test('an admin adds a person with a temporary password that must be changed before anything else', async () => {
    const created = await app.call('/api/admin/staff', { method: 'POST', body: { username: 'new.person', displayName: 'New Person', role: 'caseworker' } });
    assert.equal(created.status, 201);
    const temporary = created.json.temporaryPassword;
    assert.match(temporary, /^[A-Za-z2-9]{16}$/);
    assert.ok(!JSON.stringify((await app.call('/api/admin/staff')).json).includes(temporary), 'the list never shows a password');
    const { cookie, json } = await app.signIn('new.person', temporary);
    assert.equal(json.user.mustChangePassword, true);
    const blocked = await app.call('/api/cases', { as: cookie });
    assert.equal(blocked.status, 403);
    assert.equal(blocked.json.error, 'password_change_required');
    assert.equal((await app.call('/api/auth/password', { method: 'POST', as: cookie, body: { currentPassword: 'wrong', newPassword: 'a brand new password' } })).status, 403);
    assert.equal((await app.call('/api/auth/password', { method: 'POST', as: cookie, body: { currentPassword: temporary, newPassword: 'short' } })).json.error, 'weak_password');
    assert.equal((await app.call('/api/auth/password', { method: 'POST', as: cookie, body: { currentPassword: temporary, newPassword: 'new.person is my name' } })).json.error, 'weak_password');
    assert.equal((await app.call('/api/auth/password', { method: 'POST', as: cookie, body: { currentPassword: temporary, newPassword: 'a brand new password' } })).status, 200);
    assert.equal((await app.call('/api/cases', { as: cookie })).json.error, 'staff_program_access_required');
    assert.equal((await app.call('/api/admin/staff/new.person/program-access', {
      method: 'PATCH', body: { programCode: 'SNAP', granted: true },
    })).status, 200);
    assert.equal((await app.call('/api/cases', { as: cookie })).status, 200);
    assert.equal((await app.signIn('new.person', temporary)).status, 401, 'the temporary password stopped working');
  });

  test('bad accounts are refused with a reason', async () => {
    const make = (body) => app.call('/api/admin/staff', { method: 'POST', body });
    assert.equal((await make({ username: 'Bad Name', displayName: 'X', role: 'caseworker' })).json.error, 'invalid_value');
    assert.equal((await make({ username: 'okname', displayName: 'X', role: 'king' })).json.error, 'invalid_value');
    assert.equal((await make({ username: 'tester', displayName: 'X', role: 'admin' })).json.error, 'user_exists');
    assert.equal((await make({ username: 'okname2', displayName: 'X', role: 'admin', password: 'tooshort' })).json.error, 'weak_password');
  });

  test('disabling an account ends its sessions, and the last admin cannot be disabled', async () => {
    const { cookie } = await app.signIn('worker');
    assert.equal((await app.call('/api/cases', { as: cookie })).status, 200);
    app.staff.setDisabled('worker', true, 'test');
    assert.equal((await app.call('/api/cases', { as: cookie })).status, 401);
    assert.equal((await app.signIn('worker')).status, 401);
    app.staff.setDisabled('worker', false, 'test');
    assert.equal((await app.signIn('worker')).status, 200);
    assert.throws(() => app.staff.setDisabled('tester', true, 'test'), /only active admin/);
  });

  test('a privately supplied one-time password is returned nowhere and still requires replacement', () => {
    const password = 'Local-Temporary-Password-27!';
    const created = app.staff.createUser({
      username: 'prompted.worker',
      displayName: 'Prompted Worker',
      role: 'caseworker',
      password,
    }, 'test', { requirePasswordChange: true });
    assert.equal(created.temporaryPassword, undefined);
    assert.equal(created.user.mustChangePassword, true);
    assert.equal(app.staff.signIn('prompted.worker', password).user.mustChangePassword, true);
  });

  test('a reset gives a new temporary password and ends the sessions', () => {
    const result = app.staff.resetPassword('worker', 'test');
    assert.match(result.temporaryPassword, /^[A-Za-z2-9]{16}$/);
    assert.equal(app.db.prepare('SELECT COUNT(*) AS n FROM staff_sessions WHERE user_id = (SELECT id FROM staff_users WHERE username = ?)').get('worker').n, 0);
  });

  test('a supplied reset password is not returned and remains temporary', () => {
    const password = 'Local-Temporary-Password-27!';
    const result = app.staff.resetPassword('worker', 'test', password);
    assert.equal(result.temporaryPassword, undefined);
    assert.equal(app.staff.signIn('worker', password).user.mustChangePassword, true);
  });
});
