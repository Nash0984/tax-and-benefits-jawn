import { createCipheriv, createDecipheriv, createHash, createPrivateKey, createPublicKey, generateKeyPairSync, privateDecrypt, publicEncrypt, randomBytes, randomUUID, sign, verify, constants } from 'node:crypto';
import { chmodSync, existsSync, linkSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { DatabaseSync } from 'node:sqlite';
import { appendAudit, verifyAuditLog } from '../audit/auditLog.js';

const PROFILE_VERSION = 1;
const BACKUP_VERSION = 1;
const ENVIRONMENTS = new Set(['development', 'staging', 'production']);
const MAX_BACKUP_BYTES = 512 * 1024 * 1024;
const KEY_NAMES = Object.freeze({
  encryptionPrivate: 'encryption-private.pem',
  encryptionPublic: 'encryption-public.pem',
  signingPrivate: 'signing-private.pem',
  signingPublic: 'signing-public.pem',
});
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
const canonicalJson = (value) => Buffer.from(JSON.stringify(value));
const targetOf = (profile) => ({
  environment: profile.environment,
  installationId: profile.installationId,
  identityRealm: profile.identityRealm,
  ownerFingerprint: profile.ownerFingerprint,
});
function assertRegular(path, label, privateFile = false) {
  const stat = lstatSync(path);
  if (!stat.isFile() || stat.isSymbolicLink()) throw new Error(`${label} must be a regular file.`);
  if (privateFile && (stat.mode & 0o077) !== 0) throw new Error(`${label} permissions must be 0600 or more restrictive.`);
}
function keyFingerprint(key) {
  return sha256(createPublicKey(key).export({ type: 'spki', format: 'der' }));
}
function assertPassphrase(value) {
  if ((!Buffer.isBuffer(value) && typeof value !== 'string')
    || Buffer.byteLength(value) < 20) {
    throw new Error('Use a recovery-key passphrase of at least 20 bytes.');
  }
}
function privateKey(path, passphrase) {
  assertPassphrase(passphrase);
  assertRegular(path, 'Private recovery key', true);
  return createPrivateKey({ key: readFileSync(path), passphrase });
}
function safeProfile(profilePath) {
  const path = resolve(profilePath);
  assertRegular(path, 'Recovery target profile', true);
  const profile = JSON.parse(readFileSync(path, 'utf8'));
  if (profile.formatVersion !== PROFILE_VERSION
    || !ENVIRONMENTS.has(profile.environment)
    || typeof profile.installationId !== 'string'
    || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(profile.installationId)
    || typeof profile.identityRealm !== 'string'
    || !/^[A-Za-z0-9][A-Za-z0-9._:/-]{7,127}$/.test(profile.identityRealm)
    || typeof profile.ownerFingerprint !== 'string' || !/^[a-f0-9]{64}$/.test(profile.ownerFingerprint)
    || !profile.keyFingerprints || !/^[a-f0-9]{64}$/.test(profile.keyFingerprints.encryption)
    || !/^[a-f0-9]{64}$/.test(profile.keyFingerprints.signing)) {
    throw new Error('The private recovery target profile is invalid.');
  }
  return { path, value: profile };
}
function writePrivateExclusive(path, data) {
  writeFileSync(path, data, { flag: 'wx', mode: 0o600 });
  chmodSync(path, 0o600);
}
function readOwnerFingerprint(db) {
  const owner = db.prepare('SELECT id, clerk_id, created_at FROM platform_owner WHERE singleton=1').get();
  if (!owner) throw new Error('Establish the platform owner before setting up recovery.');
  return sha256(canonicalJson([owner.id, owner.clerk_id, owner.created_at]));
}
function checkDatabase(path) {
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    const integrity = db.prepare('PRAGMA integrity_check').all();
    if (integrity.length !== 1 || integrity[0].integrity_check !== 'ok'
      || db.prepare('PRAGMA foreign_key_check').all().length !== 0
      || !verifyAuditLog(db).ok) throw new Error('Platform database integrity or audit verification failed.');
    return readOwnerFingerprint(db);
  } finally { db.close(); }
}
function resolveStore(dataDirectory) {
  const root = resolve(dataDirectory);
  return { root, databasePath: join(root, 'platform.db') };
}
function writeEnvelope(backupPath, metadata, ciphertext, signature, key) {
  const finalPath = resolve(backupPath);
  if (finalPath === dirname(resolve(backupPath))) throw new Error('Choose a file path for the recovery backup.');
  const envelope = { ...metadata, ciphertext: ciphertext.toString('base64'), signature: signature.toString('base64') };
  const encoded = canonicalJson(envelope);
  if (encoded.length > MAX_BACKUP_BYTES) throw new Error('The platform recovery backup exceeds the supported size limit.');
  const parent = dirname(finalPath);
  mkdirSync(parent, { recursive: true });
  const stagingDirectory = mkdtempSync(join(parent, `.${basename(finalPath)}.backup-`));
  const stagingFile = join(stagingDirectory, 'platform-recovery.pbak');
  try {
    writePrivateExclusive(stagingFile, encoded);
    linkSync(stagingFile, finalPath);
    return finalPath;
  } finally {
    key.fill(0);
    rmSync(stagingDirectory, { recursive: true, force: true });
  }
}

export function generatePlatformRecoveryKeys(directory, passphrase) {
  assertPassphrase(passphrase);
  const keyDirectory = resolve(directory);
  mkdirSync(keyDirectory, { recursive: true, mode: 0o700 });
  const directoryStat = lstatSync(keyDirectory);
  if (!directoryStat.isDirectory() || directoryStat.isSymbolicLink() || (directoryStat.mode & 0o077) !== 0) {
    throw new Error('Store recovery keys in a private, non-shared directory with mode 0700.');
  }
  const keys = {
    encryption: generateKeyPairSync('rsa', { modulusLength: 3072 }),
    signing: generateKeyPairSync('ed25519'),
  };
  const files = [
    [KEY_NAMES.encryptionPrivate, keys.encryption.privateKey.export({
      type: 'pkcs8', format: 'pem', cipher: 'aes-256-cbc', passphrase,
    })],
    [KEY_NAMES.encryptionPublic, keys.encryption.publicKey.export({ type: 'spki', format: 'pem' })],
    [KEY_NAMES.signingPrivate, keys.signing.privateKey.export({
      type: 'pkcs8', format: 'pem', cipher: 'aes-256-cbc', passphrase,
    })],
    [KEY_NAMES.signingPublic, keys.signing.publicKey.export({ type: 'spki', format: 'pem' })],
  ];
  const created = [];
  try {
    for (const [name, contents] of files) {
      const path = join(keyDirectory, name);
      writePrivateExclusive(path, contents);
      created.push(path);
    }
    return { keyDirectory, files: files.map(([name]) => name) };
  } catch (error) {
    for (const path of created) rmSync(path, { force: true });
    throw error;
  }
}

export function createPlatformRecoveryProfile({ dataDirectory, profilePath, environment, identityRealm, keyDirectory }) {
  if (!ENVIRONMENTS.has(environment)) throw new Error('Choose development, staging, or production as the target environment.');
  if (typeof identityRealm !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._:/-]{7,127}$/.test(identityRealm)) {
    throw new Error('Choose a non-secret identity realm label of 8–128 safe characters.');
  }
  const store = resolveStore(dataDirectory);
  const db = new DatabaseSync(store.databasePath, { readOnly: true });
  let ownerFingerprint;
  try { ownerFingerprint = readOwnerFingerprint(db); } finally { db.close(); }
  const keysPath = resolve(keyDirectory);
  const encryptionPublic = join(keysPath, KEY_NAMES.encryptionPublic);
  const signingPublic = join(keysPath, KEY_NAMES.signingPublic);
  assertRegular(encryptionPublic, 'Encryption public key');
  assertRegular(signingPublic, 'Signing public key');
  const profile = {
    formatVersion: PROFILE_VERSION,
    environment,
    installationId: randomUUID(),
    identityRealm,
    ownerFingerprint,
    keyFingerprints: {
      encryption: keyFingerprint(readFileSync(encryptionPublic)),
      signing: keyFingerprint(readFileSync(signingPublic)),
    },
    createdAt: new Date().toISOString(),
  };
  const targetPath = resolve(profilePath);
  mkdirSync(dirname(targetPath), { recursive: true });
  writePrivateExclusive(targetPath, `${JSON.stringify(profile, null, 2)}\n`);
  return { path: targetPath, environment, installationId: profile.installationId };
}

export function createPlatformBackup({ dataDirectory, profilePath, keyDirectory, backupPath, passphrase }) {
  const { databasePath } = resolveStore(dataDirectory);
  const { value: profile } = safeProfile(profilePath);
  if (!existsSync(databasePath)) throw new Error('The platform database is missing.');
  const keyDir = resolve(keyDirectory);
  const encryptionPublicPem = readFileSync(join(keyDir, KEY_NAMES.encryptionPublic));
  const signingPrivate = privateKey(join(keyDir, KEY_NAMES.signingPrivate), passphrase);
  if (keyFingerprint(encryptionPublicPem) !== profile.keyFingerprints.encryption
    || keyFingerprint(signingPrivate) !== profile.keyFingerprints.signing) {
    throw new Error('Recovery keys do not match the pinned target profile.');
  }
  const stagingDirectory = mkdtempSync(join(tmpdir(), 'platform-backup-'));
  const snapshotPath = join(stagingDirectory, 'platform-snapshot.db');
  let contentKey = randomBytes(32);
  try {
    const source = new DatabaseSync(databasePath);
    try {
      if (readOwnerFingerprint(source) !== profile.ownerFingerprint) throw new Error('The platform owner does not match the recovery target.');
      const integrity = source.prepare('PRAGMA integrity_check').all();
      if (integrity.length !== 1 || integrity[0].integrity_check !== 'ok'
        || source.prepare('PRAGMA foreign_key_check').all().length !== 0
        || !verifyAuditLog(source).ok) throw new Error('The live platform database or audit chain failed validation.');
      // VACUUM INTO takes a consistent SQLite snapshot, including committed WAL data,
      // without copying the live database or its WAL/SHM sidecars.
      source.prepare('VACUUM INTO ?').run(snapshotPath);
    } finally { source.close(); }
    chmodSync(snapshotPath, 0o600);
    const snapshotOwner = checkDatabase(snapshotPath);
    if (snapshotOwner !== profile.ownerFingerprint) {
      throw new Error('The platform owner changed while the recovery snapshot was being created.');
    }
    const encrypted = publicEncrypt({
      key: encryptionPublicPem,
      padding: constants.RSA_PKCS1_OAEP_PADDING,
      oaepHash: 'sha256',
    }, contentKey);
    const iv = randomBytes(12);
    const metadata = {
      formatVersion: BACKUP_VERSION,
      ...targetOf(profile),
      keyFingerprints: profile.keyFingerprints,
      createdAt: new Date().toISOString(),
      wrappedKey: encrypted.toString('base64'),
      iv: iv.toString('base64'),
    };
    const cipher = createCipheriv('aes-256-gcm', contentKey, iv);
    cipher.setAAD(canonicalJson(metadata));
    const ciphertext = Buffer.concat([cipher.update(readFileSync(snapshotPath)), cipher.final()]);
    metadata.tag = cipher.getAuthTag().toString('base64');
    const signed = canonicalJson({ ...metadata, ciphertext: ciphertext.toString('base64') });
    const signature = sign(null, signed, signingPrivate);
    return { backupPath: writeEnvelope(backupPath, metadata, ciphertext, signature, contentKey), createdAt: metadata.createdAt };
  } catch (error) {
    contentKey.fill(0);
    throw error;
  } finally {
    rmSync(stagingDirectory, { recursive: true, force: true });
  }
}

function decodeBase64(value, label, expectedBytes) {
  if (typeof value !== 'string' || !/^[A-Za-z0-9+/]*={0,2}$/.test(value)) throw new Error(`Invalid recovery ${label}.`);
  const decoded = Buffer.from(value, 'base64');
  if (decoded.toString('base64') !== value || (expectedBytes && decoded.length !== expectedBytes)) {
    throw new Error(`Invalid recovery ${label}.`);
  }
  return decoded;
}

function decodeBackup(backupPath, profile, keyDirectory, passphrase) {
  const path = resolve(backupPath);
  assertRegular(path, 'Encrypted platform recovery backup');
  if (lstatSync(path).size > MAX_BACKUP_BYTES) throw new Error('The platform recovery backup exceeds the supported size limit.');
  const envelope = JSON.parse(readFileSync(path, 'utf8'));
  const { signature, ...signedContent } = envelope;
  if (envelope.formatVersion !== BACKUP_VERSION
    || envelope.environment !== profile.environment
    || envelope.installationId !== profile.installationId
    || envelope.identityRealm !== profile.identityRealm
    || envelope.ownerFingerprint !== profile.ownerFingerprint
    || JSON.stringify(envelope.keyFingerprints) !== JSON.stringify(profile.keyFingerprints)) {
    throw new Error('Recovery backup does not match this installation, owner, identity realm, and environment.');
  }
  const keys = resolve(keyDirectory);
  const encryptionPrivate = privateKey(join(keys, KEY_NAMES.encryptionPrivate), passphrase);
  const signingPublicPem = readFileSync(join(keys, KEY_NAMES.signingPublic));
  if (keyFingerprint(encryptionPrivate) !== profile.keyFingerprints.encryption
    || keyFingerprint(signingPublicPem) !== profile.keyFingerprints.signing) {
    throw new Error('Recovery keys do not match the pinned target profile.');
  }
  const verified = verify(null, canonicalJson(signedContent), createPublicKey(signingPublicPem),
    decodeBase64(signature, 'signature', 64));
  if (!verified) throw new Error('The platform recovery backup signature is invalid.');
  const wrappedKey = decodeBase64(envelope.wrappedKey, 'wrapped key');
  const iv = decodeBase64(envelope.iv, 'initialization vector', 12);
  const tag = decodeBase64(envelope.tag, 'authentication tag', 16);
  const ciphertext = decodeBase64(envelope.ciphertext, 'encrypted database');
  const contentKey = privateDecrypt({
    key: encryptionPrivate,
    padding: constants.RSA_PKCS1_OAEP_PADDING,
    oaepHash: 'sha256',
  }, wrappedKey);
  if (contentKey.length !== 32) throw new Error('Invalid platform recovery encryption key.');
  try {
    const decipher = createDecipheriv('aes-256-gcm', contentKey, iv);
    decipher.setAAD(canonicalJson({
      formatVersion: envelope.formatVersion,
      environment: envelope.environment,
      installationId: envelope.installationId,
      identityRealm: envelope.identityRealm,
      ownerFingerprint: envelope.ownerFingerprint,
      keyFingerprints: envelope.keyFingerprints,
      createdAt: envelope.createdAt,
      wrappedKey: envelope.wrappedKey,
      iv: envelope.iv,
    }));
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  } finally { contentKey.fill(0); }
}

function validateRestoredSnapshot(snapshotPath, expectedOwnerFingerprint, environment) {
  checkDatabase(snapshotPath);
  const db = new DatabaseSync(snapshotPath);
  try {
    if (readOwnerFingerprint(db) !== expectedOwnerFingerprint) {
      throw new Error('The recovery backup platform owner does not match the protected target profile.');
    }
    const setupCodesRevoked = Number(db.prepare('SELECT COUNT(*) AS count FROM platform_setup').get().count);
    db.prepare('DELETE FROM platform_setup').run();
    const hasRetiredAccessTable = Boolean(db.prepare(`SELECT 1 FROM sqlite_master
      WHERE type='table' AND name='platform_access'`).get());
    if (hasRetiredAccessTable) db.exec('DROP TABLE platform_access');
    appendAudit(db, {
      actor: 'private platform operator',
      event: 'platform.recovery.restored',
      details: { environment, setupCodesRevoked: setupCodesRevoked > 0 },
    });
  } finally { db.close(); }
  checkDatabase(snapshotPath);
}

function assertReplaceable(path) {
  if (!existsSync(path)) return;
  const stat = lstatSync(path);
  if (!stat.isFile() || stat.isSymbolicLink()) throw new Error('The existing platform database path is not a regular file.');
}

export function restorePlatformBackup({
  dataDirectory, profilePath, keyDirectory, backupPath, confirmStopped = false,
  acceptDamagedTarget = false, passphrase,
}) {
  if (!confirmStopped) throw new Error('Stop all application processes using this store, then confirm with --confirm-stopped.');
  const { root, databasePath } = resolveStore(dataDirectory);
  mkdirSync(root, { recursive: true, mode: 0o700 });
  const { value: profile } = safeProfile(profilePath);
  const snapshot = decodeBackup(backupPath, profile, keyDirectory, passphrase);
  let stage;
  let rollback;
  try {
    stage = mkdtempSync(join(root, '.platform-restore-'));
    rollback = mkdtempSync(join(root, '.platform-rollback-'));
    const snapshotPath = join(stage, 'platform.db');
    writePrivateExclusive(snapshotPath, snapshot);
    validateRestoredSnapshot(snapshotPath, profile.ownerFingerprint, profile.environment);
    assertReplaceable(databasePath);
    const sidecarPaths = [`${databasePath}-wal`, `${databasePath}-shm`];
    for (const sidecar of sidecarPaths) {
      if (existsSync(sidecar)) assertReplaceable(sidecar);
    }
    if (existsSync(databasePath)) {
      let currentOwner = null;
      try {
        const current = new DatabaseSync(databasePath, { readOnly: true });
        try { currentOwner = readOwnerFingerprint(current); } finally { current.close(); }
      } catch (error) {
        if (!acceptDamagedTarget) throw new Error(`The existing platform store needs explicit damaged-target confirmation: ${error.message}`);
      }
      if (currentOwner && currentOwner !== profile.ownerFingerprint) {
        throw new Error('The existing platform owner does not match the recovery target.');
      }
      if (currentOwner) {
        try { checkDatabase(databasePath); }
        catch (error) {
          if (!acceptDamagedTarget) throw new Error(`The existing platform store needs explicit damaged-target confirmation: ${error.message}`);
        }
      }
    }
    const replace = [databasePath, ...sidecarPaths];
    const moved = [];
    let installed = false;
    try {
      for (const path of replace) {
        if (!existsSync(path)) continue;
      assertReplaceable(path);
        const destination = join(rollback, basename(path));
        renameSync(path, destination);
        moved.push([destination, path]);
      }
      renameSync(snapshotPath, databasePath);
      installed = true;
      checkDatabase(databasePath);
    } catch (error) {
      if (installed && existsSync(databasePath)) rmSync(databasePath, { force: true });
      for (const [saved, original] of moved.reverse()) {
        if (existsSync(saved)) renameSync(saved, original);
      }
      throw error;
    }
    return { environment: profile.environment, restored: true };
  } finally {
    snapshot.fill(0);
    if (stage) rmSync(stage, { recursive: true, force: true });
    if (rollback) rmSync(rollback, { recursive: true, force: true });
  }
}
