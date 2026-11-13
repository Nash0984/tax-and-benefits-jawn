import assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import { test } from 'node:test';
import { verifyAuditLog } from '../src/audit/auditLog.js';
import { startTestServer, TEST_PASSWORD } from './helpers/startTestServer.js';

const NOW = Date.parse('2026-11-06T15:00:00.000Z');
const timestamp = String(Math.floor(NOW / 1000));
const { publicKey, privateKey } = generateKeyPairSync('ed25519');
const publicKeyPem = publicKey.export({ format: 'pem', type: 'spki' }).toString();

function event({ eventId, messageId, destination, occurredAt, text }) {
  return JSON.stringify({
    data: {
      id: eventId,
      event_type: 'message.received',
      occurred_at: occurredAt,
      payload: {
        id: messageId,
        direction: 'inbound',
        type: 'SMS',
        from: { phone_number: '+15559990000' },
        to: [{ phone_number: destination }],
        text,
      },
    },
  });
}

function signedHeaders(body, at = timestamp) {
  const signature = sign(null, Buffer.from(`${at}|${body}`), privateKey).toString('base64');
  return {
    'telnyx-timestamp': at,
    'telnyx-signature-ed25519': signature,
  };
}

test('verified Telnyx replies enter only the configured agency queue and deduplicate safely', async (t) => {
  const app = await startTestServer({
    multiAgency: true,
    clock: () => new Date(NOW),
    telnyxWebhookPublicKey: publicKeyPem,
    inboundPhoneNumbersByAgency: {
      'synthetic-demo': ['+15551230001'],
      'synthetic-alt': ['+15551230002'],
    },
    inboundSmsEnabledByAgency: { 'synthetic-demo': true, 'synthetic-alt': true },
  });
  t.after(() => app.close());
  const sensitiveText = 'Caller Smith case 123456 asked about a benefit';
  const firstBody = event({
    eventId: 'evt-001',
    messageId: 'msg-001',
    destination: '+15551230001',
    occurredAt: '2026-11-06T14:59:00.000Z',
    text: sensitiveText,
  });
  const firstHeaders = signedHeaders(firstBody);
  const post = (body, headers = firstHeaders, host = '127.0.0.1') => app.call('/api/provider/telnyx/inbound', {
    method: 'POST', rawBody: body, headers: { ...headers, host },
  });

  const received = await post(firstBody);
  assert.equal(received.status, 200);
  assert.deepEqual(received.json, { accepted: true, duplicate: false });
  assert.equal((await post(firstBody)).json.duplicate, true, 'provider retries must not make a second queue item');

  const repeatedMessage = event({
    eventId: 'evt-001-retry',
    messageId: 'msg-001',
    destination: '+15551230001',
    occurredAt: '2026-11-06T14:59:00.000Z',
    text: sensitiveText,
  });
  assert.equal((await post(repeatedMessage, signedHeaders(repeatedMessage))).json.duplicate, true,
    'a second event envelope for the same provider message must not duplicate the queue item');

  const olderBody = event({
    eventId: 'evt-002',
    messageId: 'msg-002',
    destination: '+15551230001',
    occurredAt: '2026-11-06T14:58:00.000Z',
    text: 'Older provider event',
  });
  assert.deepEqual((await post(olderBody, signedHeaders(olderBody)).then((response) => response.json)),
    { accepted: true, duplicate: false }, 'out-of-order events are appended without changing prior interactions');

  const wrongAgency = await post(firstBody, firstHeaders, 'synthetic-alt.localhost');
  assert.equal(wrongAgency.status, 403, 'a valid event cannot cross the configured destination-to-agency binding');

  const alpha = app.agencyDbs.get('synthetic-demo');
  const beta = app.agencyDbs.get('synthetic-alt');
  const queued = alpha.prepare(`SELECT id, status, source, provider FROM support_interactions
    WHERE source = 'provider_inbound' ORDER BY created_at, id`).all();
  assert.equal(queued.length, 2);
  assert.ok(queued.every((item) => item.status === 'awaiting_human' && item.provider === 'telnyx'));
  assert.equal(beta.prepare("SELECT COUNT(*) AS count FROM support_interactions WHERE source = 'provider_inbound'").get().count, 0);
  assert.equal(alpha.prepare('SELECT COUNT(*) AS count FROM support_provider_event_receipts').get().count, 2);
  const stored = JSON.stringify({
    interactions: alpha.prepare("SELECT * FROM support_interactions WHERE source = 'provider_inbound'").all(),
    history: alpha.prepare("SELECT * FROM support_history WHERE event = 'provider_received'").all(),
    audit: alpha.prepare("SELECT * FROM audit_log WHERE event = 'support.provider_inbound_received'").all(),
    receipts: alpha.prepare('SELECT * FROM support_provider_event_receipts').all(),
  });
  assert.equal(stored.includes(sensitiveText), false, 'message text must never be persisted');
  assert.equal(stored.includes('+15559990000'), false, 'sender numbers must never be persisted');
  assert.equal(stored.includes('+15551230001'), false, 'destination numbers must never be copied into queue or audit records');
  assert.equal(stored.includes('evt-001'), false, 'provider event IDs are stored only as hashes');
  assert.equal(verifyAuditLog(alpha).ok, true);

  const workspace = await app.call('/api/support', { as: (await app.signIn('tester')).cookie });
  assert.equal(workspace.json.interactions.filter((item) => item.source === 'provider_inbound').length, 2);
  assert.equal(workspace.json.interactions.find((item) => item.source === 'provider_inbound').contactLabel, 'No contact stored');
  assert.equal(workspace.json.communications.liveDeliveryEnabled, false);
  assert.equal(alpha.prepare('SELECT COUNT(*) AS count FROM support_reply_content').get().count, 0,
    'message text remains discarded without an independently approved retention policy');
});

test('inbound reply retention requires independent approval, encrypts content, restricts review, and expires', async (t) => {
  let currentNow = NOW;
  const app = await startTestServer({
    multiAgency: true,
    clock: () => new Date(currentNow),
    telnyxWebhookPublicKey: publicKeyPem,
    inboundPhoneNumbersByAgency: { 'synthetic-demo': ['+15551230001'] },
    inboundSmsEnabledByAgency: { 'synthetic-demo': true },
  });
  t.after(() => app.close());
  const admin = await app.signIn('tester');
  const worker = await app.signIn('worker');
  const reviewerUser = app.staff.createUser({
    username: 'reply-reviewer', displayName: 'Reply Reviewer', role: 'admin', password: TEST_PASSWORD,
  }, 'test setup').user;
  const reviewer = await app.signIn('reply-reviewer');
  const policy = await app.call('/api/support/reply-content-policy', {
    method: 'POST', as: admin.cookie,
    body: { purpose: 'Resolve inbound requests for assistance', accessRoles: ['admin'], retentionDays: 1 },
  });
  assert.equal(policy.status, 201);
  assert.equal(policy.json.replyContentPolicy.pending.status, 'pending_review');
  assert.equal(policy.json.replyContentPolicy.active, null);
  const selfReview = await app.call(`/api/support/reply-content-policy/${policy.json.replyContentPolicy.pending.id}/review`, {
    method: 'POST', as: admin.cookie, body: { decision: 'approve' },
  });
  assert.equal(selfReview.status, 403);

  const retainedText = 'I need help with my application status.';
  const firstBody = event({
    eventId: 'evt-content-001', messageId: 'msg-content-001', destination: '+15551230001',
    occurredAt: new Date(currentNow).toISOString(), text: retainedText,
  });
  const post = (body, at = currentNow) => app.call('/api/provider/telnyx/inbound', {
    method: 'POST', rawBody: body, headers: signedHeaders(body, String(Math.floor(at / 1000))),
  });
  assert.equal((await post(firstBody)).status, 200);
  const agencyDb = app.agencyDbs.get('synthetic-demo');
  const otherAgencyDb = app.agencyDbs.get('synthetic-alt');
  assert.equal(otherAgencyDb.prepare('SELECT COUNT(*) AS count FROM support_reply_content').get().count, 0);
  assert.equal(agencyDb.prepare('SELECT COUNT(*) AS count FROM support_reply_content').get().count, 0,
    'pending policy cannot enable storage');
  const approved = await app.call(`/api/support/reply-content-policy/${policy.json.replyContentPolicy.pending.id}/review`, {
    method: 'POST', as: reviewer.cookie, body: { decision: 'approve' },
  });
  assert.equal(approved.status, 200);
  assert.equal(approved.json.replyContentPolicy.active.status, 'approved');
  assert.equal(approved.json.replyContentPolicy.active.reviewedBy, 'Reply Reviewer');

  const secondBody = event({
    eventId: 'evt-content-002', messageId: 'msg-content-002', destination: '+15551230001',
    occurredAt: new Date(currentNow).toISOString(), text: retainedText,
  });
  assert.equal((await post(secondBody)).json.duplicate, false);
  const interactionId = agencyDb.prepare(`SELECT id FROM support_interactions
    WHERE source = 'provider_inbound' ORDER BY created_at DESC, rowid DESC LIMIT 1`).get().id;
  const encrypted = agencyDb.prepare('SELECT * FROM support_reply_content WHERE interaction_id = ?').get(interactionId);
  assert.ok(encrypted);
  assert.notEqual(encrypted.ciphertext, retainedText);
  assert.equal(JSON.stringify(encrypted).includes(retainedText), false);
  assert.equal(JSON.stringify(agencyDb.prepare('SELECT * FROM audit_log').all()).includes(retainedText), false);
  assert.equal(JSON.stringify(agencyDb.prepare('SELECT * FROM audit_log').all()).includes('+15559990000'), false);
  assert.equal(agencyDb.prepare('SELECT COUNT(*) AS count FROM support_reply_content').get().count, 1);
  const staffDetail = await app.call(`/api/support/interactions/${interactionId}`, { as: worker.cookie });
  assert.equal(staffDetail.json.canReviewInboundReply, false);
  assert.equal((await app.call(`/api/support/interactions/${interactionId}/reply`, { as: worker.cookie })).status, 403);
  const adminDetail = await app.call(`/api/support/interactions/${interactionId}`, { as: reviewer.cookie });
  assert.equal(adminDetail.json.canReviewInboundReply, true);
  const reply = await app.call(`/api/support/interactions/${interactionId}/reply`, { as: reviewer.cookie });
  assert.equal(reply.status, 200);
  assert.equal(reply.json.text, retainedText);
  assert.equal(reply.json.expiresAt, new Date(currentNow + 86400000).toISOString());
  assert.equal((await app.call('/api/support', { as: reviewer.cookie })).json.communications.liveDeliveryEnabled, false);
  assert.ok(reviewerUser.id);
  assert.equal(agencyDb.prepare(`SELECT COUNT(*) AS count FROM audit_log
    WHERE event = 'support.provider_reply_viewed'`).get().count, 1);

  currentNow += 86400001;
  const refreshedAdmin = await app.signIn('reply-reviewer');
  assert.equal((await app.call(`/api/support/interactions/${interactionId}/reply`, { as: refreshedAdmin.cookie })).status, 404);
  assert.equal(agencyDb.prepare('SELECT COUNT(*) AS count FROM support_reply_content').get().count, 0);
  assert.equal(agencyDb.prepare(`SELECT COUNT(*) AS count FROM audit_log
    WHERE event = 'support.provider_reply_expired'`).get().count, 1);
  const latestBody = event({
    eventId: 'evt-content-003', messageId: 'msg-content-003', destination: '+15551230001',
    occurredAt: new Date(currentNow).toISOString(), text: 'Remove this reply when retention is disabled.',
  });
  assert.equal((await post(latestBody)).status, 200);
  assert.equal(agencyDb.prepare('SELECT COUNT(*) AS count FROM support_reply_content').get().count, 1);
  const disabled = await app.call('/api/support/reply-content-policy/disable', {
    method: 'POST', as: refreshedAdmin.cookie, body: {},
  });
  assert.equal(disabled.status, 200);
  assert.equal(disabled.json.replyContentPolicy.active, null);
  assert.equal(agencyDb.prepare('SELECT COUNT(*) AS count FROM support_reply_content').get().count, 0);
  assert.equal(agencyDb.prepare(`SELECT COUNT(*) AS count FROM audit_log
    WHERE event = 'support.provider_reply_purged'`).get().count, 1);
  const auditText = JSON.stringify(agencyDb.prepare('SELECT * FROM audit_log').all());
  assert.equal(auditText.includes(retainedText), false);
  assert.equal(auditText.includes('Remove this reply when retention is disabled.'), false);
  assert.equal(auditText.includes('+15551230001'), false);
});

test('invalid, stale, and unconfigured Telnyx webhooks cannot create support interactions', async (t) => {
  const app = await startTestServer({
    clock: () => new Date(NOW),
    telnyxWebhookPublicKey: publicKeyPem,
    inboundPhoneNumbersByAgency: { 'synthetic-demo': ['+15551230001'] },
    inboundSmsEnabledByAgency: { 'synthetic-demo': true },
  });
  t.after(() => app.close());
  const body = event({
    eventId: 'evt-invalid-checks',
    messageId: 'msg-invalid-checks',
    destination: '+15551230001',
    occurredAt: '2026-11-06T15:00:00.000Z',
    text: 'never store',
  });
  const altered = await app.call('/api/provider/telnyx/inbound', {
    method: 'POST', rawBody: body, headers: { ...signedHeaders(body), 'telnyx-signature-ed25519': 'A'.repeat(88) },
  });
  assert.equal(altered.status, 401);
  const stale = await app.call('/api/provider/telnyx/inbound', {
    method: 'POST', rawBody: body, headers: signedHeaders(body, String(Number(timestamp) - 600)),
  });
  assert.equal(stale.status, 401);
  const disabledApp = await startTestServer({
    clock: () => new Date(NOW),
    telnyxWebhookPublicKey: publicKeyPem,
    inboundPhoneNumbersByAgency: { 'synthetic-demo': ['+15551230001'] },
  });
  t.after(() => disabledApp.close());
  const disabled = await disabledApp.call('/api/provider/telnyx/inbound', {
    method: 'POST', rawBody: body, headers: signedHeaders(body),
  });
  assert.equal(disabled.status, 503, 'a key and number do not enable inbound collection by themselves');
  const appWithoutKey = await startTestServer({
    clock: () => new Date(NOW),
    inboundPhoneNumbersByAgency: { 'synthetic-demo': ['+15551230001'] },
    inboundSmsEnabledByAgency: { 'synthetic-demo': true },
  });
  t.after(() => appWithoutKey.close());
  const unconfigured = await appWithoutKey.call('/api/provider/telnyx/inbound', {
    method: 'POST', rawBody: body, headers: signedHeaders(body),
  });
  assert.equal(unconfigured.status, 503);
  assert.equal(app.db.prepare('SELECT COUNT(*) AS count FROM support_interactions').get().count, 0);
  assert.equal(disabledApp.db.prepare('SELECT COUNT(*) AS count FROM support_interactions').get().count, 0);
  assert.equal(appWithoutKey.db.prepare('SELECT COUNT(*) AS count FROM support_interactions').get().count, 0);
});
