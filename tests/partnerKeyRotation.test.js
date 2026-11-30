import assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import { canonicalJson } from '../src/partners/canonicalJson.js';
import { startTestServer } from './helpers/startTestServer.js';

function makeKeys() {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  return { publicKeyPem: publicKey.export({ type: 'spki', format: 'pem' }), privateKey };
}

function signed(record, privateKey) {
  return { record, signature: sign(null, Buffer.from(canonicalJson(record), 'utf8'), privateKey).toString('base64') };
}

let counter = 0;
function hours(partnerId) {
  counter += 1;
  return { schemaVersion: '1.0', recordId: `rot-${counter}`, partnerId, personId: 'person-200', recordType: 'hours',
    issuedAt: '2026-11-01T12:00:00Z', hours: { month: '2026-09', activity: 'volunteer', hours: 10 } };
}

describe('partner key rotation and revocation', () => {
  let app;
  const first = makeKeys();
  const second = makeKeys();
  const third = makeKeys();
  let firstKeyId;
  let secondKeyId;

  before(async () => {
    app = await startTestServer();
    const registered = await app.call('/api/admin/partners', {
      method: 'POST', body: { id: 'rotate-bank', name: 'Rotation food bank', partnerType: 'volunteer_site', publicKeyPem: first.publicKeyPem },
    });
    assert.equal(registered.status, 201, registered.text);
    assert.equal((await app.call('/api/consents', { method: 'POST', body: { personId: 'person-200', partnerId: 'rotate-bank' } })).status, 201);
  });
  after(async () => { await app.close(); });

  const send = (body) => app.call('/api/partner/records', { method: 'POST', body });
  const keys = async () => (await app.call('/api/admin/partners/rotate-bank/keys')).json.keys;

  test('registering a partner gives it one active key, listed by fingerprint only', async () => {
    const list = await keys();
    assert.equal(list.length, 1);
    assert.equal(list[0].status, 'active');
    assert.match(list[0].fingerprint, /^[0-9a-f]{64}$/);
    assert.equal(JSON.stringify(list).includes('BEGIN PUBLIC KEY'), false);
    firstKeyId = list[0].id;
    assert.equal((await send(signed(hours('rotate-bank'), first.privateKey))).status, 201);
  });

  test('a second key can be added and both keys sign while the partner switches over', async () => {
    const added = await app.call('/api/admin/partners/rotate-bank/keys', { method: 'POST', body: { publicKeyPem: second.publicKeyPem } });
    assert.equal(added.status, 201, added.text);
    secondKeyId = added.json.id;
    assert.equal((await send(signed(hours('rotate-bank'), second.privateKey))).status, 201);
    assert.equal((await send(signed(hours('rotate-bank'), first.privateKey))).status, 201);
  });

  test('a key that is not Ed25519, a private key and a repeated key are refused', async () => {
    const rsa = generateKeyPairSync('rsa', { modulusLength: 2048 }).publicKey.export({ type: 'spki', format: 'pem' });
    assert.equal((await app.call('/api/admin/partners/rotate-bank/keys', { method: 'POST', body: { publicKeyPem: rsa } })).json.error, 'invalid_public_key');
    const priv = first.privateKey.export({ type: 'pkcs8', format: 'pem' });
    assert.equal((await app.call('/api/admin/partners/rotate-bank/keys', { method: 'POST', body: { publicKeyPem: priv } })).json.error, 'invalid_public_key');
    const again = await app.call('/api/admin/partners/rotate-bank/keys', { method: 'POST', body: { publicKeyPem: second.publicKeyPem } });
    assert.equal(again.status, 409);
    assert.equal(again.json.error, 'key_exists');
  });

  test('a revoked key stops signing at once and the other key keeps working', async () => {
    const revoked = await app.call(`/api/admin/partners/rotate-bank/keys/${firstKeyId}/revoke`, { method: 'POST', body: { reason: 'Rotated to a new key' } });
    assert.equal(revoked.status, 200, revoked.text);
    assert.equal(revoked.json.activeKeys, 1);
    const refused = await send(signed(hours('rotate-bank'), first.privateKey));
    assert.equal(refused.status, 401);
    assert.equal(refused.json.error, 'bad_signature');
    assert.equal((await send(signed(hours('rotate-bank'), second.privateKey))).status, 201);
  });

  test('a revoked key cannot be added back, and revoking twice is refused', async () => {
    const back = await app.call('/api/admin/partners/rotate-bank/keys', { method: 'POST', body: { publicKeyPem: first.publicKeyPem } });
    assert.equal(back.status, 409);
    assert.equal(back.json.error, 'key_revoked');
    const twice = await app.call(`/api/admin/partners/rotate-bank/keys/${firstKeyId}/revoke`, { method: 'POST', body: { reason: 'Again' } });
    assert.equal(twice.json.error, 'key_already_revoked');
  });

  test('a revocation needs a reason and a key that belongs to the partner', async () => {
    const noReason = await app.call(`/api/admin/partners/rotate-bank/keys/${secondKeyId}/revoke`, { method: 'POST', body: { reason: '  ' } });
    assert.equal(noReason.status, 400);
    const missing = await app.call('/api/admin/partners/rotate-bank/keys/99999/revoke', { method: 'POST', body: { reason: 'x' } });
    assert.equal(missing.status, 404);
    const stranger = await app.call('/api/admin/partners/nobody/keys');
    assert.equal(stranger.status, 404);
  });

  test('revoking the last active key stops the partner until staff add a new one', async () => {
    const revoked = await app.call(`/api/admin/partners/rotate-bank/keys/${secondKeyId}/revoke`, { method: 'POST', body: { reason: 'Key lost' } });
    assert.equal(revoked.json.activeKeys, 0);
    assert.equal((await send(signed(hours('rotate-bank'), second.privateKey))).status, 401);
    assert.equal((await send(signed(hours('rotate-bank'), first.privateKey))).status, 401);
    assert.equal((await app.call('/api/admin/partners/rotate-bank/keys', { method: 'POST', body: { publicKeyPem: third.publicKeyPem } })).status, 201);
    assert.equal((await send(signed(hours('rotate-bank'), third.privateKey))).status, 201);
  });

  test('each key change is in the audit log with the fingerprint and without key text', async () => {
    const events = app.db.prepare("SELECT event, details_json AS details FROM audit_log WHERE event LIKE 'partner.key_%'").all();
    assert.ok(events.some((entry) => entry.event === 'partner.key_added'));
    assert.ok(events.some((entry) => entry.event === 'partner.key_revoked'));
    assert.equal(JSON.stringify(events).includes('BEGIN PUBLIC KEY'), false);
    assert.ok(JSON.stringify(events).match(/[0-9a-f]{64}/));
  });
});
