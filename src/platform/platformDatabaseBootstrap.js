import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { ADAPTIVE_INTERVIEW_DRAFT_SCHEMA } from '../interviews/adaptiveInterviewDraftService.js';
import { WORKSPACE_PREFERENCES_SCHEMA } from '../auth/workspacePreferences.js';
import { PROGRAM_REFERENCE_STORE_SCHEMA } from '../rules/programReferenceStore.js';
import { PROGRAM_REFERENCE_RELEASE_SCHEMA } from '../rules/programReferenceReleaseJournal.js';
import { PROGRAM_REFERENCE_PUBLISHER_SCHEMA } from '../rules/programReferencePublisherGrants.js';
import { PROGRAM_REFERENCE_SUGGESTION_SCHEMA } from '../programs/programCaseSchema.js';
import { PLATFORM_AUTHORITY_SCHEMA } from './authorityRegistry.js';
import { PLATFORM_CONTACT_PROVIDER_SCHEMA } from './contactCenterProviderSchema.js';

const registrySchema = readFileSync(fileURLToPath(new URL('./migrations/0001_agency_registry_schema.sql', import.meta.url)), 'utf8');
const registrySeed = readFileSync(fileURLToPath(new URL('./migrations/0002_pennsylvania_agency_seed.sql', import.meta.url)), 'utf8');

const PLATFORM_CORE_SCHEMA = `
CREATE TABLE IF NOT EXISTS platform_owner_accounts (
  id TEXT PRIMARY KEY,
  clerk_id TEXT NOT NULL UNIQUE,
  owner_type TEXT NOT NULL CHECK(owner_type IN ('initial','additional')),
  created_at TEXT NOT NULL,
  created_by TEXT REFERENCES platform_owner_accounts(id),
  revoked_at TEXT
);
CREATE TABLE IF NOT EXISTS platform_setup (
  id INTEGER PRIMARY KEY CHECK(id=1),
  code_hash TEXT NOT NULL,
  expires_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS audit_log (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  at TEXT NOT NULL,
  actor TEXT NOT NULL,
  event TEXT NOT NULL,
  case_id INTEGER,
  details_json TEXT NOT NULL,
  previous_hash TEXT NOT NULL,
  hash TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS platform_rule_source (
  id TEXT PRIMARY KEY,
  catalog_key TEXT NOT NULL,
  repository TEXT NOT NULL,
  branch TEXT NOT NULL,
  commit_sha TEXT NOT NULL,
  title TEXT NOT NULL,
  category TEXT NOT NULL,
  programs_json TEXT NOT NULL,
  jurisdiction_scope TEXT NOT NULL,
  paths_json TEXT NOT NULL,
  notes TEXT NOT NULL,
  source_review_status TEXT NOT NULL CHECK(source_review_status IN ('unreviewed','primary_source_checked','candidate_only','do_not_use')),
  transfer_status TEXT NOT NULL CHECK(transfer_status IN ('not_started','selected','ported','deferred')),
  primary_source_url TEXT NOT NULL DEFAULT '',
  citation TEXT NOT NULL DEFAULT '',
  review_note TEXT NOT NULL DEFAULT '',
  transfer_reference TEXT NOT NULL DEFAULT '',
  source_reviewed_by TEXT,
  source_reviewed_at TEXT,
  updated_at TEXT NOT NULL,
  is_current INTEGER NOT NULL DEFAULT 1 CHECK(is_current IN (0,1))
);
CREATE INDEX IF NOT EXISTS platform_rule_source_current
  ON platform_rule_source(is_current, repository, title);
CREATE INDEX IF NOT EXISTS platform_rule_source_catalog_key
  ON platform_rule_source(catalog_key, commit_sha);
`;

export function bootstrapPlatformDatabase(db) {
  db.exec('PRAGMA foreign_keys = ON; DROP TABLE IF EXISTS platform_schema_migrations; BEGIN IMMEDIATE');
  try {
    for (const schema of [
      PLATFORM_CORE_SCHEMA,
      PLATFORM_CONTACT_PROVIDER_SCHEMA,
      PLATFORM_AUTHORITY_SCHEMA,
      ADAPTIVE_INTERVIEW_DRAFT_SCHEMA,
      WORKSPACE_PREFERENCES_SCHEMA,
      PROGRAM_REFERENCE_STORE_SCHEMA,
      PROGRAM_REFERENCE_RELEASE_SCHEMA,
      PROGRAM_REFERENCE_PUBLISHER_SCHEMA,
      PROGRAM_REFERENCE_SUGGESTION_SCHEMA,
      registrySchema,
      registrySeed,
    ]) {
      db.exec(schema);
    }
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}
