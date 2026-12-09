import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { openPlatformDatabase } from '../src/platform/platformOwner.js';

function tableNames(db) {
  return new Set(db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map(({ name }) => name));
}

test('the platform database opens from one current schema and one idempotent registry seed', (t) => {
  const db = openPlatformDatabase(':memory:');
  t.after(() => db.close());
  const tables = tableNames(db);

  for (const name of [
    'platform_owner_accounts', 'platform_agency_registry', 'platform_agency_program_relationships',
    'platform_agency_jurisdiction_authorities', 'platform_agency_rule_attributions',
    'platform_authority_record', 'platform_rule_source', 'program_parameter_candidate_batches',
    'verified_program_references', 'program_reference_releases', 'program_reference_publishers',
    'adaptive_interview_drafts', 'workspace_preferences',
  ]) assert.ok(tables.has(name), `missing current platform table: ${name}`);

  assert.ok(!tables.has('platform_schema_migrations'));
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM platform_agency_registry').get().count, 5);
  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
});

test('reopening keeps platform-owned records and does not duplicate the agency baseline', (t) => {
  const directory = mkdtempSync(join(tmpdir(), 'platform-bootstrap-'));
  const path = join(directory, 'platform.db');
  t.after(() => rmSync(directory, { recursive: true, force: true }));

  const first = openPlatformDatabase(path);
  first.prepare(`INSERT INTO platform_owner_accounts
    (id,clerk_id,owner_type,created_at) VALUES ('owner-fixture','user_fixture','initial','2026-12-01T00:00:00.000Z')`).run();
  const agencyCount = first.prepare('SELECT COUNT(*) AS count FROM platform_agency_registry').get().count;
  first.close();

  const reopened = openPlatformDatabase(path);
  t.after(() => reopened.close());
  assert.equal(reopened.prepare('SELECT clerk_id FROM platform_owner_accounts WHERE id=?').get('owner-fixture').clerk_id, 'user_fixture');
  assert.equal(reopened.prepare('SELECT COUNT(*) AS count FROM platform_agency_registry').get().count, agencyCount);
  assert.ok(!tableNames(reopened).has('platform_schema_migrations'));
  assert.deepEqual(reopened.prepare('PRAGMA foreign_key_check').all(), []);
});
