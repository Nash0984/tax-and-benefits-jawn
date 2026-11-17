import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { openDatabase } from '../src/database/openDatabase.js';
import { seedSampleCases } from '../src/seed/seedSampleCases.js';
import { verifyAuditLog } from '../src/audit/auditLog.js';
import { agencyDataDirectory } from '../src/tenancy/agencyStorage.js';
import { createAgencyBackup, restoreAgencyBackup } from '../src/tenancy/agencyRecovery.js';

const alphaId = 'recovery-alpha';
const betaId = 'recovery-beta';
const legacyDataAgencyId = alphaId;
const alphaUpload = '0123456789abcdef-0123456789ab.pdf';
const betaUpload = 'fedcba9876543210-ba9876543210.png';

function createAgency(dataDirectory, agencyId, householdName, uploadName, uploadText) {
  const directory = agencyDataDirectory(dataDirectory, agencyId, legacyDataAgencyId);
  mkdirSync(join(directory, 'uploads'), { recursive: true });
  const db = openDatabase(join(directory, 'app.db'));
  seedSampleCases(db, [{
    applicationNumber: agencyId === alphaId ? '6101' : '7202',
    householdName,
    appliedOn: '2026-11-01',
    householdSize: 1,
    reportedMonthlyIncome: 1000,
  }], { clock: () => new Date('2026-11-10T12:00:00.000Z') });
  db.close();
  writeFileSync(join(directory, 'uploads', uploadName), uploadText);
  return directory;
}

function caseNames(databasePath) {
  const db = openDatabase(databasePath);
  try {
    return db.prepare('SELECT household_name FROM cases ORDER BY id').all().map((row) => row.household_name);
  } finally {
    db.close();
  }
}

function sha256(path) {
  return createHash('sha256').update(readFileSync(path)).digest('hex');
}

test('agency recovery restores one agency database and uploads without changing another', (t) => {
  const workspace = mkdtempSync(join(tmpdir(), 'agency-recovery-test-'));
  const dataDirectory = join(workspace, 'data');
  const backupDirectory = join(workspace, 'alpha-backup');
  mkdirSync(dataDirectory);
  const alphaDirectory = createAgency(dataDirectory, alphaId, 'Fictional Alpha Household', alphaUpload, 'Alpha fictional upload');
  const betaDirectory = createAgency(dataDirectory, betaId, 'Fictional Beta Household', betaUpload, 'Beta fictional upload');
  t.after(() => {
    rmSync(workspace, { recursive: true, force: true });
  });

  const backupResult = createAgencyBackup({
    dataDirectory,
    agencyId: alphaId,
    legacyDataAgencyId,
    backupDirectory,
  });
  assert.equal(backupResult.fileCount, 2);
  assert.equal(caseNames(join(alphaDirectory, 'app.db'))[0], 'Fictional Alpha Household');

  const changedDb = openDatabase(join(alphaDirectory, 'app.db'));
  changedDb.prepare('DELETE FROM cases').run();
  changedDb.close();
  writeFileSync(join(alphaDirectory, 'uploads', alphaUpload), 'Changed Alpha fictional upload');
  writeFileSync(join(alphaDirectory, 'uploads', 'abcdef0123456789-abcdef012345.pdf'), 'New Alpha fictional upload');
  writeFileSync(join(alphaDirectory, 'app.db-shm'), 'stale sqlite shared-memory sidecar');

  const beforeBetaDatabase = sha256(join(betaDirectory, 'app.db'));
  const beforeBetaUpload = sha256(join(betaDirectory, 'uploads', betaUpload));
  const restored = restoreAgencyBackup({
    dataDirectory,
    agencyId: alphaId,
    legacyDataAgencyId,
    backupDirectory,
  });

  assert.equal(restored.agencyId, alphaId);
  assert.equal(caseNames(join(alphaDirectory, 'app.db'))[0], 'Fictional Alpha Household');
  assert.equal(readFileSync(join(alphaDirectory, 'uploads', alphaUpload), 'utf8'), 'Alpha fictional upload');
  assert.deepEqual(readdirSync(join(alphaDirectory, 'uploads')).sort(), [alphaUpload]);
  assert.equal(existsSync(join(alphaDirectory, 'app.db-shm')), false);
  assert.equal(readFileSync(join(betaDirectory, 'uploads', betaUpload), 'utf8'), 'Beta fictional upload');
  assert.equal(sha256(join(betaDirectory, 'app.db')), beforeBetaDatabase);
  assert.equal(sha256(join(betaDirectory, 'uploads', betaUpload)), beforeBetaUpload);
  assert.equal(caseNames(join(betaDirectory, 'app.db'))[0], 'Fictional Beta Household');
});

test('agency recovery rejects another agency backup and detects tampering before replacement', (t) => {
  const workspace = mkdtempSync(join(tmpdir(), 'agency-recovery-validation-'));
  const dataDirectory = join(workspace, 'data');
  const alphaBackup = join(workspace, 'alpha-backup');
  const betaBackup = join(workspace, 'beta-backup');
  mkdirSync(dataDirectory);
  const alphaDirectory = createAgency(dataDirectory, alphaId, 'Fictional Alpha Household', alphaUpload, 'Alpha fictional upload');
  const betaDirectory = createAgency(dataDirectory, betaId, 'Fictional Beta Household', betaUpload, 'Beta fictional upload');
  t.after(() => {
    rmSync(workspace, { recursive: true, force: true });
  });

  createAgencyBackup({ dataDirectory, agencyId: alphaId, legacyDataAgencyId, backupDirectory: alphaBackup });
  createAgencyBackup({ dataDirectory, agencyId: betaId, legacyDataAgencyId, backupDirectory: betaBackup });
  assert.throws(() => restoreAgencyBackup({
    dataDirectory,
    agencyId: alphaId,
    legacyDataAgencyId,
    backupDirectory: betaBackup,
  }), /agency ID does not match/);
  const before = sha256(join(alphaDirectory, 'app.db'));

  writeFileSync(join(alphaBackup, 'uploads', alphaUpload), 'tampered fictional upload');
  assert.throws(() => restoreAgencyBackup({
    dataDirectory,
    agencyId: alphaId,
    legacyDataAgencyId,
    backupDirectory: alphaBackup,
  }), /integrity check failed/);
  assert.equal(sha256(join(alphaDirectory, 'app.db')), before);
  assert.equal(caseNames(join(alphaDirectory, 'app.db'))[0], 'Fictional Alpha Household');
  assert.equal(caseNames(join(betaDirectory, 'app.db'))[0], 'Fictional Beta Household');
});

test('agency backups remove and audit expired synthetic renewal evidence before publishing the snapshot', (t) => {
  const workspace = mkdtempSync(join(tmpdir(), 'agency-recovery-renewal-retention-'));
  const dataDirectory = join(workspace, 'data');
  const backupDirectory = join(workspace, 'alpha-backup');
  mkdirSync(dataDirectory);
  const alphaDirectory = createAgency(dataDirectory, alphaId, 'Fictional Alpha Household', alphaUpload, 'Alpha fictional upload');
  const expiredRenewalUpload = 'abcdef0123456789-abcdef012345.pdf';
  writeFileSync(join(alphaDirectory, 'uploads', expiredRenewalUpload), 'expired synthetic renewal evidence');
  const db = openDatabase(join(alphaDirectory, 'app.db'));
  const expiredAt = '2020-01-01T00:00:00.000Z';
  db.prepare(`INSERT INTO program_cases
    (id,agency_id,reference,person_id,package_id,package_hash,program_code,jurisdiction_code,policy_date,created_at,updated_at)
    VALUES('synthetic-renewal-case',?,'SYNTHETIC-RENEWAL-1','synthetic-renewal-person','demo-package','hash',
      'nm_medicaid','NM','2026-01-01',?,?)`)
    .run(alphaId, expiredAt, expiredAt);
  db.prepare(`INSERT INTO program_case_lifecycle_events
    (id,case_id,agency_id,event_type,status,prior_snapshot_json,created_by,created_at,updated_at)
    VALUES('synthetic-renewal-event','synthetic-renewal-case',?,'renewal','draft','{}','test',?,?)`)
    .run(alphaId, expiredAt, expiredAt);
  db.prepare(`INSERT INTO program_case_lifecycle_evidence
    (id,event_id,case_id,agency_id,evidence_type,original_name,content_type,size_bytes,sha256,stored_name,
      status,created_by,created_at,expires_at,cleanup_type,retention_policy_id)
    VALUES('synthetic-renewal-evidence','synthetic-renewal-event','synthetic-renewal-case',?,
      'income','income.pdf','application/pdf',1,?,'abcdef0123456789-abcdef012345.pdf',
      'pending','test',?,?,'synthetic_fixture_operational',NULL)`)
    .run(alphaId, 'a'.repeat(64), expiredAt, expiredAt);
  db.close();

  t.after(() => rmSync(workspace, { recursive: true, force: true }));
  createAgencyBackup({ dataDirectory, agencyId: alphaId, legacyDataAgencyId, backupDirectory });
  assert.deepEqual(readdirSync(join(backupDirectory, 'uploads')).sort(), [alphaUpload]);
  const backupDb = openDatabase(join(backupDirectory, 'app.db'));
  try {
    const evidence = backupDb.prepare(`SELECT status,stored_name,cleanup_type,retention_policy_id
      FROM program_case_lifecycle_evidence WHERE id='synthetic-renewal-evidence'`).get();
    assert.deepEqual({ ...evidence }, {
      status: 'expired', stored_name: null, cleanup_type: 'synthetic_fixture_operational', retention_policy_id: null,
    });
    const audit = JSON.parse(backupDb.prepare(`SELECT details_json FROM audit_log
      WHERE event='program.lifecycle_evidence_expired' ORDER BY seq DESC LIMIT 1`).get().details_json);
    assert.equal(audit.storageTarget, 'backup_snapshot');
    assert.equal(audit.backupStorageVerified, true);
    assert.equal(audit.legalRetentionPolicy, false);
    assert.equal(verifyAuditLog(backupDb).ok, true);
  } finally {
    backupDb.close();
  }
});
