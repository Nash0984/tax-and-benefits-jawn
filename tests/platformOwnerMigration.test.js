import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { appendAudit, verifyAuditLog } from '../src/audit/auditLog.js';
import { createStaffAuth } from '../src/auth/staffAuth.js';
import { openDatabase } from '../src/database/openDatabase.js';
import { createPlatformOwner, openPlatformDatabase } from '../src/platform/platformOwner.js';

const ownerId = '8d7e2f21-2e0d-4d30-8b6a-87a2a8cc5291';
const ownerClerkId = 'user_OwnerMigration';
const createdAt = '2026-12-01T12:00:00.000Z';

test('platform storage migrates its duplicate owner record into the owner roster', (t) => {
  const directory = mkdtempSync(join(tmpdir(), 'platform-owner-schema-'));
  const path = join(directory, 'platform.db');
  t.after(() => rmSync(directory, { recursive: true, force: true }));

  const legacy = new DatabaseSync(path);
  legacy.exec(`PRAGMA foreign_keys=ON;
    CREATE TABLE platform_owner (
      id TEXT PRIMARY KEY, singleton INTEGER NOT NULL UNIQUE CHECK(singleton=1),
      clerk_id TEXT NOT NULL UNIQUE, created_at TEXT NOT NULL
    );
    INSERT INTO platform_owner VALUES ('${ownerId}', 1, '${ownerClerkId}', '${createdAt}');
    CREATE TABLE platform_contact_provider_selection (
      channel_id TEXT PRIMARY KEY, provider_id TEXT NOT NULL, updated_at TEXT NOT NULL,
      updated_by TEXT NOT NULL REFERENCES platform_owner(id)
    );
    INSERT INTO platform_contact_provider_selection VALUES ('voice', 'bandwidth', '${createdAt}', '${ownerId}');
    CREATE TABLE platform_access (
      token_hash TEXT PRIMARY KEY, agency_id TEXT NOT NULL, expires_at TEXT NOT NULL
    );
    INSERT INTO platform_access VALUES ('${'a'.repeat(64)}', 'agency', '${createdAt}');`);
  legacy.close();

  const db = openPlatformDatabase(path);
  t.after(() => db.close());
  const owner = createPlatformOwner({ db });
  assert.equal(owner.ownerForClerk(ownerClerkId).id, ownerId);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE type='table' AND name='platform_owner'").get().n, 0);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE type='table' AND name='platform_access'").get().n, 0);
  assert.deepEqual(db.prepare('PRAGMA foreign_key_list(platform_contact_provider_selection)').all().map((row) => row.table), ['platform_owner_accounts']);
  assert.deepEqual({ ...db.prepare('SELECT channel_id, provider_id, updated_by FROM platform_contact_provider_selection').get() }, {
    channel_id: 'voice', provider_id: 'bandwidth', updated_by: ownerId,
  });
  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
});

function createLegacyAgencyDatabase(path, { referenced = false } = {}) {
  const db = openDatabase(path);
  const staff = createStaffAuth({ db });
  const account = staff.createUser({
    username: 'owner-shadow',
    displayName: 'Old platform owner staff record',
    role: 'admin',
    password: 'separate-migration-password-123',
  }, 'migration fixture');
  db.exec(`ALTER TABLE staff_users ADD COLUMN platform_owner_id TEXT;
    CREATE UNIQUE INDEX staff_platform_identity ON staff_users(platform_owner_id) WHERE platform_owner_id IS NOT NULL;`);
  db.prepare('UPDATE staff_users SET platform_owner_id=? WHERE id=?').run(ownerId, account.user.id);
  if (referenced) {
    db.exec(`CREATE TABLE retained_case_history (
      id INTEGER PRIMARY KEY, staff_user_id INTEGER NOT NULL REFERENCES staff_users(id) ON DELETE RESTRICT
    )`);
    db.prepare('INSERT INTO retained_case_history(staff_user_id) VALUES(?)').run(account.user.id);
  }
  db.prepare("DELETE FROM schema_migrations WHERE id='0016_remove_platform_owner_shadow_accounts'").run();
  appendAudit(db, { actor: `staff:${account.user.id}`, event: 'migration.fixture.event', at: createdAt });
  return { db, staffUserId: account.user.id };
}

test('agency storage retires an owner shadow account and keeps its audit chain', (t) => {
  const directory = mkdtempSync(join(tmpdir(), 'agency-owner-shadow-'));
  const path = join(directory, 'agency.db');
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const legacy = createLegacyAgencyDatabase(path);
  legacy.db.close();

  const migrated = openDatabase(path);
  t.after(() => migrated.close());
  const columns = migrated.prepare('PRAGMA table_info(staff_users)').all().map((column) => column.name);
  assert.equal(columns.includes('platform_owner_id'), false);
  assert.equal(migrated.prepare('SELECT COUNT(*) AS n FROM staff_users WHERE id=?').get(legacy.staffUserId).n, 0);
  const retirement = migrated.prepare(`SELECT actor, details_json FROM audit_log
    WHERE event='platform.agency_shadow_account.retired'`).get();
  assert.equal(retirement.actor, `platform-owner:${ownerId}`);
  assert.deepEqual(JSON.parse(retirement.details_json), { legacyStaffUserId: legacy.staffUserId });
  assert.equal(verifyAuditLog(migrated).ok, true);
});

test('agency storage refuses to delete an owner shadow account referenced by case history', (t) => {
  const directory = mkdtempSync(join(tmpdir(), 'agency-owner-shadow-reference-'));
  const path = join(directory, 'agency.db');
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const legacy = createLegacyAgencyDatabase(path, { referenced: true });
  const before = legacy.db.prepare('SELECT hash FROM audit_log ORDER BY seq DESC LIMIT 1').get().hash;
  legacy.db.close();

  assert.throws(() => openDatabase(path), /still referenced by retained_case_history/);
  const unchanged = new DatabaseSync(path);
  t.after(() => unchanged.close());
  assert.equal(unchanged.prepare('SELECT COUNT(*) AS n FROM staff_users WHERE id=? AND platform_owner_id=?')
    .get(legacy.staffUserId, ownerId).n, 1);
  assert.equal(unchanged.prepare('SELECT hash FROM audit_log ORDER BY seq DESC LIMIT 1').get().hash, before);
  assert.equal(unchanged.prepare("SELECT COUNT(*) AS n FROM schema_migrations WHERE id='0016_remove_platform_owner_shadow_accounts'").get().n, 0);
});
