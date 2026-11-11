import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openDatabase } from '../src/database/openDatabase.js';
import { createStaffAuth } from '../src/auth/staffAuth.js';
import { createSupportWorkspace } from '../src/support/supportWorkspace.js';
import { verifyAuditLog } from '../src/audit/auditLog.js';
import { startTestServer, TEST_PASSWORD } from './helpers/startTestServer.js';

const clock = () => new Date('2026-11-10T12:00:00.000Z');
function fixture(agencyId) {
  const db = openDatabase(':memory:');
  const auth = createStaffAuth({ db, clock });
  const admin = auth.createUser({ username: 'admin', displayName: 'Agency Admin', role: 'admin', password: 'correct-horse-battery' }, 'test').user;
  const worker = auth.createUser({ username: 'worker', displayName: 'Agency Worker', role: 'caseworker', password: 'correct-horse-battery' }, 'test').user;
  const service = createSupportWorkspace({ db, agencyId, agencyName: `${agencyId} Support`, clock });
  return { db, admin, worker, service };
}

test('support work is synthetic, persists history and gates sensitive details on staff-specific verification', (t) => {
  const f = fixture('agency-one');
  t.after(() => f.db.close());
  const item = f.service.create({
    channel: 'email', category: 'private_case', language: 'es', accessibility: 'large_print', contactFixture: 'email_fixture',
  }, f.worker);
  assert.equal(item.mode, undefined);
  assert.equal(item.contentLocked, true);
  assert.equal(item.contactLabel, 'Fictional email fixture');
  assert.equal(item.language, 'es');
  assert.equal(item.accessibility, 'large_print');
  assert.equal(f.service.overview(f.admin).liveEnabled, false);
  assert.equal(f.service.overview(f.admin).recordingEnabled, false);
  assert.throws(() => f.service.message(item.id, {
    templateId: 'documents', direction: 'outbound', outcome: 'simulated_delivered',
  }, f.worker), { status: 403 });
  const verified = f.service.verify(item.id, { identityVerified: true, authorityVerified: true }, f.worker);
  assert.equal(verified.contentLocked, false);
  const result = f.service.message(item.id, {
    templateId: 'documents', direction: 'outbound', outcome: 'simulated_delivered',
  }, f.worker);
  assert.equal(result.history.at(-1).outcome, 'simulated_delivered');
  assert.equal(result.history.at(-1).templateId, 'documents');
  assert.equal(f.service.detail(item.id, f.admin).contentLocked, true, 'verification must not transfer between staff');
  assert.throws(() => f.service.create({
    channel: 'sms', category: 'general', language: 'en', accessibility: 'standard', contactFixture: 'none', body: 'case details',
  }, f.worker), { status: 400 });
  assert.throws(() => f.service.create({
    channel: 'chat', category: 'general', language: 'en', accessibility: 'standard', contactFixture: 'none', code: '1234',
  }, f.worker), { status: 400 });
  assert.throws(() => f.service.create({
    channel: 'email', category: 'security_credential', language: 'en', accessibility: 'standard', contactFixture: 'none',
  }, f.worker), { status: 400 });
  const stored = JSON.stringify(f.db.prepare('SELECT * FROM support_history').all())
    + JSON.stringify(f.db.prepare('SELECT * FROM audit_log WHERE event LIKE \'support.%\'').all());
  assert.ok(!stored.includes('case details'));
  assert.ok(!stored.includes('1234'));
  assert.equal(verifyAuditLog(f.db).ok, true);
});

test('permissions, queues, handoff, escalation, notice gates and response hours are enforced', (t) => {
  const f = fixture('agency-two');
  t.after(() => f.db.close());
  assert.throws(() => f.service.updatePolicy({
    timeZone: 'UTC', days: [1, 2, 3, 4, 5], opens: '09:00', closes: '17:00', allowedRoles: ['caseworker'],
  }, f.admin), { status: 400 });
  assert.throws(() => f.service.create({
    channel: 'mail', category: 'legal_notice', language: 'en', accessibility: 'standard', contactFixture: 'none',
  }, f.worker), { status: 403 });
  const notice = f.service.create({
    channel: 'mail', category: 'legal_notice', language: 'en', accessibility: 'standard', contactFixture: 'mail_fixture',
  }, f.admin);
  const noticeVerified = f.service.verify(notice.id, { identityVerified: true, authorityVerified: true }, f.admin);
  assert.equal(noticeVerified.contentLocked, false);
  assert.throws(() => f.service.message(notice.id, {
    templateId: 'notice', direction: 'outbound', outcome: 'simulated_delivered',
  }, f.admin), { status: 400 });
  assert.throws(() => f.service.message(notice.id, {
    templateId: 'notice', direction: 'outbound', outcome: 'simulated_delivered', noticeApproved: true,
  }, f.worker), { status: 403 });
  const noticeResult = f.service.message(notice.id, {
    templateId: 'notice', direction: 'outbound', outcome: 'unknown', noticeApproved: true,
  }, f.admin);
  assert.equal(noticeResult.history.at(-1).outcome, 'unknown');
  assert.equal(noticeResult.history.at(-1).templateId, 'notice');
  assert.equal(f.service.detail(notice.id, f.admin).history.some((event) => event.event === 'outbound'), true);

  const item = f.service.create({
    channel: 'phone', category: 'general', language: 'en', accessibility: 'relay', contactFixture: 'phone_fixture',
  }, f.worker);
  const handed = f.service.update(item.id, { action: 'handoff', assignedTo: f.admin.id }, f.worker);
  assert.equal(handed.status, 'awaiting_human');
  assert.equal(handed.assignedTo, f.admin.id);
  assert.equal(handed.history.at(-1).event, 'handoff');
  const escalated = f.service.update(item.id, { action: 'escalate' }, f.worker);
  assert.equal(escalated.queue, 'escalation');
  assert.equal(escalated.assignedTo, null);
  assert.throws(() => f.service.update(item.id, { action: 'assign', assignedTo: f.worker.id }, f.worker), { status: 403 });
  const assigned = f.service.update(item.id, { action: 'assign', assignedTo: f.admin.id }, f.admin);
  assert.equal(assigned.status, 'open');
  assert.equal(assigned.queue, 'general');
  const hours = f.service.updatePolicy({
    timeZone: 'America/New_York', days: [1, 2, 3, 4, 5], opens: '08:30', closes: '16:30', allowedRoles: ['admin', 'caseworker'],
  }, f.admin);
  assert.equal(hours.policy.timeZone, 'America/New_York');
  assert.equal(hours.policy.opens, '08:30');
});

test('JAWN-derived phone controls are synthetic, assigned, and never record calls', (t) => {
  const f = fixture('agency-calls');
  t.after(() => f.db.close());
  const phone = f.service.create({
    channel: 'phone', category: 'general', language: 'en', accessibility: 'standard', contactFixture: 'phone_fixture',
  }, f.worker);
  assert.throws(() => f.service.callControl(phone.id, { action: 'start' }, f.worker), { status: 403 });
  assert.throws(() => f.service.callControl(phone.id, { action: 'start', destination: '+15551234567' }, f.admin), { status: 400 });

  f.service.update(phone.id, { action: 'assign', assignedTo: f.worker.id }, f.worker);
  let item = f.service.callControl(phone.id, { action: 'start' }, f.worker);
  assert.equal(item.call.state, 'practice_connected');
  assert.equal(item.call.assignedTo, f.worker.id);
  assert.equal(f.service.overview(f.admin).recordingEnabled, false);
  assert.throws(() => f.service.update(phone.id, { action: 'resolve' }, f.worker), { status: 409 });
  assert.throws(() => f.service.appointmentControl(phone.id, {
    action: 'schedule', scheduledAt: new Date(clock().getTime() + 86400000).toISOString(),
  }, f.worker), { status: 409 });
  item = f.service.callControl(phone.id, { action: 'hold' }, f.worker);
  assert.equal(item.call.state, 'practice_held');
  item = f.service.callControl(phone.id, { action: 'resume' }, f.worker);
  assert.equal(item.call.state, 'practice_connected');
  item = f.service.callControl(phone.id, { action: 'warm_transfer', assignedTo: f.admin.id }, f.worker);
  assert.equal(item.assignedTo, f.admin.id);
  assert.equal(item.call.assignedTo, f.admin.id);
  assert.equal(item.status, 'awaiting_human');
  assert.throws(() => f.service.callControl(phone.id, { action: 'end' }, f.worker), { status: 403 });
  item = f.service.callControl(phone.id, { action: 'end' }, f.admin);
  assert.equal(item.call.state, 'practice_ended');
  assert.equal(item.call.endedAt, clock().toISOString());
  assert.deepEqual(f.service.overview(f.admin).contactCenterStats, {
    phoneInteractions: 1, activePracticeCalls: 0, awaitingHuman: 1, assignedStaff: 1, scheduledCallbacks: 0,
  });
  assert.deepEqual(item.history.filter((entry) => entry.event.startsWith('call_')).map((entry) => entry.event), [
    'call_start', 'call_hold', 'call_resume', 'call_warm_transfer', 'call_end',
  ]);
  const stored = JSON.stringify(f.db.prepare('SELECT * FROM support_calls').all())
    + JSON.stringify(f.db.prepare('SELECT * FROM support_history WHERE event LIKE \'call_%\'').all());
  assert.ok(!stored.includes('+15551234567'));
  assert.ok(!stored.toLowerCase().includes('transcript'));
});

test('private phone practice calls require staff-specific verification', (t) => {
  const f = fixture('agency-private-calls');
  t.after(() => f.db.close());
  const phone = f.service.create({
    channel: 'phone', category: 'private_case', language: 'en', accessibility: 'relay', contactFixture: 'phone_fixture',
  }, f.worker);
  f.service.update(phone.id, { action: 'assign', assignedTo: f.worker.id }, f.worker);
  assert.throws(() => f.service.callControl(phone.id, { action: 'start' }, f.worker), { status: 403 });
  f.service.verify(phone.id, { identityVerified: true, authorityVerified: true }, f.worker);
  assert.equal(f.service.callControl(phone.id, { action: 'start' }, f.worker).call.state, 'practice_connected');
  assert.throws(() => f.service.callControl(phone.id, { action: 'warm_transfer', assignedTo: f.worker.id }, f.worker), { status: 400 });
});

test('callback reminders are synthetic, time-bounded, assigned, and contain no caller destination', (t) => {
  const f = fixture('agency-callbacks');
  t.after(() => f.db.close());
  const phone = f.service.create({
    channel: 'phone', category: 'general', language: 'en', accessibility: 'standard', contactFixture: 'none',
  }, f.worker);
  f.service.update(phone.id, { action: 'assign', assignedTo: f.worker.id }, f.worker);
  const scheduledAt = new Date(clock().getTime() + 2 * 86400000).toISOString();
  let item = f.service.appointmentControl(phone.id, { action: 'schedule', scheduledAt }, f.worker);
  assert.equal(item.appointment.status, 'scheduled');
  assert.equal(item.appointment.scheduledAt, scheduledAt);
  assert.equal(f.service.overview(f.admin).contactCenterStats.scheduledCallbacks, 1);
  assert.throws(() => f.service.appointmentControl(phone.id, {
    action: 'schedule', scheduledAt, destination: '+15551234567',
  }, f.worker), { status: 400 });
  assert.throws(() => f.service.appointmentControl(phone.id, {
    action: 'schedule', scheduledAt: 'not-a-time',
  }, f.worker), { status: 400 });
  assert.throws(() => f.service.appointmentControl(phone.id, {
    action: 'schedule', scheduledAt: new Date(clock().getTime() + 7 * 86400000).toISOString(),
  }, f.worker), { status: 400 });
  item = f.service.appointmentControl(phone.id, { action: 'cancel' }, f.worker);
  assert.equal(item.appointment.status, 'cancelled');
  assert.equal(f.service.overview(f.admin).contactCenterStats.scheduledCallbacks, 0);
  assert.ok(!JSON.stringify(f.db.prepare('SELECT * FROM support_callback_appointments').all()).includes('+15551234567'));
});

test('separate agency stores cannot read, assign, or update another agency interaction', (t) => {
  const a = fixture('agency-alpha');
  const b = fixture('agency-beta');
  t.after(() => { a.db.close(); b.db.close(); });
  const alpha = a.service.create({
    channel: 'chat', category: 'general', language: 'en', accessibility: 'standard', contactFixture: 'none',
  }, a.worker);
  assert.throws(() => b.service.detail(alpha.id, b.admin), { status: 404 });
  assert.throws(() => b.service.update(alpha.id, { action: 'assign', assignedTo: b.worker.id }, b.admin), { status: 404 });
  assert.throws(() => b.service.verify(alpha.id, { identityVerified: true, authorityVerified: true }, b.admin), { status: 404 });
  assert.throws(() => b.service.message(alpha.id, {
    templateId: 'hours', direction: 'outbound', outcome: 'simulated_delivered',
  }, b.admin), { status: 404 });
  assert.throws(() => b.service.callControl(alpha.id, { action: 'start' }, b.admin), { status: 404 });
  assert.throws(() => b.service.appointmentControl(alpha.id, { action: 'cancel' }, b.admin), { status: 404 });
  assert.equal(b.service.overview(b.admin).interactions.length, 0);
});

test('authenticated HTTP routes persist support work and keep it on the agency host', async (t) => {
  const app = await startTestServer({ multiAgency: true, signedIn: false });
  t.after(() => app.close());
  const admin = await app.signIn('tester', TEST_PASSWORD, '127.0.0.1');
  const worker = await app.signIn('worker', TEST_PASSWORD, '127.0.0.1');
  const create = await app.call('/api/support/interactions', {
    method: 'POST', as: worker.cookie,
    body: { channel: 'chat', category: 'general', language: 'en', accessibility: 'standard', contactFixture: 'none' },
  });
  assert.equal(create.status, 201);
  assert.equal(create.json.history[0].event, 'created');
  assert.equal(create.json.status, 'open');

  const recordId = create.json.id;
  const [overview, detail] = await Promise.all([
    app.call('/api/support', { as: worker.cookie }),
    app.call(`/api/support/interactions/${recordId}`, { as: worker.cookie }),
  ]);
  assert.equal(overview.status, 200);
  assert.equal(overview.json.interactions.some((item) => item.id === recordId), true);
  assert.equal(overview.json.communications.providers.email.status, 'not_configured');
  assert.equal(overview.json.communications.providers.sms.status, 'not_connected');
  assert.equal(overview.json.communications.liveDeliveryEnabled, false);
  assert.equal(overview.json.communications.callRecordingEnabled, false);
  assert.equal(overview.json.communications.contactCenter.source, 'JAWN');
  assert.equal(overview.json.communications.contactCenter.mode, 'synthetic');
  assert.equal(detail.status, 200);
  const patched = await app.call(`/api/support/interactions/${recordId}`, {
    method: 'PATCH', as: worker.cookie, body: { action: 'preferences', language: 'fr', accessibility: 'relay' },
  });
  assert.equal(patched.status, 200);
  assert.equal(patched.json.language, 'fr');
  assert.equal(patched.json.accessibility, 'relay');
  const phone = await app.call('/api/support/interactions', {
    method: 'POST', as: worker.cookie,
    body: { channel: 'phone', category: 'general', language: 'en', accessibility: 'standard', contactFixture: 'phone_fixture' },
  });
  const workerSession = await app.call('/api/session', { as: worker.cookie });
  const assigned = await app.call(`/api/support/interactions/${phone.json.id}`, {
    method: 'PATCH', as: worker.cookie, body: { action: 'assign', assignedTo: workerSession.json.user.id },
  });
  assert.equal(assigned.status, 200);
  const practiceCall = await app.call(`/api/support/interactions/${phone.json.id}/calls`, {
    method: 'POST', as: worker.cookie, body: { action: 'start' },
  });
  assert.equal(practiceCall.status, 200);
  assert.equal(practiceCall.json.call.state, 'practice_connected');
  const rejectedDestination = await app.call(`/api/support/interactions/${phone.json.id}/calls`, {
    method: 'POST', as: worker.cookie, body: { action: 'start', destination: '+15551234567' },
  });
  assert.equal(rejectedDestination.status, 400);
  const endPracticeCall = await app.call(`/api/support/interactions/${phone.json.id}/calls`, {
    method: 'POST', as: worker.cookie, body: { action: 'end' },
  });
  assert.equal(endPracticeCall.status, 200);
  const callbackReminder = await app.call(`/api/support/interactions/${phone.json.id}/appointments`, {
    method: 'POST', as: worker.cookie,
    body: { action: 'schedule', scheduledAt: '2026-11-07T12:00:00.000Z' },
  });
  assert.equal(callbackReminder.status, 200);
  assert.equal(callbackReminder.json.appointment.status, 'scheduled');
  assert.equal(callbackReminder.json.appointment.scheduledAt, '2026-11-07T12:00:00.000Z');

  const policy = await app.call('/api/support/policy', {
    method: 'PUT', as: worker.cookie,
    body: { timeZone: 'UTC', days: [1, 2, 3, 4, 5], opens: '09:00', closes: '17:00', allowedRoles: ['admin'] },
  });
  assert.equal(policy.status, 403);

  const beta = await app.signIn('tester', TEST_PASSWORD, 'synthetic-alt.localhost');
  const hidden = await app.call(`/api/support/interactions/${recordId}`, {
    as: beta.cookie, headers: { host: 'synthetic-alt.localhost' },
  });
  assert.equal(hidden.status, 404);
  const absent = await app.call('/api/support', { anonymous: true });
  assert.equal(absent.status, 401);
  assert.ok(admin.cookie);
});
