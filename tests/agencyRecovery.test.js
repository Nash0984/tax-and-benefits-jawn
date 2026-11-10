import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { openDatabase } from '../src/database/openDatabase.js';
import { seedSampleCases } from '../src/seed/seedSampleCases.js';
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
