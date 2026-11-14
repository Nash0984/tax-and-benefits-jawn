import { generateKeyPairSync, sign } from 'node:crypto';
import assert from 'node:assert/strict';
import { canonicalJson } from '../../src/partners/canonicalJson.js';

export async function seedPartnerEvaluation(app) {
  const keys = generateKeyPairSync('ed25519');
  const publicKeyPem = keys.publicKey.export({ type: 'spki', format: 'pem' });
  const partnerId = 'synthetic-evidence-site';
  const personId = 'synthetic-evidence-person';
  const result = await app.call('/api/admin/partners', { method: 'POST',
    body: { id: partnerId, name: 'Synthetic Community Site', partnerType: 'volunteer_site', publicKeyPem } });
  assert.equal(result.status, 201, result.text);
  assert.equal((await app.call('/api/consents', { method: 'POST', body: { personId, partnerId } })).status, 201);
  async function submit(recordId, amount, extra = {}) {
    const record = { schemaVersion: '1.0', recordId, partnerId, personId, recordType: 'hours',
      issuedAt: '2026-11-01T12:00:00Z', hours: { month: '2026-11', activity: 'volunteer', hours: amount }, ...extra };
    const signature = sign(null, Buffer.from(canonicalJson(record)), keys.privateKey).toString('base64');
    const response = await app.call('/api/partner/records', { method: 'POST', body: { record, signature } });
    assert.equal(response.status, 201, response.text);
    return response.json;
  }
  const approve = (recordId) => app.call(`/api/admin/partner-records/${partnerId}/${recordId}/review`, {
    method: 'POST', body: { decision: 'approve', note: 'Checked synthetic source evidence.' },
  });
  return { partnerId, personId, submit, approve, path: `/api/admin/people/${personId}/rules-evaluations` };
}
