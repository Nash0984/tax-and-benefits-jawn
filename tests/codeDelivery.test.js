import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { openDatabase } from '../src/database/openDatabase.js';
import { seedSampleCases } from './helpers/seedSampleCases.js';
import { createApplicantAuth } from '../src/auth/applicantAuth.js';
import { createCodeDelivery } from '../src/messaging/codeDelivery.js';
import { verifyAuditLog } from '../src/audit/auditLog.js';
import { startTestServer } from './helpers/startTestServer.js';

const admin = { id: 1, role: 'admin' };
const worker = { id: 2, role: 'caseworker' };
const sample = JSON.parse(readFileSync(new URL('./fixtures/sample-cases.json', import.meta.url), 'utf8'));
const post = (body) => ({ method: 'POST', body });
const confirmation = { identityVerified: true, destinationVerified: true, consentGranted: true, consentVersion: 'synthetic-v1' };

function fixture(t, provider) {
  const db = openDatabase(':memory:');
  t.after(() => db.close());
  let time = Date.parse('2026-11-10T12:00:00Z');
  const clock = () => new Date(time);
  seedSampleCases(db, sample, { clock });
  const auth = createApplicantAuth({ db, clock });
  const args = { db, applicantAuth: auth, agencyId: 'synthetic-demo', displayName: 'Synthetic White Label', clock, ...(provider ? { provider } : {}) };
  const service = createCodeDelivery(args);
  const caseId = db.prepare("SELECT id FROM cases WHERE application_number = '4826'").get().id;
  const add = (channel = 'email', destination = 'synthetic-applicant@example.invalid') => service.addDestination(caseId, { channel, destination, syntheticConfirmed: true }, admin);
  const verified = () => {
    const contact = add();
    service.verifyDestination(caseId, contact.id, confirmation, admin);
    return contact;
  };
  const input = (destinationId, scenario = 'delivered') => ({
    destinationId, scenario, idempotencyKey: randomUUID(), confirmed: true, policyRevision: service.view(caseId, admin).policy.revision,
  });
  return { db, auth, service, args, caseId, add, verified, input, advance: (ms) => { time += ms; } };
}

test('synthetic destinations reject real contacts, extra fields, invalid types, and missing confirmations', (t) => {
  const f = fixture(t);
  for (const [channel, destination] of [['email', 'person@example.com'], ['sms', '+12125551234'], ['email', '<script>@example.invalid'], ['phone', '+15005550001'], ['email', {}]]) {
    assert.throws(() => f.add(channel, destination), { status: 400 });
  }
  assert.throws(() => f.service.addDestination(f.caseId, { channel: 'email', destination: 'synthetic-one@example.invalid' }, admin), { status: 400 });
  assert.throws(() => f.service.addDestination(f.caseId, { channel: 'email', destination: 'synthetic-one@example.invalid', syntheticConfirmed: true, agencyId: 'other' }, admin), { status: 400 });
  assert.equal(f.db.prepare('SELECT COUNT(*) AS n FROM code_delivery_destinations').get().n, 0);
  const c = f.add();
  assert.equal(c.status, 'pending');
  assert.ok(!JSON.stringify(c).includes('synthetic-applicant'));
  assert.throws(() => f.service.verifyDestination(f.caseId, c.id, { ...confirmation, consentGranted: false }, admin), { status: 400 });
  assert.throws(() => f.service.verifyDestination(f.caseId, c.id, { ...confirmation, consentVersion: 'old' }, admin), { status: 400 });
});

test('verified and consented send is single-use, minimal, hashed, idempotent, and safely audited', async (t) => {
  const messages = [];
  const f = fixture(t, { async send(message) { messages.push(message); return { status: 'simulated_delivered', reason: 'simulation_complete' }; } });
  const c = f.add();
  const input = f.input(c.id);
  await assert.rejects(f.service.send(f.caseId, input, admin), { status: 403 });
  f.service.verifyDestination(f.caseId, c.id, confirmation, admin);
  const result = await f.service.send(f.caseId, input, admin);
  const replay = await f.service.send(f.caseId, input, admin);
  assert.deepEqual(result, replay);
  assert.equal(result.status, 'simulated_delivered');
  assert.equal(messages.length, 1);
  assert.equal(result.credentialStatus, 'active');
  assert.equal(Date.parse(result.expiresAt) - Date.parse(result.createdAt), 600_000);
  const message = messages[0];
  const code = /[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}/.exec(message.text)?.[0];
  assert.ok(code);
  for (const forbidden of ['4826', 'income', 'diagnos', 'benefit amount', 'household', 'document']) {
    assert.ok(!message.text.toLowerCase().includes(forbidden));
  }
  const stored = JSON.stringify(f.db.prepare('SELECT * FROM applicant_codes').all()) + JSON.stringify(f.db.prepare('SELECT * FROM code_deliveries').all());
  assert.ok(!stored.includes(code));
  assert.ok(!stored.includes(code.replaceAll('-', '')));
  assert.ok(!stored.includes(message.text));
  const auditRows = f.db.prepare("SELECT * FROM audit_log WHERE event LIKE 'delivery.%'").all();
  const audits = JSON.stringify(auditRows);
  assert.ok(!audits.includes(code));
  assert.ok(!audits.includes(message.text));
  assert.ok(!audits.includes(message.destination));
  const request = auditRows.find((row) => row.event === 'delivery.requested');
  const details = JSON.parse(request.details_json);
  assert.equal(details.agencyId, 'synthetic-demo');
  assert.equal(details.mode, 'synthetic');
  assert.equal(details.destinationId, c.id);
  assert.equal(details.policyRevision, 1);
  assert.equal(request.actor, 'staff:1');
  assert.equal(verifyAuditLog(f.db).ok, true);
  const signedIn = f.auth.signIn('4826', code);
  assert.ok(signedIn.token);
  assert.equal(f.service.view(f.caseId, admin).deliveries[0].credentialStatus, 'used');
  assert.throws(() => f.auth.signIn('4826', code), { status: 401 });
  await assert.rejects(f.service.send(f.caseId, { ...input, scenario: 'failure' }, admin), { status: 409 });
  await assert.rejects(f.service.send(f.caseId, { ...input, idempotencyKey: {} }, admin), { status: 400 });
});

test('failures, unknown outcomes, explicit replacements, cooldown, and revocation do not silently resend', async (t) => {
  const f = fixture(t);
  const c = f.verified();
  const failedInput = f.input(c.id, 'failure');
  const failed = await f.service.send(f.caseId, failedInput, admin);
  assert.equal(failed.status, 'failed');
  assert.equal(failed.credentialStatus, 'revoked');
  await assert.rejects(f.service.send(f.caseId, f.input(c.id), admin), { status: 429 });
  assert.equal((await f.service.send(f.caseId, failedInput, admin)).id, failed.id);
  f.advance(60_000);
  const timeoutInput = f.input(c.id, 'timeout');
  const unknown = await f.service.send(f.caseId, timeoutInput, admin);
  assert.equal(unknown.status, 'unknown');
  assert.equal((await f.service.send(f.caseId, timeoutInput, admin)).id, unknown.id);
  assert.equal(f.db.prepare('SELECT COUNT(*) AS n FROM code_deliveries').get().n, 2);
  f.advance(60_000);
  const fresh = await f.service.send(f.caseId, f.input(c.id), admin);
  assert.equal(fresh.credentialStatus, 'active');
  assert.equal(f.service.view(f.caseId, admin).deliveries.find((r) => r.id === unknown.id).credentialStatus, 'revoked');
  f.service.withdrawDestination(f.caseId, c.id, {}, worker);
  assert.equal(f.service.view(f.caseId, admin).destinations[0].status, 'withdrawn');
  assert.equal(f.service.view(f.caseId, admin).deliveries[0].credentialStatus, 'revoked');
  assert.equal(f.db.prepare('SELECT destination FROM code_delivery_destinations WHERE id = ?').get(c.id).destination, null);
  await assert.rejects(f.service.send(f.caseId, f.input(c.id), admin), { status: 403 });
});

test('limits apply to the case, destination, actor and agency across service restarts', async (t) => {
  const f = fixture(t);
  const c = f.verified();
  f.service.updatePolicy({ caseLimit: 1 }, admin);
  const originalInput = f.input(c.id);
  await f.service.send(f.caseId, originalInput, admin);
  f.advance(60_000);
  const restarted = createCodeDelivery(f.args);
  await assert.rejects(restarted.send(f.caseId, f.input(c.id), worker), { status: 429 });
  const otherCase = f.db.prepare('SELECT id FROM cases WHERE id <> ? LIMIT 1').get(f.caseId).id;
  const sameDestination = restarted.addDestination(otherCase, { channel: 'email', destination: 'synthetic-applicant@example.invalid', syntheticConfirmed: true }, admin);
  restarted.verifyDestination(otherCase, sameDestination.id, confirmation, admin);
  await assert.rejects(restarted.send(otherCase, { ...f.input(sameDestination.id) }, admin), { status: 429 });
  // Matching replay is readable and never counts as another attempt.
  assert.equal((await restarted.send(f.caseId, originalInput, admin)).status, 'simulated_delivered');
  f.advance(900_000);
  restarted.updatePolicy({ staffLimit: 1, agencyLimit: 2, caseLimit: 10 }, admin);
  await restarted.send(f.caseId, f.input(c.id), admin);
  f.advance(60_000);
  await assert.rejects(restarted.send(otherCase, f.input(sameDestination.id), admin), { status: 429 });
  await restarted.send(otherCase, f.input(sameDestination.id), worker);
  f.advance(60_000);
  await assert.rejects(restarted.send(otherCase, f.input(sameDestination.id), { id: 3, role: 'caseworker' }), { status: 429 });
});

test('code expiry and synthetic contact retention are enforced; configuration cannot enable live mode', async (t) => {
  const f = fixture(t);
  const c = f.verified();
  const delivery = await f.service.send(f.caseId, f.input(c.id), admin);
  f.advance(600_000);
  assert.equal(f.service.view(f.caseId, admin).deliveries[0].credentialStatus, 'expired');
  assert.throws(() => f.service.updatePolicy({ liveEnabled: true }, admin), { status: 400 });
  assert.throws(() => f.service.updatePolicy({ retentionDays: 0 }, admin), { status: 400 });
  assert.throws(() => f.service.updatePolicy({ channels: ['chat'] }, admin), { status: 400 });
  assert.throws(() => f.service.updatePolicy({ senderLabel: 'Unsafe\nSender' }, admin), { status: 400 });
  f.service.updatePolicy({ retentionDays: 1 }, admin);
  f.advance(86_400_000);
  const state = f.service.view(f.caseId, admin);
  assert.equal(state.destinations[0].status, 'expired');
  assert.equal(state.destinations[0].maskedDestination, 'Expired test destination');
  assert.equal(f.db.prepare('SELECT destination FROM code_delivery_destinations WHERE id = ?').get(c.id).destination, null);
  assert.equal(state.liveEnabled, false);
  assert.equal(state.deliveries[0].id, delivery.id);
});

test('policy changes, role restrictions, and disabled channels block new sends but allow safety withdrawal', async (t) => {
  const f = fixture(t);
  const c = f.verified();
  const old = f.input(c.id);
  assert.throws(() => f.service.updatePolicy({ enabled: false }, worker), { status: 403 });
  f.service.updatePolicy({ allowedRoles: ['admin'] }, admin);
  await assert.rejects(f.service.send(f.caseId, f.input(c.id), worker), { status: 403 });
  await assert.rejects(f.service.send(f.caseId, old, admin), { status: 409 });
  f.service.updatePolicy({ channels: ['sms'] }, admin);
  await assert.rejects(f.service.send(f.caseId, f.input(c.id), admin), { status: 403 });
  f.service.updatePolicy({ enabled: false }, admin);
  await assert.rejects(f.service.send(f.caseId, f.input(c.id), admin), { status: 403 });
  f.service.withdrawDestination(f.caseId, c.id, {}, worker);
  assert.equal(f.service.view(f.caseId, admin).destinations[0].status, 'withdrawn');
});

test('in-flight revocation, consent withdrawal, expiry and policy changes cannot restore credentials', async (t) => {
  for (const action of ['revoke', 'withdraw', 'expire', 'disable']) {
    let release;
    const gate = new Promise((resolve) => { release = resolve; });
    const f = fixture(t, { async send() { await gate; return { status: 'simulated_delivered', reason: 'simulation_complete' }; } });
    const c = f.verified();
    const pending = f.service.send(f.caseId, f.input(c.id), admin);
    if (action === 'revoke') f.auth.revoke(f.caseId, 'staff:1');
    if (action === 'withdraw') f.service.withdrawDestination(f.caseId, c.id, {}, admin);
    if (action === 'expire') f.advance(600_000);
    if (action === 'disable') f.service.updatePolicy({ enabled: false }, admin);
    release();
    const result = await pending;
    assert.equal(result.status, 'cancelled');
    assert.notEqual(result.credentialStatus, 'active');
  }
});

test('a provider exception is sanitized and pending operations become unknown after restart', async (t) => {
  const f = fixture(t, { async send() { throw new Error('synthetic-secret-code full-contact@example.invalid raw-provider-body'); } });
  const c = f.verified();
  const input = f.input(c.id);
  const result = await f.service.send(f.caseId, input, admin);
  assert.equal(result.status, 'unknown');
  assert.equal(result.reason, 'provider_outcome_unknown');
  f.db.prepare("UPDATE code_deliveries SET status = 'pending' WHERE id = ?").run(result.id);
  const restarted = createCodeDelivery(f.args);
  const replay = await restarted.send(f.caseId, input, admin);
  assert.equal(replay.id, result.id);
  assert.equal(replay.status, 'unknown');
  const all = JSON.stringify(f.db.prepare('SELECT * FROM audit_log').all()) + JSON.stringify(f.db.prepare('SELECT * FROM code_deliveries').all());
  assert.ok(!all.includes('synthetic-secret-code'));
  assert.ok(!all.includes('raw-provider-body'));
});

test('concurrent same-key sends reserve only one code and never dispatch twice', async (t) => {
  let release;
  let dispatches = 0;
  const gate = new Promise((resolve) => { release = resolve; });
  const f = fixture(t, { async send() {
    dispatches++;
    await gate;
    return { status: 'simulated_delivered', reason: 'simulation_complete' };
  } });
  const c = f.verified();
  const input = f.input(c.id);
  const first = f.service.send(f.caseId, input, admin);
  const replay = await f.service.send(f.caseId, input, admin);
  assert.equal(replay.status, 'pending');
  await assert.rejects(f.service.send(f.caseId, f.input(c.id), admin), { status: 429 });
  assert.equal(dispatches, 1);
  assert.equal(f.db.prepare('SELECT COUNT(*) AS n FROM applicant_codes WHERE case_id = ?').get(f.caseId).n, 1);
  release();
  const result = await first;
  assert.equal(result.id, replay.id);
  assert.equal(result.status, 'simulated_delivered');
  assert.equal((await f.service.send(f.caseId, input, admin)).id, result.id);
  assert.equal(dispatches, 1);
});

test('issuing delivery and manual replacement codes does not reset sign-in failure counters', async (t) => {
  const f = fixture(t);
  const c = f.verified();
  for (let i = 0; i < 5; i++) assert.throws(() => f.auth.signIn('4826', 'WRONG-CODE-WRNG'), { status: 401 });
  const before = f.db.prepare('SELECT * FROM applicant_access WHERE case_id = ?').get(f.caseId);
  await f.service.send(f.caseId, f.input(c.id), admin);
  assert.deepEqual(f.db.prepare('SELECT * FROM applicant_access WHERE case_id = ?').get(f.caseId), before);
  f.auth.issueCode(f.caseId, 'staff:1');
  assert.deepEqual(f.db.prepare('SELECT * FROM applicant_access WHERE case_id = ?').get(f.caseId), before);
});

test('HTTP delivery endpoints preserve authentication, admin permissions, input validation and origin checks', async (t) => {
  const app = await startTestServer();
  t.after(() => app.close());
  const base = `/api/cases/${app.caseIdFor('4826')}/code-delivery`;
  for (const path of [base, `${base}/destinations`, `${base}/send`]) {
    const result = await app.call(path, { ...(path === base ? {} : post({})), anonymous: true });
    assert.equal(result.status, 401);
  }
  const workerSession = await app.signIn('worker');
  assert.equal((await app.call('/api/code-delivery/policy', { method: 'PUT', body: { enabled: false }, as: workerSession.cookie })).status, 403);
  assert.equal((await app.call(`${base}/destinations`, { ...post({ channel: 'email', destination: 'real@example.com', syntheticConfirmed: true }) })).status, 400);
  const state = await app.call(base);
  assert.equal(state.status, 200);
  assert.equal(state.json.mode, 'synthetic');
  assert.equal(state.json.liveEnabled, false);
  const contact = await app.call(`${base}/destinations`, post({ channel: 'sms', destination: '+15005550006', syntheticConfirmed: true }));
  assert.equal(contact.status, 201);
  assert.equal((await app.call(`${base}/destinations/${contact.json.id}/verify`, post(confirmation))).status, 200);
  const send = { destinationId: contact.json.id, idempotencyKey: randomUUID(), confirmed: true, scenario: 'delivered', policyRevision: 1 };
  assert.equal((await app.call(`${base}/send`, { ...post(send), headers: { origin: 'https://attacker.invalid' } })).status, 403);
  assert.equal((await app.call(`${base}/send`, post({ ...send, destination: '+12125551234' }))).status, 400);
  const sent = await app.call(`${base}/send`, post(send));
  assert.equal(sent.status, 201, sent.text);
  assert.equal(sent.json.status, 'simulated_delivered');
  assert.equal((await app.call(`${base}/send`, post(send))).json.id, sent.json.id);
});

test('agency-scoped contacts, policy, operations and staff cannot cross exact-host boundaries', async (t) => {
  const app = await startTestServer({ multiAgency: true });
  t.after(() => app.close());
  const primary = 'localhost';
  const alternate = 'synthetic-alt.localhost';
  const a = (await app.signIn('tester', undefined, primary)).cookie;
  const b = (await app.signIn('tester', undefined, alternate)).cookie;
  const base = `/api/cases/${app.caseIdFor('4826')}/code-delivery`;
  const call = (host, cookie, path, opts = {}) => app.call(path, { ...opts, as: cookie, headers: { host, 'x-forwarded-host': host === primary ? alternate : primary } });
  const ca = await call(primary, a, `${base}/destinations`, post({ channel: 'email', destination: 'synthetic-alpha@example.invalid', syntheticConfirmed: true }));
  const cb = await call(alternate, b, `${base}/destinations`, post({ channel: 'email', destination: 'synthetic-beta@example.invalid', syntheticConfirmed: true }));
  assert.equal(ca.status, 201);
  assert.equal(cb.status, 201);
  assert.equal((await call(alternate, a, base)).status, 401);
  assert.equal((await call(alternate, b, `${base}/destinations/${ca.json.id}/verify`, post(confirmation))).status, 404);
  await call(primary, a, `${base}/destinations/${ca.json.id}/verify`, post(confirmation));
  await call(alternate, b, `${base}/destinations/${cb.json.id}/verify`, post(confirmation));
  await call(primary, a, '/api/code-delivery/policy', { method: 'PUT', body: { senderLabel: 'Alpha only', caseLimit: 1 } });
  const av = (await call(primary, a, `${base}?agencyId=synthetic-alt`)).json;
  const bv = (await call(alternate, b, base)).json;
  assert.equal(av.policy.senderLabel, 'Alpha only');
  assert.notEqual(bv.policy.senderLabel, 'Alpha only');
  assert.equal(bv.deliveries.length, 0);
  const sharedKey = randomUUID();
  const input = (destinationId, revision) => ({ destinationId, policyRevision: revision, idempotencyKey: sharedKey, confirmed: true, scenario: 'delivered' });
  assert.equal((await call(alternate, b, `${base}/send`, post(input(ca.json.id, 1)))).status, 404);
  const sa = await call(primary, a, `${base}/send`, post(input(ca.json.id, av.policy.revision)));
  const sb = await call(alternate, b, `${base}/send`, post(input(cb.json.id, bv.policy.revision)));
  assert.equal(sa.status, 201, sa.text);
  assert.equal(sb.status, 201, sb.text);
  assert.notEqual(sa.json.id, sb.json.id);
  assert.equal((await call(primary, a, `${base}/destinations/${cb.json.id}/withdraw`, post({}))).status, 404);
  const betaAudit = app.agencyDbs.get('synthetic-alt').prepare("SELECT details_json FROM audit_log WHERE event LIKE 'delivery.%'").all();
  assert.ok(!JSON.stringify(betaAudit).includes(ca.json.id));
});
