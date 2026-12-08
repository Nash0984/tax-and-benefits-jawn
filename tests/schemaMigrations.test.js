import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { listAppliedMigrations, openDatabase } from '../src/database/openDatabase.js';

const EXPECTED_IDS = [
  '0001_case_household_size_range',
  '0002_program_case_schema',
  '0003_resident_case_link_schema',
  '0004_benefit_interview_schema',
  '0005_partner_record_review_columns',
  '0006_partner_consent_expiry',
  '0007_partner_consent_references',
  '0008_income_consent_provider_columns',
  '0009_support_inbound_columns',
  '0010_document_retention_columns',
  '0011_staff_identity_columns',
  '0012_code_revocation_and_email_hash_columns',
  '0013_partner_keys',
  '0014_partner_record_program',
  '0015_public_benefit_interview_schema',
  '0016_remove_platform_owner_shadow_accounts',
];

function databasePath() {
  return join(mkdtempSync(join(tmpdir(), 'schema-migrations-')), 'app.db');
}

test('a new database records every schema change in order', () => {
  const db = openDatabase(':memory:');
  assert.deepEqual(listAppliedMigrations(db).map((row) => row.id), EXPECTED_IDS);
});

test('reopening a database does not run or record a change again', () => {
  const path = databasePath();
  const first = openDatabase(path);
  const before = listAppliedMigrations(first);
  first.close();
  const second = openDatabase(path);
  assert.deepEqual(listAppliedMigrations(second), before);
  second.close();
});

test('a database from before the migration table keeps its data and is brought under it', () => {
  const path = databasePath();
  const old = openDatabase(path);
  old.prepare("INSERT INTO partners (id, name, partner_type, public_key_pem, status, registered_at) VALUES ('p1', 'Food bank', 'food_bank', 'key', 'approved', '2026-11-29T00:00:00Z')").run();
  old.exec('DROP TABLE schema_migrations');
  old.close();
  const reopened = openDatabase(path);
  assert.deepEqual(listAppliedMigrations(reopened).map((row) => row.id), EXPECTED_IDS);
  assert.equal(reopened.prepare("SELECT name FROM partners WHERE id = 'p1'").get().name, 'Food bank');
  reopened.close();
});

test('a change missing from the record runs again on the next open and is recorded', () => {
  const path = databasePath();
  const db = openDatabase(path);
  db.exec("DELETE FROM schema_migrations WHERE id = '0012_code_revocation_and_email_hash_columns'");
  db.close();
  const reopened = openDatabase(path);
  assert.ok(listAppliedMigrations(reopened).some((row) => row.id === '0012_code_revocation_and_email_hash_columns'));
  reopened.close();
});
