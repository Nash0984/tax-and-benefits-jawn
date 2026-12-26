// Medicaid community engagement records sent through the signed partner channel (42 CFR 435.552 to 435.554).
// A Medicaid record never changes a SNAP month, and an agency that does not run Medicaid refuses Medicaid records.
import assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { after, before, describe, test } from 'node:test';
import { checkMedicaidCommunityEngagementRules, validateMedicaidCommunityEngagementRules } from '../src/calculation/checkMedicaidCommunityEngagement.js';
import { openDatabase } from '../src/database/openDatabase.js';
import { checkAbawdRules } from '../src/partners/abawdRules.js';
import { canonicalJson } from '../src/partners/canonicalJson.js';
import { createPartnerService } from '../src/partners/partnerService.js';
import { startTestServer } from './helpers/startTestServer.js';

const readJson = (path) => JSON.parse(readFileSync(new URL(`../${path}`, import.meta.url), 'utf8'));
const snapRules = checkAbawdRules(readJson('rules/abawd/abawd-pl119-21.json'));
const medicaidRules = checkMedicaidCommunityEngagementRules(readJson('rules/medicaid/medicaid-community-engagement-pl119-21.json'));
const clock = () => new Date('2027-03-10T12:00:00Z');

const keysFor = () => {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  return { publicKeyPem: publicKey.export({ type: 'spki', format: 'pem' }), privateKey };
};
const signed = (record, privateKey) => ({ record, signature: sign(null, Buffer.from(canonicalJson(record), 'utf8'), privateKey).toString('base64') });

let counter = 0;
const medicaidHours = (partnerId, month, activity, hours, issuedAt = '2027-03-10T12:00:00Z') => {
  counter += 1;
  return { schemaVersion: '1.0', recordId: `med-${counter}`, partnerId, personId: 'person-m1', program: 'medicaid', recordType: 'hours',
    issuedAt, hours: { month, activity, hours } };
};
const medicaidDates = (partnerId, code, startsOn, endsOn, issuedAt = '2027-03-10T12:00:00Z') => {
  counter += 1;
  return { schemaVersion: '1.0', recordId: `med-${counter}`, partnerId, personId: 'person-m1', program: 'medicaid', recordType: 'exemption',
    issuedAt, exemption: { code, startsOn, endsOn } };
};

describe('Medicaid partner records', () => {
  const db = openDatabase(':memory:');
  const service = createPartnerService({ db, rules: snapRules, clock, medicaidRules });
  const partners = {
    'employer-1': ['employer', keysFor()],
    'volunteer-1': ['volunteer_site', keysFor()],
    'college-1': ['training_provider', keysFor()],
    'tribe-1': ['tribal_office', keysFor()],
  };
  const keyOf = (id) => partners[id][1].privateKey;
  const accept = (record) => service.submitRecord(signed(record, keyOf(record.partnerId)));
  const approveAll = () => {
    for (const row of service.listRecords('pending').records) service.reviewRecord(row.partnerId, row.recordId, { decision: 'approve' }, 'Test Reviewer');
  };
  const refusal = (record) => {
    try {
      accept(record);
    } catch (error) {
      return error.code;
    }
    return 'accepted';
  };

  before(() => {
    for (const [id, [partnerType, keys]] of Object.entries(partners)) {
      service.registerPartner({ id, name: `Test ${id}`, partnerType, publicKeyPem: keys.publicKeyPem }, 'Test Admin');
      service.grantConsent({ personId: 'person-m1', partnerId: id }, 'Test Admin');
    }
  });

  test('every Medicaid code a partner may send is defined in the rule file with a 42 CFR 435.55x citation', () => {
    for (const item of [...medicaidRules.partnerRecords.hourActivities, ...medicaidRules.partnerRecords.exemptions]) {
      assert.match(item.citation, /42 CFR 435\.55[24]/, item.code);
      for (const type of item.partnerTypes) assert.ok(snapRules.partnerTypes.includes(type), `${item.code} uses ${type}`);
    }
  });

  test('a rule file whose partner exemption names an undefined code is refused', () => {
    const broken = structuredClone(medicaidRules);
    broken.partnerRecords.exemptions.push({ code: 'homeless', result: 'specified_excluded_individual', label: 'x', partnerTypes: ['case_manager'], citation: 'none' });
    assert.ok(validateMedicaidCommunityEngagementRules(broken).some((problem) => problem.includes('homeless')));
  });

  test('work and community service hours add up to the 80 hours in 42 CFR 435.552(a)(5)', () => {
    const work = accept(medicaidHours('employer-1', '2027-01', 'work', 50));
    assert.equal(work.reviewStatus, 'pending');
    assert.match(work.citation, /435\.552\(a\)\(1\)/);
    accept(medicaidHours('volunteer-1', '2027-01', 'community_service', 30));
    accept(medicaidHours('employer-1', '2027-02', 'work', 79));
    approveAll();
    const status = service.medicaidMonthlyStatus('person-m1', '2027-01', '2027-02');
    assert.deepEqual(status.months.map((month) => [month.month, month.status, month.hours]), [['2027-01', 'met', 80], ['2027-02', 'short', 79]]);
    assert.equal(status.shortMonths, 1);
  });

  test('a pending Medicaid record does not count until staff approve it', () => {
    accept(medicaidHours('employer-1', '2027-02', 'work', 10));
    const february = service.medicaidMonthlyStatus('person-m1', '2027-02', '2027-02').months[0];
    assert.equal(february.status, 'short');
    assert.equal(february.pendingRecords, 1);
    approveAll();
    assert.equal(service.medicaidMonthlyStatus('person-m1', '2027-02', '2027-02').months[0].status, 'met');
  });

  test('half-time enrollment meets the month and an Indian exclusion excludes it, each with its citation', () => {
    accept(medicaidDates('college-1', 'half_time_education', '2027-04-01', '2027-04-30'));
    accept(medicaidDates('tribe-1', 'indian', '2027-05-15', '2027-06-30'));
    approveAll();
    const months = service.medicaidMonthlyStatus('person-m1', '2027-04', '2027-06').months;
    assert.deepEqual(months.map((month) => month.status), ['met', 'excluded', 'excluded']);
    assert.match(months[0].exemptions[0].citation, /435\.552\(a\)\(4\)/);
    assert.match(months[1].exemptions[0].citation, /435\.554\(c\)\(2\)/);
  });

  test('a Medicaid record never changes a SNAP month', () => {
    const snap = service.monthlyStatus('person-m1', '2027-01', '2027-01').months[0];
    assert.equal(snap.status, 'short');
    assert.equal(snap.hours, 0);
  });

  test('SNAP codes are refused for Medicaid and the reverse, and partner types still apply', () => {
    assert.equal(refusal(medicaidHours('volunteer-1', '2027-03', 'volunteer', 20)), 'unknown_activity');
    assert.equal(refusal(medicaidDates('tribe-1', 'veteran', '2027-03-01', '2027-03-31')), 'unknown_exemption');
    assert.equal(refusal(medicaidHours('volunteer-1', '2027-03', 'work', 20)), 'not_allowed_for_partner_type');
    assert.equal(refusal({ ...medicaidHours('employer-1', '2027-03', 'work', 20), program: 'tanf' }), 'invalid_value');
  });

  test('a correction must stay in the same program', () => {
    const snapRecord = medicaidHours('employer-1', '2027-03', 'work', 40);
    delete snapRecord.program;
    accept(snapRecord);
    const correction = { ...medicaidHours('employer-1', '2027-03', 'work', 41), replaces: snapRecord.recordId };
    assert.equal(refusal(correction), 'cannot_replace');
  });

  test('the review queue and ledger name the program of each record', () => {
    const ledger = service.personLedger('person-m1');
    assert.ok(ledger.entries.some((entry) => entry.program === 'medicaid' && /435\.55/.test(entry.citation)));
    assert.ok(ledger.entries.some((entry) => entry.program === 'snap'));
    assert.equal(ledger.medicaidMonthlyStatus.program, 'medicaid');
  });

  test('a reviewer sees and decides only the programs they are assigned', () => {
    const pending = medicaidHours('employer-1', '2027-06', 'work', 12);
    accept(pending);
    const snapOnly = service.listRecords('all', ['snap']).records;
    assert.ok(snapOnly.length > 0 && snapOnly.every((row) => row.program === 'snap'));
    assert.ok(service.listRecords('pending', ['medicaid']).records.some((row) => row.recordId === pending.recordId));
    assert.throws(() => service.reviewRecord('employer-1', pending.recordId, { decision: 'approve' }, 'SNAP Reviewer', ['snap']), { code: 'record_not_found' });
    assert.equal(service.reviewRecord('employer-1', pending.recordId, { decision: 'approve' }, 'Medicaid Reviewer', ['medicaid']).reviewStatus, 'approved');
  });

  test('an agency without Medicaid refuses Medicaid records and the Medicaid status', () => {
    const snapOnly = createPartnerService({ db: openDatabase(':memory:'), rules: snapRules, clock });
    snapOnly.registerPartner({ id: 'employer-1', name: 'Test', partnerType: 'employer', publicKeyPem: partners['employer-1'][1].publicKeyPem }, 'Test Admin');
    assert.throws(() => snapOnly.submitRecord(signed(medicaidHours('employer-1', '2027-01', 'work', 80), keyOf('employer-1'))), { code: 'program_not_enabled' });
    assert.throws(() => snapOnly.medicaidMonthlyStatus('person-m1', '2027-01', '2027-01'), { code: 'program_not_enabled' });
  });

  after(() => db.close());
});

describe('Medicaid records on a server whose agency does not run Medicaid', () => {
  let app;
  const keys = keysFor();
  before(async () => {
    app = await startTestServer({ clock });
    await app.call('/api/admin/partners', { method: 'POST', body: { id: 'employer-9', name: 'Employer Nine', partnerType: 'employer', publicKeyPem: keys.publicKeyPem } });
    await app.call('/api/consents', { method: 'POST', body: { personId: 'person-m1', partnerId: 'employer-9' } });
  });
  after(() => app.close());

  test('the record is refused with program_not_enabled and the rules say Medicaid is off', async () => {
    const result = await app.call('/api/partner/records', { method: 'POST', body: signed(medicaidHours('employer-9', '2027-01', 'work', 80), keys.privateKey) });
    assert.equal(result.status, 403);
    assert.equal(result.json.error, 'program_not_enabled');
    const rules = await app.call('/api/partner/rules', { anonymous: true });
    assert.equal(rules.json.medicaid, null);
  });
});

describe('Medicaid partner records switched on per agency', () => {
  test('only the Pennsylvania demo names a Medicaid partner rule set, and a bad one is refused', async () => {
    const { createAgencyRuntime } = await import('../src/eligibility/agencyRuntime.js');
    const profiles = readJson('config/iee-agency-profiles.json').profiles;
    const runtime = readJson('config/agency-runtime.json');
    const configured = createAgencyRuntime({ profiles, runtime });
    assert.deepEqual(configured.agencies.filter((agency) => agency.medicaidPartnerRuleSetId).map((agency) => agency.agencyId), ['synthetic-alt']);
    const broken = structuredClone(runtime);
    broken.agencies[0].medicaidPartnerRuleSetId = 'not a rule set';
    assert.throws(() => createAgencyRuntime({ profiles, runtime: broken }), /Medicaid partner rule-set ID/);
  });

  test('the Pennsylvania demo publishes its Medicaid partner rules and the Maryland demo does not', async (t) => {
    const app = await startTestServer({ multiAgency: true, signedIn: false });
    t.after(() => app.close());
    const pennsylvania = await app.call('/api/partner/rules', { anonymous: true, headers: { host: 'pennsylvania-demo.localhost' } });
    assert.equal(pennsylvania.json.medicaid.ruleSetId, medicaidRules.id);
    assert.ok(pennsylvania.json.medicaid.activities.some((activity) => activity.code === 'community_service'));
    const maryland = await app.call('/api/partner/rules', { anonymous: true, headers: { host: 'maryland-demo.localhost' } });
    assert.equal(maryland.json.medicaid, null);
  });
});
