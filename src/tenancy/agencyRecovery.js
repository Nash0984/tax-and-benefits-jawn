import { createHash } from 'node:crypto';
import {
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { basename, dirname, join, resolve } from 'node:path';
import { appendAudit } from '../audit/auditLog.js';
import { agencyDataDirectory } from './agencyStorage.js';

const BACKUP_FORMAT_VERSION = 1;
const UPLOAD_NAME = /^[0-9a-f]{16}-[0-9a-f]{12}\.(jpg|png|pdf)$/;
const DATABASE_PARTS = ['app.db', 'app.db-wal', 'app.db-shm'];

function assertAgencyId(agencyId) {
  if (typeof agencyId !== 'string' || !/^[a-z0-9][a-z0-9-]{1,62}[a-z0-9]$/.test(agencyId)) {
    throw new TypeError('A validated agency ID is required.');
  }
}

function fileHash(path) {
  return createHash('sha256').update(readFileSync(path)).digest('hex');
}

function assertRegularFile(path, description) {
  const stat = lstatSync(path);
  if (!stat.isFile() || stat.isSymbolicLink()) throw new Error(`${description} must be a regular file.`);
}

function assertDirectory(path, description) {
  const stat = lstatSync(path);
  if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error(`${description} must be a regular directory.`);
}

function listUploadFiles(directory) {
  assertDirectory(directory, 'Agency uploads');
  return readdirSync(directory, { withFileTypes: true }).map((entry) => {
    if (!UPLOAD_NAME.test(entry.name) || !entry.isFile() || entry.isSymbolicLink()) {
      throw new Error(`Agency uploads contain an unsupported entry: ${entry.name}`);
    }
    return entry.name;
  }).sort();
}

function checkDatabase(path) {
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    const integrity = db.prepare('PRAGMA integrity_check').all();
    if (integrity.length !== 1 || integrity[0].integrity_check !== 'ok') {
      throw new Error('Database integrity check failed.');
    }
    if (db.prepare('PRAGMA foreign_key_check').all().length > 0) {
      throw new Error('Database foreign-key check failed.');
    }
  } finally {
    db.close();
    for (const suffix of ['-wal', '-shm']) rmSync(`${path}${suffix}`, { force: true });
  }
}

function copyUploads(source, destination) {
  mkdirSync(destination, { recursive: true });
  for (const name of listUploadFiles(source)) copyFileSync(join(source, name), join(destination, name));
}

function expireSyntheticRenewalEvidence(databasePath, uploadsPath, at = new Date().toISOString()) {
  const db = new DatabaseSync(databasePath);
  try {
    const tables = db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='program_case_lifecycle_evidence'").get();
    if (!tables) return 0;
    const columns = new Set(db.prepare('PRAGMA table_info(program_case_lifecycle_evidence)').all().map((column) => column.name));
    if (!columns.has('cleanup_type') || !columns.has('retention_policy_id')) return 0;
    const expired = db.prepare(`SELECT id,case_id,event_id,stored_name,expires_at
      FROM program_case_lifecycle_evidence
      WHERE cleanup_type='synthetic_fixture_operational' AND retention_policy_id IS NULL
        AND status!='expired' AND expires_at<=? ORDER BY id`).all(at);
    for (const row of expired) {
      if (row.stored_name) {
        if (!UPLOAD_NAME.test(row.stored_name)) throw new Error('Expired renewal evidence has an invalid stored file name.');
        rmSync(join(uploadsPath, row.stored_name), { force: true });
      }
      db.exec('BEGIN IMMEDIATE');
      try {
        const updated = db.prepare(`UPDATE program_case_lifecycle_evidence SET stored_name=NULL,status='expired'
          WHERE id=? AND cleanup_type='synthetic_fixture_operational' AND retention_policy_id IS NULL
            AND status!='expired' AND expires_at<=?`).run(row.id, at);
        if (updated.changes) {
          appendAudit(db, {
            actor: 'document-retention-service',
            event: 'program.lifecycle_evidence_expired',
            caseId: row.case_id,
            at,
            details: {
              eventId: row.event_id,
              evidenceId: row.id,
              cleanupType: 'synthetic_fixture_operational',
              cleanupExpiresAt: row.expires_at,
              retentionPolicyId: null,
              legalRetentionPolicy: false,
              storageTarget: 'backup_snapshot',
              backupStorageVerified: true,
            },
          });
        }
        db.exec('COMMIT');
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    }
    return expired.length;
  } finally {
    db.close();
  }
}

function verifyBackup(backupDirectory, expectedAgencyId) {
  assertAgencyId(expectedAgencyId);
  assertDirectory(backupDirectory, 'Backup');
  const entries = readdirSync(backupDirectory).sort();
  if (entries.join(',') !== 'app.db,manifest.json,uploads') {
    throw new Error('Backup must contain only app.db, manifest.json, and uploads.');
  }

  const manifestPath = join(backupDirectory, 'manifest.json');
  assertRegularFile(manifestPath, 'Backup manifest');
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  if (manifest.formatVersion !== BACKUP_FORMAT_VERSION || manifest.agencyId !== expectedAgencyId
    || !Array.isArray(manifest.files)) {
    throw new Error('Backup format or agency ID does not match the selected agency.');
  }

  const databasePath = join(backupDirectory, 'app.db');
  assertRegularFile(databasePath, 'Backup database');
  const uploadDirectory = join(backupDirectory, 'uploads');
  const uploadNames = listUploadFiles(uploadDirectory);
  const actualPaths = ['app.db', ...uploadNames.map((name) => `uploads/${name}`)].sort();
  const recordedPaths = manifest.files.map((file) => file.path).sort();
  if (new Set(recordedPaths).size !== recordedPaths.length
    || actualPaths.join('\n') !== recordedPaths.join('\n')
    || manifest.files.some((file) => typeof file.sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(file.sha256))) {
    throw new Error('Backup manifest does not match the backup contents.');
  }
  for (const file of manifest.files) {
    const path = join(backupDirectory, file.path);
    assertRegularFile(path, `Backup file ${file.path}`);
    if (fileHash(path) !== file.sha256) throw new Error(`Backup integrity check failed for ${file.path}.`);
  }
  checkDatabase(databasePath);
  return { manifest, uploadNames };
}

function rollbackReplacement(targetDirectory, rollbackDirectory, movedNames, installedNames) {
  for (const name of installedNames) {
    const livePath = join(targetDirectory, name);
    if (existsSync(livePath)) rmSync(livePath, { recursive: true, force: true });
  }
  for (const name of movedNames.reverse()) {
    const livePath = join(targetDirectory, name);
    const oldPath = join(rollbackDirectory, name);
    if (existsSync(oldPath)) renameSync(oldPath, livePath);
  }
}

/**
 * Creates a directory-form recovery unit. Stop the application before calling this
 * so the database and upload directory stay unchanged for the duration of the copy.
 */
export function createAgencyBackup({ dataDirectory, agencyId, legacyDataAgencyId, backupDirectory }) {
  assertAgencyId(agencyId);
  const agencyDirectory = agencyDataDirectory(resolve(dataDirectory), agencyId, legacyDataAgencyId);
  const destination = resolve(backupDirectory);
  if (destination === agencyDirectory || destination.startsWith(`${agencyDirectory}/`)) {
    throw new Error('Store the backup outside the selected agency data directory.');
  }
  if (!existsSync(join(agencyDirectory, 'app.db'))) throw new Error(`No database exists for agency ${agencyId}.`);
  const uploadSource = join(agencyDirectory, 'uploads');
  const databasePath = join(agencyDirectory, 'app.db');
  const parent = dirname(destination);
  mkdirSync(parent, { recursive: true });
  const staging = mkdtempSync(join(parent, `.${basename(destination)}.backup-`));
  try {
    const checkpoint = new DatabaseSync(databasePath);
    try {
      const result = checkpoint.prepare('PRAGMA wal_checkpoint(TRUNCATE)').get();
      if (result.busy !== 0) throw new Error('Could not checkpoint the database; stop the application and retry.');
    } finally {
      checkpoint.close();
    }
    assertRegularFile(databasePath, 'Agency database');
    copyFileSync(databasePath, join(staging, 'app.db'));
    checkDatabase(join(staging, 'app.db'));
    copyUploads(uploadSource, join(staging, 'uploads'));
    expireSyntheticRenewalEvidence(join(staging, 'app.db'), join(staging, 'uploads'));
    checkDatabase(join(staging, 'app.db'));
    const uploadNames = listUploadFiles(join(staging, 'uploads'));
    const files = ['app.db', ...uploadNames.map((name) => `uploads/${name}`)]
      .map((path) => ({ path, sha256: fileHash(join(staging, path)) }));
    writeFileSync(join(staging, 'manifest.json'), `${JSON.stringify({
      formatVersion: BACKUP_FORMAT_VERSION,
      agencyId,
      createdAt: new Date().toISOString(),
      files,
    }, null, 2)}\n`, { flag: 'wx', mode: 0o600 });
    if (existsSync(destination)) throw new Error('Backup destination already exists; choose a new destination.');
    renameSync(staging, destination);
    return { backupDirectory: destination, fileCount: files.length };
  } catch (error) {
    rmSync(staging, { recursive: true, force: true });
    throw error;
  }
}

/**
 * Replaces only the selected agency's database, its SQLite sidecars, and uploads.
 * Stop the application before restoring.
 */
export function restoreAgencyBackup({ dataDirectory, agencyId, legacyDataAgencyId, backupDirectory }) {
  assertAgencyId(agencyId);
  const agencyDirectory = agencyDataDirectory(resolve(dataDirectory), agencyId, legacyDataAgencyId);
  const backup = resolve(backupDirectory);
  if (backup === agencyDirectory || backup.startsWith(`${agencyDirectory}/`)) {
    throw new Error('The backup must be outside the selected agency data directory.');
  }
  const { uploadNames } = verifyBackup(backup, agencyId);
  mkdirSync(agencyDirectory, { recursive: true });
  const stage = mkdtempSync(join(agencyDirectory, '.restore-stage-'));
  const rollback = mkdtempSync(join(agencyDirectory, '.restore-rollback-'));
  const replaceNames = [...DATABASE_PARTS, 'uploads'];
  try {
    copyFileSync(join(backup, 'app.db'), join(stage, 'app.db'));
    copyUploads(join(backup, 'uploads'), join(stage, 'uploads'));
    expireSyntheticRenewalEvidence(join(stage, 'app.db'), join(stage, 'uploads'));
    checkDatabase(join(stage, 'app.db'));
    for (const name of replaceNames) {
      const livePath = join(agencyDirectory, name);
      if (!existsSync(livePath)) continue;
      const stat = lstatSync(livePath);
      if (name === 'uploads' ? !stat.isDirectory() || stat.isSymbolicLink() : !stat.isFile() || stat.isSymbolicLink()) {
        throw new Error(`Existing agency ${name} has an unsupported file type.`);
      }
    }
    const movedNames = [];
    const installedNames = [];
    try {
      for (const name of replaceNames) {
        const livePath = join(agencyDirectory, name);
        if (!existsSync(livePath)) continue;
        renameSync(livePath, join(rollback, name));
        movedNames.push(name);
      }
      renameSync(join(stage, 'app.db'), join(agencyDirectory, 'app.db'));
      installedNames.push('app.db');
      renameSync(join(stage, 'uploads'), join(agencyDirectory, 'uploads'));
      installedNames.push('uploads');
    } catch (error) {
      rollbackReplacement(agencyDirectory, rollback, movedNames, installedNames);
      throw error;
    }
    return { agencyId, restoredFiles: 1 + uploadNames.length };
  } finally {
    rmSync(stage, { recursive: true, force: true });
    rmSync(rollback, { recursive: true, force: true });
  }
}
