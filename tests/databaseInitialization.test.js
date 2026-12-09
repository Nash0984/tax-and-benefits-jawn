import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { openDatabase } from '../src/database/openDatabase.js';

test('one current agency schema creates the complete tables without migration history', (t) => {
  const db = openDatabase(':memory:');
  t.after(() => db.close());

  const tables = new Set(db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map(({ name }) => name));
  for (const table of [
    'cases', 'program_cases', 'program_case_lifecycle_events', 'resident_benefit_interviews',
    'public_benefit_interviews', 'partner_keys',
  ]) assert.ok(tables.has(table), `missing current agency table: ${table}`);
  assert.ok(!tables.has('schema_migrations'));

  const fields = (table) => new Set(db.prepare(`PRAGMA table_info(${table})`).all().map(({ name }) => name));
  assert.ok(fields('staff_users').has('clerk_user_id'));
  assert.ok(fields('staff_users').has('is_owner'));
  assert.ok(fields('partner_records').has('review_status'));
  assert.ok(fields('partner_records').has('program'));
  assert.ok(fields('resident_case_links').has('proof_method'));
  assert.ok(fields('resident_benefit_interviews').has('identity_proof_case_id'));
  assert.ok(fields('program_policy_tests').has('evidence_json'));
  assert.ok(fields('program_policy_versions').has('reference_json'));
  assert.ok(fields('rules_engine_runs').has('assistance_error_code'));
});

test('reopening applies the same agency schema and preserves development records', (t) => {
  const directory = mkdtempSync(join(tmpdir(), 'database-initialization-data-'));
  const path = join(directory, 'agency.db');
  t.after(() => rmSync(directory, { recursive: true, force: true }));

  const first = openDatabase(path);
  first.prepare(`INSERT INTO partners
    (id,name,partner_type,public_key_pem,status,registered_at)
    VALUES ('partner-fixture','Fictional Partner','community_organization','test-key','approved','2026-12-01T00:00:00.000Z')`).run();
  first.close();

  const reopened = openDatabase(path);
  t.after(() => reopened.close());
  assert.equal(reopened.prepare('SELECT name FROM partners WHERE id=?').get('partner-fixture').name, 'Fictional Partner');
  assert.equal(reopened.prepare("SELECT COUNT(*) AS count FROM sqlite_master WHERE type='table' AND name='schema_migrations'").get().count, 0);
  assert.deepEqual(reopened.prepare('PRAGMA foreign_key_check').all(), []);
});
