// Partner-reported hours and exemptions are judged month by month under the rule file in force on the month's first
// day, the same dated selection the abawd_status tool uses: Pub. L. 119-21 from 2025-07-04, the Fiscal Responsibility
// Act rules from 2023-09-01 to 2025-07-03, and no rule file (unknown) before 2023-09-01.
import assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import { canonicalJson } from '../src/partners/canonicalJson.js';
import { startTestServer } from './helpers/startTestServer.js';

const PERSON = 'person-dated-1';
let counter = 0;

describe('partner monthly status uses the rule file in force each month', () => {
  let app;
  const partners = {};

  async function send(partnerId, body) {
    counter += 1;
    const record = { schemaVersion: '1.0', recordId: `dated-${counter}`, partnerId, personId: PERSON, issuedAt: '2026-11-01T12:00:00Z', ...body };
    const signature = sign(null, Buffer.from(canonicalJson(record), 'utf8'), partners[partnerId].privateKey).toString('base64');
    const reply = await app.call('/api/partner/records', { method: 'POST', body: { record, signature } });
    assert.equal(reply.status, 201, reply.text);
  }
  const hours = (month, amount) => send('dated-food-bank', { recordType: 'hours', hours: { month, activity: 'volunteer', hours: amount } });
  const exemption = (partnerId, code, startsOn, endsOn) => send(partnerId, { recordType: 'exemption', exemption: { code, startsOn, endsOn } });
  async function approveAll() {
    const { json } = await app.call('/api/admin/partner-records?status=pending');
    for (const record of json.records) {
      const result = await app.call(`/api/admin/partner-records/${record.partnerId}/${record.recordId}/review`, { method: 'POST', body: { decision: 'approve' } });
      assert.equal(result.status, 200, result.text);
    }
  }
  const months = async (from, to) => (await app.call(`/api/abawd/people/${PERSON}/months?from=${from}&to=${to}`)).json;

  before(async () => {
    app = await startTestServer();
    for (const [id, partnerType] of [['dated-food-bank', 'volunteer_site'], ['dated-tribal-office', 'tribal_office'], ['dated-clinic', 'medical_provider']]) {
      const { publicKey, privateKey } = generateKeyPairSync('ed25519');
      partners[id] = { privateKey };
      const created = await app.call('/api/admin/partners', { method: 'POST', body: { id, name: `Test ${id}`, partnerType, publicKeyPem: publicKey.export({ type: 'spki', format: 'pem' }) } });
      assert.equal(created.status, 201, created.text);
      assert.equal((await app.call('/api/consents', { method: 'POST', body: { personId: PERSON, partnerId: id } })).status, 201);
    }
    await hours('2023-08', 90);
    await hours('2023-09', 90);
    await hours('2024-05', 10);
    await hours('2025-07', 10);
    await hours('2025-08', 10);
    await exemption('dated-tribal-office', 'indian', '2024-05-01', '2025-08-31');
    await exemption('dated-clinic', 'medically_unfit', '2024-01-01', '2024-01-31');
    await approveAll();
  });
  after(async () => { await app.close(); });

  test('a month before 2023-09-01 has no rule file and is unknown', async () => {
    const data = await months('2023-08', '2023-09');
    assert.deepEqual(data.months.map((m) => [m.month, m.status, m.ruleSetId]), [
      ['2023-08', 'unknown', null],
      ['2023-09', 'met', 'abawd-pl118-5'],
    ]);
    assert.match(data.months[0].reason, /No rule file here covers 2023-08/);
    assert.equal(data.months[0].hours, 90, 'the approved hours are still shown');
    assert.equal(data.unknownMonths, 1);
    assert.equal(data.shortMonths, 0);
  });

  test('the 2025 law applies only from 2025-07-04; earlier months use the Fiscal Responsibility Act rules', async () => {
    const data = await months('2024-05', '2025-08');
    const byMonth = Object.fromEntries(data.months.map((m) => [m.month, m]));
    assert.equal(byMonth['2024-05'].ruleSetId, 'abawd-pl118-5');
    assert.equal(byMonth['2024-05'].status, 'short', 'the Indian exemption was not in force before Pub. L. 119-21');
    assert.deepEqual(byMonth['2024-05'].notInForce, ['indian']);
    assert.equal(byMonth['2025-07'].ruleSetId, 'abawd-pl118-5', 'July 2025 uses the rules in force on its first day');
    assert.equal(byMonth['2025-07'].status, 'short');
    assert.equal(byMonth['2025-08'].ruleSetId, 'abawd-pl119-21');
    assert.equal(byMonth['2025-08'].status, 'exempt');
    assert.equal(byMonth['2025-08'].exemptions[0].code, 'indian');
  });

  test('an exemption in force under the earlier rules still exempts that month', async () => {
    const data = await months('2024-01', '2024-01');
    assert.equal(data.months[0].status, 'exempt');
    assert.equal(data.months[0].ruleSetId, 'abawd-pl118-5');
    assert.match(data.months[0].exemptions[0].citation, /CFR|U\.S\.C\./);
  });

  test('the person ledger carries the same dated statuses', async () => {
    const ledger = await app.call(`/api/admin/people/${PERSON}/ledger`);
    assert.equal(ledger.status, 200, ledger.text);
    const august = ledger.json.monthlyStatus.months.find((m) => m.month === '2023-08');
    assert.equal(august.status, 'unknown');
  });

  test('a formal evaluation of July 2025 is refused: the current law was not in force on its first day', async () => {
    const reply = await app.call(`/api/admin/people/${PERSON}/rules-evaluations`, { method: 'POST', body: { month: '2025-07' } });
    assert.equal(reply.status, 409, reply.text);
    assert.equal(reply.json.error, 'partner_policy_outside_period');
    assert.match(reply.json.message, /current rule file, in force from 2025-07-04/);
  });

  test('an approved exemption whose code the rule file does not list is ignored, and a formal evaluation is refused', async () => {
    await exemption('dated-clinic', 'medically_unfit', '2026-03-01', '2026-03-31');
    await approveAll();
    const recordId = `dated-${counter}`;
    // A record stored under an older rule file can carry a code the current file removed.
    app.db.prepare("UPDATE partner_records SET exemption_code = 'veteran' WHERE record_id = ?").run(recordId);
    const data = await months('2026-03', '2026-03');
    assert.equal(data.months[0].status, 'short');
    assert.deepEqual(data.months[0].notInForce, ['veteran']);
    const reply = await app.call(`/api/admin/people/${PERSON}/rules-evaluations`, { method: 'POST', body: { month: '2026-03' } });
    assert.equal(reply.status, 409, reply.text);
    assert.equal(reply.json.error, 'partner_exemption_not_in_force');
  });
});
