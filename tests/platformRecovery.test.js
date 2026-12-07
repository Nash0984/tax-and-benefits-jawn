import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { createPlatformOwner, openPlatformDatabase } from '../src/platform/platformOwner.js';
import {
  createPlatformBackup,
  createPlatformRecoveryProfile,
  generatePlatformRecoveryKeys,
  restorePlatformBackup,
} from '../src/platform/platformRecovery.js';

const ownerClerkId = 'user_SyntheticRecoveryOwner';
const recoveryPassphrase = 'Synthetic-test-only-recovery-passphrase';
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');

function target(workspace, environment = 'development') {
  const dataDirectory = join(workspace, `${environment}-data`);
  mkdirSync(dataDirectory, { recursive: true });
  const databasePath = join(dataDirectory, 'platform.db');
  const db = openPlatformDatabase(databasePath);
  const service = createPlatformOwner({ db });
  service.claim({ code: service.issueSetup().code }, ownerClerkId);
  const owner = db.prepare('SELECT id FROM platform_owner').get();
  db.exec(`CREATE TABLE platform_access (
    token_hash TEXT PRIMARY KEY, id TEXT NOT NULL UNIQUE, owner_id TEXT NOT NULL,
    agency_id TEXT NOT NULL, hostname TEXT NOT NULL, reason_code TEXT NOT NULL, expires_at TEXT NOT NULL
  )`);
  db.prepare('INSERT INTO platform_access VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run('a'.repeat(64), 'retired-access', owner.id, 'synthetic-demo', 'test.example', 'audit_review',
      new Date(Date.now() + 60 * 60 * 1000).toISOString());
  db.prepare('INSERT INTO platform_setup VALUES (1, ?, ?)')
    .run('b'.repeat(64), new Date(Date.now() + 60 * 60 * 1000).toISOString());
  db.prepare('CREATE TABLE synthetic_marker (value TEXT NOT NULL)').run();
  db.prepare('INSERT INTO synthetic_marker VALUES (?)').run(`${environment}-snapshot`);
  db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
  db.exec('PRAGMA journal_mode=WAL');
  return { dataDirectory, databasePath, db, service, ownerId: owner.id };
}

function createAgencyMarkers(workspace) {
  const directory = join(workspace, 'agency-stores', 'synthetic-demo');
  mkdirSync(join(directory, 'uploads'), { recursive: true });
  const databasePath = join(directory, 'app.db');
  const db = new DatabaseSync(databasePath);
  db.exec('CREATE TABLE synthetic_agency_marker (value TEXT NOT NULL)');
  db.prepare('INSERT INTO synthetic_agency_marker VALUES (?)').run('Synthetic jurisdiction fixture');
  db.close();
  writeFileSync(join(directory, 'uploads', 'synthetic-document.pdf'), 'Synthetic upload marker');
  return [hash(readFileSync(databasePath)), hash(readFileSync(join(directory, 'uploads', 'synthetic-document.pdf')))];
}
function agencyMarkerHashes(workspace) {
  const directory = join(workspace, 'agency-stores', 'synthetic-demo');
  return [
    hash(readFileSync(join(directory, 'app.db'))),
    hash(readFileSync(join(directory, 'uploads', 'synthetic-document.pdf'))),
  ];
}

function prepareRecovery(workspace, environment = 'development') {
  const keyDirectory = join(workspace, 'private-key-backup');
  generatePlatformRecoveryKeys(keyDirectory, recoveryPassphrase);
  assert.match(readFileSync(join(keyDirectory, 'encryption-private.pem'), 'utf8'), /ENCRYPTED PRIVATE KEY/);
  assert.equal(statSync(keyDirectory).mode & 0o777, 0o700);
  const current = target(workspace, environment);
  const profilePath = join(workspace, `${environment}-private-profile.json`);
  const profile = createPlatformRecoveryProfile({
    dataDirectory: current.dataDirectory, profilePath, environment,
    identityRealm: `synthetic-clerk-${environment}`,
    keyDirectory,
  });
  assert.equal(profile.environment, environment);
  assert.equal(statSync(profilePath).mode & 0o777, 0o600);
  return { ...current, keyDirectory, profilePath };
}

test('encrypted platform backup restores the pinned owner and audit then removes retired access and setup proofs', (t) => {
  const workspace = mkdtempSync(join(tmpdir(), 'platform-recovery-roundtrip-'));
  const agencyBefore = createAgencyMarkers(workspace);
  const current = prepareRecovery(workspace);
  const backupPath = join(workspace, 'secure-backups', 'platform-development.pbak');
  const originalHead = current.db.prepare('SELECT hash FROM audit_log ORDER BY seq DESC LIMIT 1').get().hash;
  let currentClosed = false;
  t.after(() => { if (!currentClosed) current.db.close(); rmSync(workspace, { recursive: true, force: true }); });

  createPlatformBackup({
    dataDirectory: current.dataDirectory, profilePath: current.profilePath,
    keyDirectory: current.keyDirectory, backupPath, passphrase: recoveryPassphrase,
  });
  assert.throws(() => restorePlatformBackup({
    dataDirectory: current.dataDirectory, profilePath: current.profilePath,
    keyDirectory: current.keyDirectory, backupPath, confirmStopped: true,
    passphrase: 'Incorrect-synthetic-recovery-passphrase',
  }));
  assert.equal(existsSync(`${current.databasePath}-wal`), true);
  assert.equal(statSync(backupPath).mode & 0o777, 0o600);
  assert.doesNotMatch(readFileSync(backupPath, 'utf8'), new RegExp(ownerClerkId));
  assert.doesNotMatch(readFileSync(backupPath, 'utf8'), /retired-access|synthetic-demo/);
  assert.equal(current.db.prepare('SELECT value FROM synthetic_marker').get().value, 'development-snapshot');

  current.db.prepare('INSERT INTO synthetic_marker VALUES (?)').run('changed-after-backup');
  current.db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
  current.db.close();
  currentClosed = true;
  assert.throws(() => restorePlatformBackup({
    dataDirectory: current.dataDirectory, profilePath: current.profilePath,
    keyDirectory: current.keyDirectory, backupPath, passphrase: recoveryPassphrase,
  }), /--confirm-stopped/);
  restorePlatformBackup({
    dataDirectory: current.dataDirectory, profilePath: current.profilePath,
    keyDirectory: current.keyDirectory, backupPath, confirmStopped: true, passphrase: recoveryPassphrase,
  });

  const restarted = openPlatformDatabase(current.databasePath);
  t.after(() => restarted.close());
  assert.equal(createPlatformOwner({ db: restarted }).ownerForClerk(ownerClerkId).id, current.ownerId);
  assert.equal(restarted.prepare('SELECT value FROM synthetic_marker').get().value, 'development-snapshot');
  assert.equal(restarted.prepare(`SELECT COUNT(*) AS count FROM sqlite_master
    WHERE type='table' AND name='platform_access'`).get().count, 0);
  assert.equal(restarted.prepare('SELECT COUNT(*) AS count FROM platform_setup').get().count, 0);
  const audit = restarted.prepare('SELECT event, details_json, hash FROM audit_log ORDER BY seq').all();
  assert.equal(audit.some((row) => row.hash === originalHead), true);
  const recovery = audit.at(-1);
  assert.equal(recovery.event, 'platform.recovery.restored');
  assert.deepEqual(JSON.parse(recovery.details_json), {
    environment: 'development', setupCodesRevoked: true,
  });
  assert.deepEqual(agencyMarkerHashes(workspace), agencyBefore);
});

test('tampered and cross-environment backups are rejected before replacing the platform store', (t) => {
  const workspace = mkdtempSync(join(tmpdir(), 'platform-recovery-reject-'));
  const current = prepareRecovery(workspace);
  const backupPath = join(workspace, 'backups', 'good.pbak');
  const productionProfilePath = join(workspace, 'production-private-profile.json');
  const production = target(workspace, 'production');
  const productionProfile = createPlatformRecoveryProfile({
    dataDirectory: production.dataDirectory, profilePath: productionProfilePath,
    environment: 'production', identityRealm: 'synthetic-clerk-production', keyDirectory: current.keyDirectory,
  });
  const productionHash = hash(readFileSync(production.databasePath));
  let currentClosed = false;
  t.after(() => { if (!currentClosed) current.db.close(); production.db.close(); rmSync(workspace, { recursive: true, force: true }); });

  createPlatformBackup({
    dataDirectory: current.dataDirectory, profilePath: current.profilePath,
    keyDirectory: current.keyDirectory, backupPath, passphrase: recoveryPassphrase,
  });
  assert.throws(() => restorePlatformBackup({
    dataDirectory: production.dataDirectory, profilePath: productionProfile.path,
    keyDirectory: current.keyDirectory, backupPath, confirmStopped: true,
  }), /does not match this installation/);
  assert.equal(hash(readFileSync(production.databasePath)), productionHash);

  const tamperedPath = join(workspace, 'backups', 'tampered.pbak');
  const tampered = JSON.parse(readFileSync(backupPath, 'utf8'));
  tampered.ciphertext = Buffer.from('tampered encrypted content').toString('base64');
  writeFileSync(tamperedPath, JSON.stringify(tampered), { mode: 0o600 });
  chmodSync(tamperedPath, 0o600);
  const before = hash(readFileSync(current.databasePath));
  const otherKeyDirectory = join(workspace, 'other-keys');
  generatePlatformRecoveryKeys(otherKeyDirectory, 'Another-synthetic-recovery-passphrase');
  assert.throws(() => restorePlatformBackup({
    dataDirectory: current.dataDirectory, profilePath: current.profilePath,
    keyDirectory: otherKeyDirectory, backupPath, confirmStopped: true,
    passphrase: 'Another-synthetic-recovery-passphrase',
  }), /do not match the pinned target profile/);
  assert.throws(() => restorePlatformBackup({
    dataDirectory: current.dataDirectory, profilePath: current.profilePath,
    keyDirectory: current.keyDirectory, backupPath: tamperedPath, confirmStopped: true,
    passphrase: recoveryPassphrase,
  }), /signature is invalid/);
  assert.equal(hash(readFileSync(current.databasePath)), before);
});

test('a damaged store needs explicit repair approval while a readable different owner is never overwritten', (t) => {
  const workspace = mkdtempSync(join(tmpdir(), 'platform-recovery-damaged-'));
  const current = prepareRecovery(workspace);
  const backupPath = join(workspace, 'backups', 'platform.pbak');
  let currentClosed = false;
  t.after(() => { if (!currentClosed) current.db.close(); rmSync(workspace, { recursive: true, force: true }); });
  createPlatformBackup({
    dataDirectory: current.dataDirectory, profilePath: current.profilePath,
    keyDirectory: current.keyDirectory, backupPath, passphrase: recoveryPassphrase,
  });
  const wrong = openPlatformDatabase(current.databasePath);
  wrong.prepare('UPDATE platform_owner SET clerk_id = ?').run('user_DifferentSyntheticOwner');
  wrong.close();
  assert.throws(() => restorePlatformBackup({
    dataDirectory: current.dataDirectory, profilePath: current.profilePath,
    keyDirectory: current.keyDirectory, backupPath, confirmStopped: true, acceptDamagedTarget: true,
    passphrase: recoveryPassphrase,
  }), /existing platform owner does not match/);
  current.db.close();
  currentClosed = true;

  writeFileSync(current.databasePath, 'damaged synthetic sqlite file');
  assert.throws(() => restorePlatformBackup({
    dataDirectory: current.dataDirectory, profilePath: current.profilePath,
    keyDirectory: current.keyDirectory, backupPath, confirmStopped: true, passphrase: recoveryPassphrase,
  }), /explicit damaged-target confirmation/);
  restorePlatformBackup({
    dataDirectory: current.dataDirectory, profilePath: current.profilePath,
    keyDirectory: current.keyDirectory, backupPath, confirmStopped: true, acceptDamagedTarget: true,
    passphrase: recoveryPassphrase,
  });
  const restarted = openPlatformDatabase(current.databasePath);
  try {
    assert.equal(createPlatformOwner({ db: restarted }).ownerForClerk(ownerClerkId).id, current.ownerId);
  } finally { restarted.close(); }
});

test('source audit tampering blocks backup before it creates a recovery package', (t) => {
  const workspace = mkdtempSync(join(tmpdir(), 'platform-recovery-integrity-'));
  const current = prepareRecovery(workspace);
  const backupPath = join(workspace, 'backups', 'platform.pbak');
  t.after(() => { current.db.close(); rmSync(workspace, { recursive: true, force: true }); });
  current.db.prepare("UPDATE audit_log SET event='forged' WHERE seq=1").run();
  assert.throws(() => createPlatformBackup({
    dataDirectory: current.dataDirectory, profilePath: current.profilePath,
    keyDirectory: current.keyDirectory, backupPath, passphrase: recoveryPassphrase,
  }), /failed validation/);
  assert.equal(existsSync(backupPath), false);
});

test('a lost platform data directory can be recreated from its separately retained target profile', (t) => {
  const workspace = mkdtempSync(join(tmpdir(), 'platform-recovery-lost-data-'));
  const agencyBefore = createAgencyMarkers(workspace);
  const current = prepareRecovery(workspace);
  const backupPath = join(workspace, 'backups', 'platform.pbak');
  let closed = false;
  t.after(() => { if (!closed) current.db.close(); rmSync(workspace, { recursive: true, force: true }); });

  createPlatformBackup({
    dataDirectory: current.dataDirectory, profilePath: current.profilePath,
    keyDirectory: current.keyDirectory, backupPath, passphrase: recoveryPassphrase,
  });
  current.db.close();
  closed = true;
  rmSync(current.dataDirectory, { recursive: true, force: true });
  restorePlatformBackup({
    dataDirectory: current.dataDirectory, profilePath: current.profilePath,
    keyDirectory: current.keyDirectory, backupPath, confirmStopped: true,
    passphrase: recoveryPassphrase,
  });
  const reopened = openPlatformDatabase(current.databasePath);
  try {
    assert.equal(createPlatformOwner({ db: reopened }).ownerForClerk(ownerClerkId).id, current.ownerId);
    assert.deepEqual(agencyMarkerHashes(workspace), agencyBefore);
  } finally { reopened.close(); }
});
