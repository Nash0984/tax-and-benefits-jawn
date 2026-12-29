// The OpenAPI file is the open standard partners build against. These tests fail when the spec and the code drift apart.
import assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { after, before, describe, test } from 'node:test';
import { canonicalJson } from '../src/partners/canonicalJson.js';
import { startTestServer } from './helpers/startTestServer.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const read = (...parts) => readFileSync(new URL(parts.join('/'), `file://${root}`), 'utf8');
const spec = JSON.parse(read('spec', 'abawd-partner-api.openapi.json'));
const rules = JSON.parse(read('rules', 'abawd', 'abawd-pl119-21.json'));
const medicaidRules = JSON.parse(read('rules', 'medicaid', 'medicaid-community-engagement-pl119-21.json'));
const serviceSource = read('src', 'partners', 'partnerService.js');
const serverSource = [
  read('src', 'server', 'createServer.js'),
  read('src', 'server', 'httpHelpers.js'),
  read('src', 'server', 'routes', 'partnerAndRulesRoutes.js'),
].join('\n');
const schemas = spec.components.schemas;
const documentedCodes = schemas.Problem.properties.error.enum;

// Codes that only the staff, resident and admin routes throw. A partner never sees them, so the partner spec leaves them out.
const NOT_FOR_PARTNERS = new Set(['invalid_public_key', 'unknown_partner_type', 'partner_exists', 'record_not_found', 'note_required', 'already_reviewed',
  // Thrown only by the resident consent handoff route.
  'consent_not_found',
  // Thrown only by the staff routes that add and revoke a partner's signing keys.
  'key_exists', 'key_revoked', 'too_many_keys', 'key_not_found', 'key_already_revoked']);

function refsIn(value, found = []) {
  if (Array.isArray(value)) value.forEach((item) => refsIn(item, found));
  else if (value !== null && typeof value === 'object') {
    for (const [key, item] of Object.entries(value)) {
      if (key === '$ref') found.push(item);
      else refsIn(item, found);
    }
  }
  return found;
}

test('every $ref in the spec points at something that exists', () => {
  for (const ref of refsIn(spec)) {
    const target = ref.replace(/^#\//, '').split('/').reduce((node, part) => (node === undefined ? undefined : Object.entries(node).find(([key]) => key === part)?.[1]), spec);
    assert.notEqual(target, undefined, ref);
  }
});

test('the activity, exemption and hours limits in the spec match the rule file', () => {
  assert.deepEqual(schemas.Hours.properties.activity.enum, rules.hourActivities.map((a) => a.code));
  assert.deepEqual(schemas.Hours.properties.activityDescription.enum, rules.activityDescriptions.map((d) => d.code));
  assert.deepEqual(schemas.Exemption.properties.code.enum, rules.exemptions.map((e) => e.code));
  assert.equal(schemas.Hours.properties.hours.maximum, rules.maximumHoursInOneRecord);
});

test('the Medicaid activity, exemption and hours limits in the spec match the Medicaid rule file', () => {
  assert.deepEqual(schemas.MedicaidHours.properties.activity.enum, medicaidRules.partnerRecords.hourActivities.map((a) => a.code));
  assert.deepEqual(schemas.MedicaidHours.properties.activityDescription.enum, medicaidRules.partnerRecords.activityDescriptions.map((d) => d.code));
  assert.deepEqual(schemas.MedicaidExemption.properties.code.enum, medicaidRules.partnerRecords.exemptions.map((e) => e.code));
  assert.equal(schemas.MedicaidHours.properties.hours.maximum, medicaidRules.maximumHoursInOneMonth);
});

test('every error code a partner can get is documented, and every documented code exists in the code', () => {
  const thrown = [...serviceSource.matchAll(/reject\(\d{3}, '([a-z_]+)'/g)].map((m) => m[1]);
  const fromServer = [...serverSource.matchAll(/new AppError\(\d{3}, '([a-z_]+)'/g)].map((m) => m[1]);
  const inService = new Set([...thrown, ...[...serviceSource.matchAll(/new AppError\(\d{3}, '([a-z_]+)'/g)].map((m) => m[1])]);
  for (const code of inService) {
    if (NOT_FOR_PARTNERS.has(code)) continue;
    assert.ok(documentedCodes.includes(code), `"${code}" is thrown by the partner service but missing from the spec. Document it, or add it to NOT_FOR_PARTNERS if only staff routes throw it.`);
  }
  for (const code of documentedCodes) {
    assert.ok(inService.has(code) || fromServer.includes(code), `"${code}" is in the spec but nothing throws it`);
  }
});

test('the spec lists the statuses and headers the endpoint really uses', () => {
  const responses = spec.paths['/api/partner/records'].post.responses;
  for (const status of ['201', '400', '401', '403', '409', '413', '415', '422', '429']) assert.ok(status in responses, status);
  assert.ok(responses['429'].headers['Retry-After']);
  assert.equal(schemas.SignedRecord.properties.signature.contentEncoding, 'base64');
});

describe('the spec against a live server', () => {
  let app;
  const keys = generateKeyPairSync('ed25519');
  before(async () => {
    app = await startTestServer();
    await app.call('/api/admin/partners', { method: 'POST', body: { id: 'spec-partner', name: 'Spec Partner', partnerType: 'volunteer_site', publicKeyPem: keys.publicKey.export({ type: 'spki', format: 'pem' }) } });
    await app.call('/api/consents', { method: 'POST', body: { personId: 'person-1', partnerId: 'spec-partner' } });
  });
  after(() => app.close());

  const signed = (record) => ({ record, signature: sign(null, Buffer.from(canonicalJson(record), 'utf8'), keys.privateKey).toString('base64') });
  const base = { schemaVersion: '1.0', partnerId: 'spec-partner', personId: 'person-1', recordType: 'hours', issuedAt: '2026-11-01T12:00:00Z', hours: { month: '2026-10', activity: 'volunteer', hours: 82 } };

  test('an accepted record answers with exactly the documented fields, and it is pending', async () => {
    const result = await app.call('/api/partner/records', { method: 'POST', body: signed({ ...base, recordId: 'spec-rec-1' }) });
    assert.equal(result.status, 201);
    const documented = Object.keys(schemas.Accepted.properties);
    assert.deepEqual(Object.keys(result.json).sort(), documented.sort());
    assert.equal(result.json.accepted, true);
    assert.equal(result.json.reviewStatus, 'pending');
  });

  test('a refusal carries a documented code and a message', async () => {
    for (const [body, status, code] of [
      [signed({ ...base, recordId: 'spec-rec-1' }), 409, 'duplicate_record'],
      [signed({ ...base, recordId: 'spec-rec-2', schemaVersion: '2.0' }), 400, 'unsupported_version'],
      [{ record: { ...base, recordId: 'spec-rec-3' }, signature: 'AAAA' }, 401, 'bad_signature'],
      [signed({ ...base, recordId: 'spec-rec-4', personId: 'person-2' }), 403, 'no_consent'],
      [signed({ ...base, recordId: 'spec-rec-5', recordType: 'exemption', exemption: { code: 'veteran', startsOn: '2026-10-01', endsOn: '2026-12-31' }, hours: undefined }), 422, 'exemption_removed'],
      [signed({ ...base, recordId: 'spec-rec-6', issuedAt: '2026-10-01T12:00:00Z' }), 400, 'issued_too_old'],
    ]) {
      const result = await app.call('/api/partner/records', { method: 'POST', body });
      assert.equal(result.status, status, code);
      assert.equal(result.json.error, code);
      assert.ok(documentedCodes.includes(result.json.error));
      assert.equal(typeof result.json.message, 'string');
    }
  });

  test('the served spec is the file in the repo', async () => {
    const served = await app.call('/api/partner/spec', { anonymous: true });
    assert.deepEqual(served.json, spec);
  });
});
