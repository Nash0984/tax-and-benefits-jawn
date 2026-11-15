import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, createPublicKey, verify } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { verifyAuditLog } from '../src/audit/auditLog.js';
import { openDatabase } from '../src/database/openDatabase.js';
import { createApplicationConsentService } from '../src/applications/applicationConsent.js';
import { canonicalJson } from '../src/partners/canonicalJson.js';
import { checkAbawdRules } from '../src/partners/abawdRules.js';
import { hydrateSyntheticWorkflows } from '../src/seed/hydrateSyntheticWorkflows.js';
import { createApplicantAuth } from '../src/auth/applicantAuth.js';
import { createPersonAuth } from '../src/auth/personAuth.js';

const rules = checkAbawdRules(JSON.parse(readFileSync(resolve('rules/abawd/abawd-pl119-21.json'), 'utf8')));
const fixedClock = () => new Date('2026-11-13T12:00:00.000Z');

function consentServiceFor(db) {
  const noticeId = createHash('sha256').update('synthetic hydrator test notice').digest('hex');
  const currentNotice = () => ({ noticeId, text: 'Synthetic SNAP payroll consent for a test only.',
    providerId: null, providerName: null, modelId: null, rulesProviderId: null, rulesModelId: null });
  const loadApplication = (number) => db.prepare('SELECT * FROM cases WHERE application_number=?').get(String(number));
  const consent = createApplicationConsentService({ db, loadApplication, currentNotice,
    now: () => fixedClock().toISOString(), aiCallScope: null });
  return {
    getApplication: () => ({ incomeConsentNoticeIds: { synthetic_payroll: noticeId } }),
    grantIncomeConsent: consent.grantIncomeConsent,
  };
}

test('hydrator adds agency-scoped synthetic workflows, preserves records, and is idempotent', async (t) => {
  const directory = mkdtempSync(join(resolve('generated-artifacts'), 'hydrate-workflows-'));
  const db = openDatabase(':memory:');
  t.after(() => { db.close(); rmSync(directory, { recursive: true, force: true }); });
  db.prepare(`INSERT INTO cases(application_number,household_name,applied_on,due_on,household_size,reported_monthly_income,status,created_at)
    VALUES('4821','Existing client data','2026-11-01','2026-12-01',1,500,'awaiting_applicant','2026-11-01T00:00:00.000Z')`).run();
  const existing = db.prepare('SELECT * FROM cases WHERE application_number=?').get('4821');
  const services = { applications: consentServiceFor(db), applicantAuth: createApplicantAuth({ db, clock: fixedClock }),
    personAuth: createPersonAuth({ db, clock: fixedClock }) };
  const first = await hydrateSyntheticWorkflows({ db, agencyId: 'synthetic-demo', rules, directory, clock: fixedClock, services });
  assert.deepEqual(first.counts, { casesAdded: 3, incomeEvidenceAdded: 2, programCasesAdded: 0, partnerItemsAdded: 3, snapConsentsAdded: 1, pendingPartnerRecords: 1 });
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM cases').get().n, 4);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM cases WHERE is_synthetic=1").get().n, 3);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM cases WHERE status='awaiting_applicant'").get().n, 2);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM cases WHERE status='needs_confirmation'").get().n, 1);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM cases WHERE status='ready'").get().n, 1);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM income_verification_runs WHERE outcome='conflict'").get().n, 1);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM income_verification_runs WHERE outcome='verified'").get().n, 1);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM income_consents WHERE program='SNAP'").get().n, 1);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM program_cases WHERE program_code='MEDICAID'").get().n, 0);
  assert.equal(db.prepare('SELECT household_name,is_synthetic FROM cases WHERE application_number=?').get('4821').household_name, existing.household_name);
  assert.equal(db.prepare('SELECT is_synthetic FROM cases WHERE application_number=?').get('4821').is_synthetic, 0);
  assert.equal(verifyAuditLog(db).ok, true);

  const record = db.prepare('SELECT record_json,signature FROM partner_records WHERE record_id=?').get(first.identifiers.partnerRecordId);
  const privateKey = readFileSync(first.operatorCredentialPaths.partnerPrivateKey, 'utf8');
  const publicKeyPath = first.operatorCredentialPaths.partnerPublicKey;
  const publicPem = readFileSync(publicKeyPath, 'utf8');
  assert.equal(verify(null, Buffer.from(canonicalJson(JSON.parse(record.record_json))), createPublicKey(publicPem), Buffer.from(record.signature, 'base64')), true);
  assert.match(privateKey, /BEGIN PRIVATE KEY/);
  assert.equal(statSync(first.operatorCredentialPaths.partnerPrivateKey).mode & 0o777, 0o600);
  assert.equal(statSync(first.operatorCredentialPaths.applicantAndPersonCodes).mode & 0o777, 0o600);
  assert.equal(Object.values(first).some((value) => typeof value === 'string' && value.includes('BEGIN PRIVATE KEY')), false);
  const credentialSheet = JSON.parse(readFileSync(first.operatorCredentialPaths.applicantAndPersonCodes, 'utf8'));
  assert.equal(credentialSheet.applicants.length, 3);
  assert.equal(credentialSheet.people.length, 1);
  assert.doesNotMatch(JSON.stringify(first), /"code"\s*:/);

  const beforeAuditCount = db.prepare('SELECT COUNT(*) AS n FROM audit_log').get().n;
  const second = await hydrateSyntheticWorkflows({ db, agencyId: 'synthetic-demo', rules, directory, clock: fixedClock, services });
  assert.deepEqual(second.counts, { casesAdded: 0, incomeEvidenceAdded: 0, programCasesAdded: 0, partnerItemsAdded: 0, snapConsentsAdded: 0, pendingPartnerRecords: 1 });
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM cases').get().n, 4);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM audit_log').get().n, beforeAuditCount, 'valid existing operator credentials are preserved on replay');
  assert.equal(verifyAuditLog(db).ok, true);
});

test('separate agencies receive distinct people, cases, partners, and signed evidence', async (t) => {
  const directory = mkdtempSync(join(resolve('generated-artifacts'), 'hydrate-agencies-'));
  const directoryA = join(directory, 'synthetic-demo');
  const directoryB = join(directory, 'synthetic-alt');
  const dbA = openDatabase(':memory:');
  const dbB = openDatabase(':memory:');
  t.after(() => { dbA.close(); dbB.close(); rmSync(directory, { recursive: true, force: true }); });
  const a = await hydrateSyntheticWorkflows({ db: dbA, agencyId: 'synthetic-demo', rules, directory: directoryA, clock: fixedClock });
  const b = await hydrateSyntheticWorkflows({ db: dbB, agencyId: 'synthetic-alt', rules, directory: directoryB, clock: fixedClock });
  assert.notEqual(a.identifiers.partnerId, b.identifiers.partnerId);
  assert.notEqual(a.identifiers.partnerPersonId, b.identifiers.partnerPersonId);
  assert.notEqual(a.identifiers.cases['worker-ready'].applicationNumber, b.identifiers.cases['worker-ready'].applicationNumber);
  assert.equal(dbA.prepare('SELECT COUNT(*) AS n FROM partner_records WHERE review_status=?').get('pending').n, 1);
  assert.equal(dbB.prepare('SELECT COUNT(*) AS n FROM partner_records WHERE review_status=?').get('pending').n, 1);
  assert.equal(a.identifiers.programCase, null, 'Maryland has no matching current executable Medicaid package in the catalog.');
  assert.equal(b.counts.programCasesAdded, 1);
  assert.equal(b.identifiers.programCase.jurisdictionCode, 'pa');
  assert.match(b.identifiers.programCase.programCode.toLowerCase(), /medicaid/);
  assert.equal(b.identifiers.programCase.state, 'draft');
  assert.equal(dbB.prepare('SELECT COUNT(*) AS n FROM program_case_decisions WHERE case_id=?').get(b.identifiers.programCase.id).n, 0);
  assert.equal(dbB.prepare('SELECT COUNT(*) AS n FROM program_case_submissions WHERE case_id=?').get(b.identifiers.programCase.id).n, 0);
  const programCredentials = JSON.parse(readFileSync(b.operatorCredentialPaths.applicantAndPersonCodes, 'utf8'));
  assert.equal(programCredentials.programApplicants.length, 1);
  assert.equal(programCredentials.programApplicants[0].programCaseId, b.identifiers.programCase.id);
  const beforeProgramAudit = dbB.prepare('SELECT COUNT(*) AS n FROM audit_log').get().n;
  const beforeProgramCount = dbB.prepare('SELECT COUNT(*) AS n FROM program_cases').get().n;
  const replay = await hydrateSyntheticWorkflows({ db: dbB, agencyId: 'synthetic-alt', rules, directory: directoryB, clock: fixedClock });
  assert.equal(replay.counts.programCasesAdded, 0);
  assert.equal(dbB.prepare('SELECT COUNT(*) AS n FROM program_cases').get().n, beforeProgramCount);
  assert.equal(dbB.prepare('SELECT COUNT(*) AS n FROM audit_log').get().n, beforeProgramAudit);
  assert.equal(verifyAuditLog(dbA).ok, true);
  assert.equal(verifyAuditLog(dbB).ok, true);
});

test('hydrator fails closed in production', async () => {
  const db = openDatabase(':memory:');
  const before = process.env.NODE_ENV;
  process.env.NODE_ENV = 'production';
  try {
    await assert.rejects(hydrateSyntheticWorkflows({ db, agencyId: 'synthetic-demo', rules, directory: '/tmp' }), /disabled in production/);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM cases').get().n, 0);
  } finally {
    if (before === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = before;
    db.close();
  }
});
