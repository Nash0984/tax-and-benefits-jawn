import assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { after, before, describe, test } from 'node:test';
import { verifyAuditLog } from '../src/audit/auditLog.js';
import { openDatabase } from '../src/database/openDatabase.js';
import { canonicalJson } from '../src/partners/canonicalJson.js';
import { verifySignedAgencyPartnerReport } from '../src/partners/partnerAgencyReport.js';
import { buildRecord, readSheet, rowProblems } from '../public/partnerImport.js';
import { startTestServer, TEST_PASSWORD } from './helpers/startTestServer.js';

const PA_HOST = 'pennsylvania-demo.localhost';
const CLOCK = () => new Date('2027-02-10T12:00:00Z');

function generatePartnerKey() {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  return {
    publicKeyPem: publicKey.export({ type: 'spki', format: 'pem' }),
    privateKey,
  };
}

function signRecord(record, privateKey) {
  return {
    record,
    signature: sign(null, Buffer.from(canonicalJson(record), 'utf8'), privateKey).toString('base64'),
  };
}

describe('CMS 91 FR 33400 partner evidence upgrades', () => {
  let app;
  let staffCookie;
  let partnerKeys;
  let rotatedKeys;
  let consentReference;
  const paHeaders = { host: PA_HOST };

  before(async () => {
    app = await startTestServer({ multiAgency: true, signedIn: false, clock: CLOCK });
    staffCookie = (await app.signIn('tester', TEST_PASSWORD, PA_HOST)).cookie;
    partnerKeys = generatePartnerKey();
    rotatedKeys = generatePartnerKey();
  });

  after(() => app.close());

  test('rules endpoint publishes controlled activityDescriptions for SNAP and Medicaid', async () => {
    const response = await app.call('/api/partner/rules', { anonymous: true, headers: paHeaders });
    assert.equal(response.status, 200);
    assert.ok(Array.isArray(response.json.activityDescriptions));
    assert.equal(response.json.activityDescriptions.length, 10);
    assert.ok(response.json.activityDescriptions.some((item) => item.code === 'food_distribution'));
    assert.ok(Array.isArray(response.json.medicaid.activityDescriptions));
    assert.equal(response.json.medicaid.activityDescriptions.length, 10);
  });

  test('partner registration and PUT /api/admin/partners/:id/contact validate and audit contact info', async () => {
    const bad = await app.call('/api/admin/partners', {
      method: 'POST',
      headers: paHeaders,
      as: staffCookie,
      body: {
        id: 'pantry-bad',
        name: 'Bad Contact Pantry',
        partnerType: 'volunteer_site',
        publicKeyPem: partnerKeys.publicKeyPem,
        contactEmail: 'not-an-email',
      },
    });
    assert.equal(bad.status, 400);
    assert.equal(bad.json.error, 'invalid_value');

    const created = await app.call('/api/admin/partners', {
      method: 'POST',
      headers: paHeaders,
      as: staffCookie,
      body: {
        id: 'pantry-cms',
        name: 'Civic Food Pantry',
        partnerType: 'volunteer_site',
        publicKeyPem: partnerKeys.publicKeyPem,
      },
    });
    assert.equal(created.status, 201);
    assert.equal(created.json.address, null);
    assert.equal(created.json.pointOfContact, null);

    const updated = await app.call('/api/admin/partners/pantry-cms/contact', {
      method: 'PUT',
      headers: paHeaders,
      as: staffCookie,
      body: {
        address: '100 Market St, Harrisburg, PA 17101',
        contactName: 'Alex Coordinator',
        contactEmail: 'coordinator@civicpantry.example',
        contactPhone: '717-555-0142',
      },
    });
    assert.equal(updated.status, 200);
    assert.equal(updated.json.address, '100 Market St, Harrisburg, PA 17101');
    assert.deepEqual(updated.json.pointOfContact, {
      name: 'Alex Coordinator',
      email: 'coordinator@civicpantry.example',
      phone: '717-555-0142',
    });

    const paDb = app.agencyDbs.get('synthetic-alt');
    const event = paDb.prepare("SELECT details_json FROM audit_log WHERE event = 'partner.contact_updated'").get();
    assert.ok(event);
    assert.equal(JSON.parse(event.details_json).hasAddress, true);
    assert.equal(JSON.parse(event.details_json).hasPointOfContact, true);
    assert.equal(verifyAuditLog(paDb).ok, true);
  });

  test('resident handoff packet returns active consent reference and refuses missing consent', async () => {
    const person = await app.personSession('person-cms-1', PA_HOST);
    const missing = await app.call('/api/person/consents/pantry-cms/handoff', {
      headers: paHeaders,
      as: person.cookie,
    });
    assert.equal(missing.status, 404);
    assert.equal(missing.json.error, 'consent_not_found');

    const granted = await app.call('/api/person/consents', {
      method: 'POST',
      headers: paHeaders,
      as: person.cookie,
      body: { partnerId: 'pantry-cms' },
    });
    assert.equal(granted.status, 201);
    consentReference = granted.json.consentReference;

    const handoff = await app.call('/api/person/consents/pantry-cms/handoff', {
      headers: paHeaders,
      as: person.cookie,
    });
    assert.equal(handoff.status, 200);
    assert.equal(handoff.json.personId, 'person-cms-1');
    assert.equal(handoff.json.partnerId, 'pantry-cms');
    assert.equal(handoff.json.partnerName, 'Civic Food Pantry');
    assert.equal(handoff.json.consentReference, consentReference);
    assert.equal(handoff.json.agencyId, 'synthetic-alt');
  });

  test('controlled activityDescription accepts valid enum codes and rejects free text', async () => {
    const invalid = await app.call('/api/partner/records', {
      method: 'POST',
      headers: paHeaders,
      body: signRecord({
        schemaVersion: '1.0',
        recordId: 'rec-free-text',
        partnerId: 'pantry-cms',
        personId: 'person-cms-1',
        consentReference,
        program: 'medicaid',
        recordType: 'hours',
        issuedAt: '2027-02-10T11:00:00Z',
        hours: {
          month: '2027-01',
          activity: 'community_service',
          activityDescription: 'Helped at clinic with chronic asthma intake',
          hours: 40,
        },
      }, partnerKeys.privateKey),
    });
    assert.equal(invalid.status, 400);
    assert.equal(invalid.json.error, 'unknown_activity_description');

    const acceptedMedicaid = await app.call('/api/partner/records', {
      method: 'POST',
      headers: paHeaders,
      body: signRecord({
        schemaVersion: '1.0',
        recordId: 'rec-med-complete',
        partnerId: 'pantry-cms',
        personId: 'person-cms-1',
        consentReference,
        program: 'medicaid',
        recordType: 'hours',
        issuedAt: '2027-02-10T11:00:00Z',
        hours: {
          month: '2027-01',
          activity: 'community_service',
          activityDescription: 'food_distribution',
          hours: 82,
        },
      }, partnerKeys.privateKey),
    });
    assert.equal(acceptedMedicaid.status, 201);

    const acceptedSnap = await app.call('/api/partner/records', {
      method: 'POST',
      headers: paHeaders,
      body: signRecord({
        schemaVersion: '1.0',
        recordId: 'rec-snap-desc',
        partnerId: 'pantry-cms',
        personId: 'person-cms-1',
        consentReference,
        recordType: 'hours',
        issuedAt: '2027-02-10T11:00:00Z',
        hours: {
          month: '2027-01',
          activity: 'volunteer',
          activityDescription: 'food_distribution',
          hours: 80,
        },
      }, partnerKeys.privateKey),
    });
    assert.equal(acceptedSnap.status, 201);

    // Rotate key after submission so the signed report verifies against the historical partner key.
    const added = await app.call('/api/admin/partners/pantry-cms/keys', {
      method: 'POST',
      headers: paHeaders,
      as: staffCookie,
      body: { publicKeyPem: rotatedKeys.publicKeyPem },
    });
    assert.equal(added.status, 201);

    for (const recordId of ['rec-med-complete', 'rec-snap-desc']) {
      const reviewed = await app.call(`/api/admin/partner-records/pantry-cms/${recordId}/review`, {
        method: 'POST',
        headers: paHeaders,
        as: staffCookie,
        body: { decision: 'approve' },
      });
      assert.equal(reviewed.status, 200);
    }

    // Add a second Medicaid partner missing contact info and activity description to verify CMS 91 FR 33400 flagging.
    const bareKeys = generatePartnerKey();
    await app.call('/api/admin/partners', {
      method: 'POST',
      headers: paHeaders,
      as: staffCookie,
      body: {
        id: 'pantry-bare',
        name: 'Bare Pantry',
        partnerType: 'volunteer_site',
        publicKeyPem: bareKeys.publicKeyPem,
      },
    });
    await app.call('/api/consents', {
      method: 'POST',
      headers: paHeaders,
      as: staffCookie,
      body: { personId: 'person-cms-1', partnerId: 'pantry-bare' },
    });
    await app.call('/api/partner/records', {
      method: 'POST',
      headers: paHeaders,
      body: signRecord({
        schemaVersion: '1.0',
        recordId: 'rec-med-incomplete',
        partnerId: 'pantry-bare',
        personId: 'person-cms-1',
        program: 'medicaid',
        recordType: 'hours',
        issuedAt: '2027-02-10T11:00:00Z',
        hours: {
          month: '2027-01',
          activity: 'community_service',
          hours: 10,
        },
      }, bareKeys.privateKey),
    });
    await app.call('/api/admin/partner-records/pantry-bare/rec-med-incomplete/review', {
      method: 'POST',
      headers: paHeaders,
      as: staffCookie,
      body: { decision: 'approve' },
    });

    const ledger = await app.call('/api/admin/people/person-cms-1/ledger', {
      headers: paHeaders,
      as: staffCookie,
    });
    assert.equal(ledger.status, 200);
    const completeEntry = ledger.json.entries.find((item) => item.recordId === 'rec-med-complete');
    const incompleteEntry = ledger.json.entries.find((item) => item.recordId === 'rec-med-incomplete');
    assert.deepEqual(completeEntry.cmsAuditMissing, []);
    assert.equal(completeEntry.consentReference, consentReference);
    assert.equal(completeEntry.detail.activityDescription, 'food_distribution');
    assert.equal(completeEntry.flags.length, 0);
    assert.deepEqual(incompleteEntry.cmsAuditMissing, ['partner_address', 'partner_point_of_contact', 'activity_description']);
    assert.ok(incompleteEntry.flags.some((flag) => flag.includes('CMS 91 FR 33400')));
  });

  test('signed agency determination support report verifies signatures and detects tampering', async () => {
    const response = await app.call('/api/admin/people/person-cms-1/partner-report', {
      method: 'POST',
      headers: paHeaders,
      as: staffCookie,
      body: { program: 'medicaid', from: '2027-01', to: '2027-01' },
    });
    assert.equal(response.status, 200);
    const envelope = response.json;
    assert.equal(envelope.report.program, 'medicaid');
    assert.equal(envelope.report.approvedRecords.length, 2);
    assert.deepEqual(envelope.report.cmsAuditSummary, { completeRecords: 1, incompleteRecords: 1 });
    assert.deepEqual(verifySignedAgencyPartnerReport(envelope), {
      ok: true,
      keyFingerprint: envelope.keyFingerprint,
      recordCount: 2,
    });

    const tamperedAgency = structuredClone(envelope);
    tamperedAgency.report.monthlySummary.months[0].hours = 999;
    assert.equal(verifySignedAgencyPartnerReport(tamperedAgency).ok, false);
    assert.equal(verifySignedAgencyPartnerReport(tamperedAgency).reason, 'bad_agency_signature');

    const tamperedRecord = structuredClone(envelope);
    tamperedRecord.report.approvedRecords[0].record.hours.hours = 700;
    assert.equal(verifySignedAgencyPartnerReport(tamperedRecord).ok, false);

    const paDb = app.agencyDbs.get('synthetic-alt');
    const event = paDb.prepare("SELECT details_json FROM audit_log WHERE event = 'partner.signed_report_issued'").get();
    assert.ok(event);
    assert.equal(JSON.parse(event.details_json).recordCount, 2);
    assert.equal(verifyAuditLog(paDb).ok, true);
  });
});

test('partner CSV helpers handle optional activityDescription and consentReference columns', () => {
  const rows = readSheet(
    'personId,month,activity,hours,activityDescription,consentReference\n'
      + 'person-1,2027-01,volunteer,80,food_distribution,11111111-1111-4111-8111-111111111111\n',
  );
  assert.deepEqual(rows, [{
    line: 2,
    personId: 'person-1',
    month: '2027-01',
    activity: 'volunteer',
    hours: '80',
    activityDescription: 'food_distribution',
    consentReference: '11111111-1111-4111-8111-111111111111',
  }]);
  assert.deepEqual(rowProblems(rows[0], {
    activities: ['volunteer'],
    activityDescriptions: ['food_distribution'],
    maximumHours: 744,
  }), []);
  assert.equal(rowProblems({ ...rows[0], activityDescription: 'free_text' }, {
    activities: ['volunteer'],
    activityDescriptions: ['food_distribution'],
    maximumHours: 744,
  }).length, 1);

  const built = buildRecord({
    partnerId: 'pantry-1',
    row: rows[0],
    recordId: 'imp-1-r2',
    issuedAt: '2027-02-10T12:00:00Z',
    program: 'medicaid',
  });
  assert.equal(built.program, 'medicaid');
  assert.equal(built.consentReference, '11111111-1111-4111-8111-111111111111');
  assert.equal(built.hours.activityDescription, 'food_distribution');
});

test('legacy SQLite migration upgrades partners and partner_records with CMS evidence columns', () => {
  const dir = mkdtempSync(join(tmpdir(), 'cms-partner-migration-'));
  const dbPath = join(dir, 'legacy.db');
  try {
    const legacy = new DatabaseSync(dbPath);
    legacy.exec(`
      CREATE TABLE partners (id TEXT PRIMARY KEY, name TEXT NOT NULL, partner_type TEXT NOT NULL, public_key_pem TEXT NOT NULL, status TEXT NOT NULL, registered_at TEXT NOT NULL);
      CREATE TABLE partner_records (id INTEGER PRIMARY KEY AUTOINCREMENT, partner_id TEXT NOT NULL, record_id TEXT NOT NULL, person_id TEXT NOT NULL,
        record_type TEXT NOT NULL, month TEXT, activity TEXT, hours INTEGER, exemption_code TEXT, starts_on TEXT, ends_on TEXT,
        issued_at TEXT NOT NULL, received_at TEXT NOT NULL, record_json TEXT NOT NULL, signature TEXT NOT NULL, replaces_record_id TEXT, superseded_by TEXT,
        UNIQUE (partner_id, record_id));
      INSERT INTO partners VALUES ('legacy-p', 'Legacy Pantry', 'volunteer_site', 'pem', 'approved', '2026-01-01T00:00:00Z');
    `);
    legacy.close();
    const migrated = openDatabase(dbPath);
    const partnerCols = new Set(migrated.prepare('PRAGMA table_info(partners)').all().map((c) => c.name));
    const recordCols = new Set(migrated.prepare('PRAGMA table_info(partner_records)').all().map((c) => c.name));
    assert.ok(partnerCols.has('address') && partnerCols.has('contact_name') && partnerCols.has('contact_email') && partnerCols.has('contact_phone'));
    assert.ok(recordCols.has('activity_description') && recordCols.has('consent_reference'));
    migrated.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
