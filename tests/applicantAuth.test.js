import assert from 'node:assert/strict';
import { test } from 'node:test';
import { startTestServer } from './helpers/startTestServer.js';
import { verifyAuditLog } from '../src/audit/auditLog.js';
import {
  APPLICANT_CODE_LIFETIME_MS, APPLICANT_IDLE_TIMEOUT_MS, APPLICANT_ABSOLUTE_TIMEOUT_MS,
  APPLICANT_LOCK_MS, APPLICANT_MAX_FAILURES,
} from '../src/auth/applicantAuth.js';

const body = (value) => ({ method: 'POST', body: value });

test('all applicant routes reject application numbers alone, staff cookies, and consent cookies', async (t) => {
  const app = await startTestServer();
  t.after(() => app.close());
  const consent = await app.personSession('person-1');
  const routes = [
    ['GET', ''], ['GET', '/documents'], ['POST', '/income-consent'], ['POST', '/income-consent/revoke'], ['POST', '/income-lookup'],
    ['POST', '/documents'], ['POST', '/income'],
  ];
  for (const [method, suffix] of routes) {
    for (const as of [null, (await app.signIn('tester')).cookie, consent.cookie]) {
      const result = await app.call(`/api/applications/4826${suffix}`, { method, body: method === 'POST' ? {} : undefined, as });
      assert.equal(result.status, 401, `${method} ${suffix}`);
      assert.equal(result.json.error, 'applicant_sign_in_required');
    }
  }
  assert.equal((await app.call('/api/cases/6/applicant-access', { ...body({}), anonymous: true })).status, 401);
});

test('codes are single-use, hashed, case-scoped, and absent from audit data', async (t) => {
  const app = await startTestServer();
  t.after(() => app.close());
  const access = await app.applicantSession('4826');
  assert.equal(access.status, 200, access.text);
  assert.match(access.headers.get('set-cookie'), /HttpOnly; SameSite=Strict; Secure/);
  assert.match(access.code, /^[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
  assert.equal((await app.call('/api/applications/4826', { as: access.cookie })).status, 200);
  for (const [method, suffix] of [['GET', ''], ['GET', '/documents'], ['POST', '/income-consent'], ['POST', '/income-consent/revoke'], ['POST', '/documents'], ['POST', '/income-lookup'], ['POST', '/income']]) {
    const result = await app.call(`/api/applications/4821${suffix}`, { as: access.cookie, method, body: method === 'POST' ? {} : undefined });
    assert.equal(result.status, 403);
  }
  const replay = await app.call('/api/applicant/signin', body({ applicationNumber: '4826', code: access.code }));
  assert.equal(replay.status, 401);
  const stored = JSON.stringify(app.db.prepare('SELECT * FROM applicant_codes').all());
  assert.ok(!stored.includes(access.code));
  assert.ok(!stored.includes(access.code.replaceAll('-', '')));
  const audits = JSON.stringify(app.db.prepare("SELECT * FROM audit_log WHERE event LIKE 'applicant.%'").all());
  assert.ok(!audits.includes(access.code));
  assert.ok(!audits.includes(access.cookie.split('=')[1]));
  assert.equal(verifyAuditLog(app.db).ok, true);
});

test('replacing or revoking a code ends sessions and old codes immediately', async (t) => {
  const app = await startTestServer();
  t.after(() => app.close());
  const id = app.caseIdFor('4826');
  const old = await app.applicantSession('4826');
  const fresh = await app.call(`/api/cases/${id}/applicant-access`, body({}));
  assert.equal((await app.call('/api/applications/4826', { as: old.cookie })).status, 401);
  assert.equal((await app.call('/api/applicant/signin', body({ applicationNumber: '4826', code: old.code }))).status, 401);
  const signed = await app.call('/api/applicant/signin', body({ applicationNumber: '4826', code: fresh.json.code.toLowerCase().replaceAll('-', ' ') }));
  assert.equal(signed.status, 200);
  const cookie = signed.headers.get('set-cookie').split(';')[0];
  assert.equal((await app.call(`/api/cases/${id}/applicant-access/revoke`, body({}))).status, 200);
  assert.equal((await app.call('/api/applications/4826', { as: cookie })).status, 401);
  const pending = await app.call(`/api/cases/${id}/applicant-access`, body({}));
  const replacement = await app.call(`/api/cases/${id}/applicant-access`, body({}));
  assert.equal((await app.call('/api/applicant/signin', body({ applicationNumber: '4826', code: pending.json.code }))).status, 401);
  await app.call(`/api/cases/${id}/applicant-access/revoke`, body({}));
  assert.equal((await app.call('/api/applicant/signin', body({ applicationNumber: '4826', code: replacement.json.code }))).status, 401);
});

test('code expiry, failure lockout, and generic errors do not reveal application existence', async (t) => {
  let time = new Date('2026-11-10T12:00:00Z').getTime();
  const app = await startTestServer({ clock: () => new Date(time) });
  t.after(() => app.close());
  const id = app.caseIdFor('4826');
  const issue = async () => app.call(`/api/cases/${id}/applicant-access`, { ...body({}), as: (await app.signIn('tester')).cookie });
  const issued = await issue();
  const signIn = (number, code) => app.call('/api/applicant/signin', body({ applicationNumber: number, code }));
  const unknown = await signIn('9999', 'WRONG-CODE-WRNG');
  const wrong = await signIn('4826', 'WRONG-CODE-WRNG');
  assert.deepEqual(unknown.json, wrong.json);
  for (let i = 1; i < APPLICANT_MAX_FAILURES; i += 1) await signIn('4826', 'WRONG-CODE-WRNG');
  assert.equal((await signIn('4826', issued.json.code)).status, 401);
  time += APPLICANT_LOCK_MS + 1;
  assert.equal((await signIn('4826', issued.json.code)).status, 200);
  const expiring = await issue();
  time += APPLICANT_CODE_LIFETIME_MS;
  assert.equal((await signIn('4826', expiring.json.code)).status, 401);
});

test('sessions end on sign-out, inactivity, and absolute timeout', async (t) => {
  let time = new Date('2026-11-10T12:00:00Z').getTime();
  const app = await startTestServer({ clock: () => new Date(time) });
  t.after(() => app.close());
  const first = await app.applicantSession('4826');
  await app.call('/api/applicant/signout', { ...body({}), as: first.cookie });
  assert.equal((await app.call('/api/applications/4826', { as: first.cookie })).status, 401);
  const second = await app.applicantSession('4826');
  time += APPLICANT_IDLE_TIMEOUT_MS;
  assert.equal((await app.call('/api/applications/4826', { as: second.cookie })).status, 401);
  const third = await app.applicantSession('4826');
  for (let elapsed = 0; elapsed < APPLICANT_ABSOLUTE_TIMEOUT_MS; elapsed += 10 * 60 * 1000) {
    time += 10 * 60 * 1000;
    const response = await app.call('/api/applications/4826', { as: third.cookie });
    assert.equal(response.status, elapsed + 10 * 60 * 1000 >= APPLICANT_ABSOLUTE_TIMEOUT_MS ? 401 : 200);
  }
});

test('applicant sign-in is rate limited independently of application existence', async (t) => {
  const app = await startTestServer({ signedIn: false, rateLimits: { signInsPerMinute: 2 } });
  t.after(() => app.close());
  const attempt = () => app.call('/api/applicant/signin', { ...body({ applicationNumber: '9999', code: 'WRONG-CODE-WRNG' }), anonymous: true });
  assert.equal((await attempt()).status, 401);
  assert.equal((await attempt()).status, 401);
  assert.equal((await attempt()).status, 429);
});
