import assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import { canonicalJson } from '../src/partners/canonicalJson.js';
import { startTestServer } from './helpers/startTestServer.js';

function makePartnerKeys() {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  return { publicKeyPem: publicKey.export({ type: 'spki', format: 'pem' }), privateKey };
}

function signed(record, privateKey) {
  return { record, signature: sign(null, Buffer.from(canonicalJson(record), 'utf8'), privateKey).toString('base64') };
}

let counter = 0;

// Staff approve every pending record for these partners, as the review queue would.
async function approveAllPending(app) {
  const { json } = await app.call('/api/admin/partner-records?status=pending');
  for (const record of json.records) {
    const result = await app.call(`/api/admin/partner-records/${record.partnerId}/${record.recordId}/review`, { method: 'POST', body: { decision: 'approve' } });
    assert.equal(result.status, 200, result.text);
  }
}
function hoursRecord(partnerId, personId, month, hours, activity, extra = {}) {
  counter += 1;
  return {
    schemaVersion: '1.0',
    recordId: `rec-${counter}`,
    partnerId,
    personId,
    recordType: 'hours',
    issuedAt: '2026-11-01T12:00:00Z',
    hours: { month, activity, hours },
    ...extra,
  };
}

function exemptionRecord(partnerId, personId, code, startsOn, endsOn) {
  counter += 1;
  return {
    schemaVersion: '1.0',
    recordId: `rec-${counter}`,
    partnerId,
    personId,
    recordType: 'exemption',
    issuedAt: '2026-11-01T12:00:00Z',
    exemption: { code, startsOn, endsOn },
  };
}

test('canonical JSON sorts keys at every level', () => {
  assert.equal(canonicalJson({ b: 1, a: [{ d: 2, c: 3 }] }), '{"a":[{"c":3,"d":2}],"b":1}');
});

describe('ABAWD partner records API', () => {
  let app;
  const foodBank = makePartnerKeys();
  const clinic = makePartnerKeys();
  const stranger = makePartnerKeys();
  let foodBankConsent;

  before(async () => {
    app = await startTestServer();
    for (const [id, partnerType, keys] of [
      ['food-bank-1', 'volunteer_site', foodBank],
      ['clinic-1', 'medical_provider', clinic],
    ]) {
      const { status } = await app.call('/api/admin/partners', {
        method: 'POST',
        body: { id, name: `Test ${id}`, partnerType, publicKeyPem: keys.publicKeyPem },
      });
      assert.equal(status, 201);
    }
    for (const partnerId of ['food-bank-1', 'clinic-1']) {
      const result = await app.call('/api/consents', { method: 'POST', body: { personId: 'person-100', partnerId } });
      const { status } = result;
      assert.equal(status, 201);
      if (partnerId === 'food-bank-1') foodBankConsent = result.json;
    }
  });
  after(async () => {
    await app.close();
  });

  const send = (body) => app.call('/api/partner/records', { method: 'POST', body });

  test('the open spec is served', async () => {
    const { status, json } = await app.call('/api/partner/spec');
    assert.equal(status, 200);
    assert.equal(json.openapi, '3.1.0');
  });

  test('a signed volunteer hours record from an approved partner with consent is accepted', async () => {
    const { status, json } = await send(signed(hoursRecord('food-bank-1', 'person-100', '2026-09', 50, 'volunteer'), foodBank.privateKey));
    assert.equal(status, 201);
    assert.equal(json.accepted, true);
    assert.match(json.citation, /273\.24/);
  });

  test('a signed record can reference the matching active grant, but not another grant', async () => {
    assert.match(foodBankConsent.consentReference, /^[0-9a-f-]{36}$/i);
    const valid = signed(hoursRecord('food-bank-1', 'person-100', '2026-06', 48, 'volunteer', {
      consentReference: foodBankConsent.consentReference,
    }), foodBank.privateKey);
    assert.equal((await send(valid)).status, 201);
    const wrong = signed(hoursRecord('food-bank-1', 'person-100', '2026-06', 47, 'volunteer', {
      consentReference: '00000000-0000-4000-8000-000000000000',
    }), foodBank.privateKey);
    assert.equal((await send(wrong)).status, 403);
  });

  test('a record signed with the wrong key is refused', async () => {
    const { status, json } = await send(signed(hoursRecord('food-bank-1', 'person-100', '2026-09', 40, 'volunteer'), stranger.privateKey));
    assert.equal(status, 401);
    assert.equal(json.error, 'bad_signature');
  });

  test('changing a signed record after signing is refused', async () => {
    const body = signed(hoursRecord('food-bank-1', 'person-100', '2026-09', 10, 'volunteer'), foodBank.privateKey);
    body.record.hours.hours = 90;
    const { status, json } = await send(body);
    assert.equal(status, 401);
    assert.equal(json.error, 'bad_signature');
  });

  test('a partner cannot send a record type its partner type does not allow', async () => {
    const { status, json } = await send(signed(exemptionRecord('food-bank-1', 'person-100', 'medically_unfit', '2026-10-01', '2026-12-31'), foodBank.privateKey));
    assert.equal(status, 403);
    assert.equal(json.error, 'not_allowed_for_partner_type');
  });

  test('a record for a person who gave no consent is refused', async () => {
    const { status, json } = await send(signed(hoursRecord('food-bank-1', 'person-200', '2026-09', 80, 'volunteer'), foodBank.privateKey));
    assert.equal(status, 403);
    assert.equal(json.error, 'no_consent');
  });

  test('an exemption removed by Public Law 119-21 is refused with the reason', async () => {
    const { status, json } = await send(signed(exemptionRecord('clinic-1', 'person-100', 'veteran', '2026-10-01', '2026-12-31'), clinic.privateKey));
    assert.equal(status, 422);
    assert.equal(json.error, 'exemption_removed');
  });

  test('the same recordId cannot be sent twice', async () => {
    const body = signed(hoursRecord('food-bank-1', 'person-100', '2026-08', 30, 'volunteer'), foodBank.privateKey);
    assert.equal((await send(body)).status, 201);
    const again = await send(body);
    assert.equal(again.status, 409);
    assert.equal(again.json.error, 'duplicate_record');
  });

  test('a correction replaces the earlier record in the monthly status', async () => {
    const first = hoursRecord('food-bank-1', 'person-100', '2026-07', 20, 'volunteer');
    assert.equal((await send(signed(first, foodBank.privateKey))).status, 201);
    const fix = hoursRecord('food-bank-1', 'person-100', '2026-07', 85, 'volunteer', { replaces: first.recordId });
    assert.equal((await send(signed(fix, foodBank.privateKey))).status, 201);
    await approveAllPending(app);
    const { json } = await app.call('/api/abawd/people/person-100/months?from=2026-07&to=2026-07');
    assert.equal(json.months[0].hours, 85);
    assert.equal(json.months[0].status, 'met');
  });

  test('monthly status combines hours from several partners and applies exemptions', async () => {
    assert.equal((await send(signed(hoursRecord('food-bank-1', 'person-100', '2026-09', 35, 'volunteer'), foodBank.privateKey))).status, 201);
    assert.equal(
      (await send(signed(exemptionRecord('clinic-1', 'person-100', 'medically_unfit', '2026-10-15', '2026-11-30'), clinic.privateKey))).status,
      201,
    );
    await approveAllPending(app);
    const { status, json } = await app.call('/api/abawd/people/person-100/months?from=2026-08&to=2026-11');
    assert.equal(status, 200);
    const byMonth = Object.fromEntries(json.months.map((item) => [item.month, item]));
    assert.equal(byMonth['2026-08'].status, 'short'); // 30 hours
    assert.equal(byMonth['2026-09'].status, 'met'); // 50 + 35 hours
    assert.equal(byMonth['2026-09'].hours, 85);
    assert.equal(byMonth['2026-10'].status, 'exempt');
    assert.equal(byMonth['2026-10'].exemptions[0].code, 'medically_unfit');
    assert.equal(byMonth['2026-11'].status, 'exempt');
    assert.equal(json.shortMonths, 1);
  });

  test('revoked consent stops new records', async () => {
    assert.equal((await app.call('/api/consents/revoke', { method: 'POST', body: { personId: 'person-100', partnerId: 'clinic-1' } })).status, 200);
    const { status, json } = await send(signed(exemptionRecord('clinic-1', 'person-100', 'pregnant', '2026-12-01', '2027-03-31'), clinic.privateKey));
    assert.equal(status, 403);
    assert.equal(json.error, 'no_consent');
  });

  test('a suspended partner cannot send records', async () => {
    assert.equal((await app.call('/api/admin/partners/food-bank-1/status', { method: 'POST', body: { status: 'suspended' } })).status, 200);
    const { status, json } = await send(signed(hoursRecord('food-bank-1', 'person-100', '2026-10', 10, 'volunteer'), foodBank.privateKey));
    assert.equal(status, 403);
    assert.equal(json.error, 'partner_suspended');
    await app.call('/api/admin/partners/food-bank-1/status', { method: 'POST', body: { status: 'approved' } });
  });

  test('only Ed25519 partner keys are accepted', async () => {
    const { publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
    const { status, json } = await app.call('/api/admin/partners', {
      method: 'POST',
      body: { id: 'rsa-partner', name: 'RSA', partnerType: 'employer', publicKeyPem: publicKey.export({ type: 'spki', format: 'pem' }) },
    });
    assert.equal(status, 400);
    assert.equal(json.error, 'invalid_public_key');
  });

  test('every accepted and refused record is in the audit chain, and the chain is intact', async () => {
    const events = app.db.prepare("SELECT event FROM audit_log WHERE event LIKE 'partner.record_%'").all().map((row) => row.event);
    assert.ok(events.includes('partner.record_accepted'));
    assert.ok(events.includes('partner.record_rejected'));
    const { json } = await app.call('/api/audit/verify');
    assert.equal(json.ok, true);
  });
});
