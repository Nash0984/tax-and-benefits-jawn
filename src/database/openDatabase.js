import { DatabaseSync } from 'node:sqlite';
import { SUPPORT_SCHEMA } from '../support/supportSchema.js';
import { PARTNER_EVALUATION_SCHEMA } from '../rules/partnerEvaluationSchema.js';
import { PARTNER_MEMBERSHIP_SCHEMA } from '../partners/partnerMembershipSchema.js';
import { PROGRAM_CASE_SCHEMA } from '../programs/programCaseSchema.js';
import { PARTNER_KEYS_SCHEMA } from '../partners/partnerKeys.js';
import { QC_CORRECTION_SCHEMA } from '../eligibility/qcCorrectionSchema.js';
import { PUBLIC_BENEFIT_INTERVIEW_SCHEMA, RESIDENT_BENEFIT_INTERVIEW_SCHEMA } from '../resident/benefitInterviewSchema.js';
import { RESIDENT_CASE_LINK_SCHEMA } from '../resident/residentCaseLinkSchema.js';
import { STAFF_PROGRAM_ACCESS_SCHEMA } from '../auth/staffProgramAccess.js';
import { SHARED_POLICY_TEST_SCHEMA } from '../rules/shared/service.js';
import { PROGRAM_REFERENCE_RELEASE_SCHEMA } from '../rules/programReferenceReleaseJournal.js';
import { PROGRAM_REFERENCE_PUBLISHER_SCHEMA } from '../rules/programReferencePublisherGrants.js';
import { FEDERAL_SNAP_SCREENING_REFERENCE_SCHEMA } from '../rules/snapScreeningReferenceStore.js';
import { JURISDICTION_INCOME_SCHEMA } from '../rules/jurisdictionIncomeRules.js';
import { AGENCY_BRANDING_SCHEMA } from '../branding/agencyBranding.js';
import { AGENCY_INVITATION_SENDER_SCHEMA } from '../messaging/agencyInvitationSender.js';
import { VITA_PRACTICE_SCHEMA } from '../referrals/vitaPracticeService.js';
import { VITA_REFERRAL_SENDER_SCHEMA } from '../referrals/jawnVitaReferralSender.js';
import { IEE_VITA_REFERRAL_SCHEMA } from '../referrals/jawnIeeReferralReceiver.js';
import { initializeDatabase } from './initializeDatabase.js';
import { migrateLegacyDatabaseSchema } from './schemaMigrations.js';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS cases (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  application_number TEXT NOT NULL UNIQUE,
  household_name TEXT NOT NULL,
  applied_on TEXT NOT NULL,
  due_on TEXT NOT NULL,
  household_size INTEGER NOT NULL CHECK (household_size >= 1),
  has_elderly_or_disabled INTEGER NOT NULL DEFAULT 0 CHECK (has_elderly_or_disabled IN (0, 1)),
  categorically_eligible INTEGER NOT NULL DEFAULT 0 CHECK (categorically_eligible IN (0, 1)),
  unearned_income INTEGER NOT NULL DEFAULT 0 CHECK (unearned_income >= 0),
  shelter_costs INTEGER NOT NULL DEFAULT 0 CHECK (shelter_costs >= 0),
  dependent_care INTEGER NOT NULL DEFAULT 0 CHECK (dependent_care >= 0),
  medical_expenses INTEGER NOT NULL DEFAULT 0 CHECK (medical_expenses >= 0),
  reported_monthly_income INTEGER NOT NULL CHECK (reported_monthly_income >= 0),
  is_synthetic INTEGER NOT NULL DEFAULT 0 CHECK (is_synthetic IN (0, 1)),
  status TEXT NOT NULL CHECK (status IN ('awaiting_applicant', 'needs_confirmation', 'ready', 'decided', 'with_supervisor')),
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS income_records (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  case_id INTEGER NOT NULL UNIQUE REFERENCES cases (id),
  source TEXT NOT NULL CHECK (source IN ('employer_record', 'pay_statement')),
  employer_name TEXT,
  found_monthly INTEGER CHECK (found_monthly IS NULL OR found_monthly >= 0),
  submitted_at TEXT NOT NULL,
  confirmed_by TEXT,
  confirmed_at TEXT
);

CREATE TABLE IF NOT EXISTS income_consents (
  id TEXT PRIMARY KEY,
  case_id INTEGER NOT NULL REFERENCES cases (id),
  program TEXT NOT NULL CHECK (program = 'SNAP'),
  source_mode TEXT NOT NULL CHECK (source_mode IN ('synthetic_payroll', 'uploaded_document')),
  consent_version TEXT NOT NULL,
  consent_text TEXT NOT NULL,
  provider_id TEXT,
  provider_name TEXT,
  provider_model_id TEXT,
  rules_provider_id TEXT,
  rules_model_id TEXT,
  accepted_at TEXT NOT NULL,
  revoked_at TEXT
);

CREATE INDEX IF NOT EXISTS income_consents_case ON income_consents (case_id, accepted_at);
CREATE TABLE IF NOT EXISTS income_processing_locks (
  case_id INTEGER PRIMARY KEY REFERENCES cases (id),
  token TEXT NOT NULL,
  expires_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS ai_income_actions (
  id TEXT PRIMARY KEY,
  case_id INTEGER NOT NULL REFERENCES cases (id),
  consent_id TEXT NOT NULL REFERENCES income_consents (id),
  program TEXT NOT NULL CHECK (program = 'SNAP'),
  provider_id TEXT NOT NULL,
  model_id TEXT NOT NULL,
  policy_revision INTEGER NOT NULL,
  prompt_version TEXT NOT NULL,
  prompt_hash TEXT NOT NULL,
  instructions_text TEXT NOT NULL,
  schema_version TEXT NOT NULL,
  input_manifest_json TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('started', 'succeeded', 'failed')),
  output_json TEXT CHECK (output_json IS NULL OR length(output_json) <= 65536),
  output_hash TEXT,
  error_code TEXT,
  started_at TEXT NOT NULL,
  completed_at TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS ai_income_action_inflight ON ai_income_actions (case_id) WHERE status = 'started';

CREATE TABLE IF NOT EXISTS policy_revisions (
  id TEXT PRIMARY KEY,
  agency_id TEXT NOT NULL,
  program TEXT NOT NULL CHECK (program = 'SNAP'),
  rule_set_id TEXT NOT NULL,
  policy_json TEXT NOT NULL CHECK (length(policy_json) <= 65536),
  policy_hash TEXT NOT NULL,
  sources_json TEXT NOT NULL,
  supersedes_json TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('staged', 'tested', 'activated', 'superseded')),
  latest_test_id TEXT,
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  activated_by TEXT,
  activated_at TEXT,
  source_review_note TEXT
);
CREATE INDEX IF NOT EXISTS policy_revisions_order ON policy_revisions (created_at, id);
CREATE INDEX IF NOT EXISTS policy_revisions_status ON policy_revisions (program, status);

CREATE TABLE IF NOT EXISTS policy_test_runs (
  id TEXT PRIMARY KEY,
  agency_id TEXT NOT NULL,
  policy_revision_id TEXT NOT NULL REFERENCES policy_revisions(id),
  policy_hash TEXT NOT NULL,
  baseline_manifest_json TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('started', 'completed', 'failed')),
  llm_status TEXT NOT NULL CHECK (llm_status IN ('pending', 'disabled', 'completed', 'failed', 'not_called')),
  llm_provider_id TEXT,
  llm_model_id TEXT,
  prompt_version TEXT,
  prompt_hash TEXT,
  instructions_text TEXT,
  llm_input_json TEXT CHECK (llm_input_json IS NULL OR length(llm_input_json) <= 65536),
  llm_output_json TEXT CHECK (llm_output_json IS NULL OR length(llm_output_json) <= 65536),
  llm_output_hash TEXT,
  llm_authority_json TEXT,
  artifact_json TEXT CHECK (artifact_json IS NULL OR length(artifact_json) <= 16777216),
  artifact_hash TEXT,
  error_code TEXT,
  actor TEXT NOT NULL,
  started_at TEXT NOT NULL,
  completed_at TEXT
);
CREATE INDEX IF NOT EXISTS policy_test_runs_revision ON policy_test_runs (policy_revision_id, started_at);

-- Income-evidence policy history is isolated from benefit policy packages and
-- contains synthetic test facts only, never applicant or case identifiers.
CREATE TABLE IF NOT EXISTS income_policy_revisions (
  id TEXT PRIMARY KEY,
  agency_id TEXT NOT NULL,
  program TEXT NOT NULL CHECK (program = 'SNAP'),
  policy_id TEXT NOT NULL,
  policy_json TEXT NOT NULL CHECK (length(policy_json) <= 65536),
  policy_hash TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('staged', 'tested', 'activated', 'superseded')),
  latest_test_id TEXT,
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  activated_by TEXT,
  activated_at TEXT,
  source_review_note TEXT,
  UNIQUE (agency_id, policy_id)
);
CREATE INDEX IF NOT EXISTS income_policy_revisions_order ON income_policy_revisions (agency_id, created_at, id);
CREATE INDEX IF NOT EXISTS income_policy_revisions_active ON income_policy_revisions (agency_id, program, status, activated_at);

CREATE TABLE IF NOT EXISTS income_policy_test_runs (
  id TEXT PRIMARY KEY,
  agency_id TEXT NOT NULL,
  policy_revision_id TEXT NOT NULL REFERENCES income_policy_revisions(id),
  policy_hash TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('started', 'completed', 'failed')),
  synthetic_only INTEGER NOT NULL DEFAULT 1 CHECK (synthetic_only = 1),
  artifact_json TEXT CHECK (artifact_json IS NULL OR length(artifact_json) <= 16777216),
  artifact_hash TEXT,
  error_code TEXT,
  actor TEXT NOT NULL,
  started_at TEXT NOT NULL,
  completed_at TEXT
);
CREATE INDEX IF NOT EXISTS income_policy_test_revision ON income_policy_test_runs (policy_revision_id, started_at);

-- Document-retention policies are independently versioned by program and
-- jurisdiction. They do not inherit or mutate income-evidence policies.
CREATE TABLE IF NOT EXISTS document_retention_policy_revisions (
  id TEXT PRIMARY KEY,
  agency_id TEXT NOT NULL,
  program TEXT NOT NULL CHECK (program IN ('SNAP', 'MEDICAID', 'TAX')),
  policy_id TEXT NOT NULL,
  policy_json TEXT NOT NULL CHECK (length(policy_json) <= 65536),
  policy_hash TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('staged', 'activated', 'superseded')),
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  activated_by TEXT,
  activated_at TEXT,
  source_review_note TEXT,
  UNIQUE (agency_id, program, policy_id)
);
CREATE INDEX IF NOT EXISTS document_retention_policy_order
  ON document_retention_policy_revisions (agency_id, program, created_at, id);
CREATE INDEX IF NOT EXISTS document_retention_policy_active
  ON document_retention_policy_revisions (agency_id, program, status, activated_at);

CREATE TABLE IF NOT EXISTS rules_engine_runs (
  id TEXT PRIMARY KEY,
  case_id INTEGER NOT NULL REFERENCES cases (id),
  program TEXT NOT NULL CHECK (program = 'SNAP'),
  kind TEXT NOT NULL CHECK (kind IN ('snap', 'income', 'candidate')),
  input_hash TEXT NOT NULL,
  input_json TEXT NOT NULL,
  reference_json TEXT NOT NULL,
  compiler_version TEXT NOT NULL,
  rule_version TEXT NOT NULL,
  policy_revision INTEGER NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('started', 'completed', 'failed')),
  solver_json TEXT,
  llm_status TEXT NOT NULL,
  provider_id TEXT,
  model_id TEXT,
  prompt_version TEXT,
  prompt_hash TEXT,
  instructions_text TEXT,
  llm_input_json TEXT,
  llm_authority_json TEXT,
  llm_output_json TEXT,
  llm_output_hash TEXT,
  error_code TEXT,
  assistance_error_code TEXT,
  started_at TEXT NOT NULL,
  completed_at TEXT
);
CREATE INDEX IF NOT EXISTS rules_engine_case ON rules_engine_runs (case_id, kind, started_at);

CREATE TABLE IF NOT EXISTS income_verification_runs (
  id TEXT PRIMARY KEY,
  case_id INTEGER NOT NULL REFERENCES cases (id),
  program TEXT NOT NULL CHECK (program = 'SNAP'),
  source_adapter_id TEXT,
  source_record_id TEXT,
  outcome TEXT NOT NULL CHECK (outcome IN ('verified', 'conflict', 'unknown')),
  reason_code TEXT NOT NULL,
  rule_version TEXT NOT NULL,
  consent_id TEXT REFERENCES income_consents (id),
  extraction_status TEXT NOT NULL CHECK (extraction_status IN ('not_used', 'not_configured', 'candidate', 'failed', 'manual_review')),
  evidence_json TEXT NOT NULL,
  checks_json TEXT NOT NULL,
  reviewed_by TEXT,
  reviewed_at TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS income_verification_case ON income_verification_runs (case_id, created_at);

CREATE TABLE IF NOT EXISTS documents (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  case_id INTEGER NOT NULL REFERENCES cases (id),
  original_name TEXT NOT NULL,
  content_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  sha256 TEXT NOT NULL,
  stored_name TEXT NOT NULL,
  uploaded_at TEXT NOT NULL,
  program TEXT NOT NULL DEFAULT 'SNAP',
  jurisdiction_code TEXT NOT NULL DEFAULT 'US',
  consent_id TEXT REFERENCES income_consents (id),
  retention_policy_id TEXT,
  retention_expires_at TEXT,
  access_blocked_at TEXT
);

CREATE TABLE IF NOT EXISTS decisions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  case_id INTEGER NOT NULL REFERENCES cases (id),
  action TEXT NOT NULL CHECK (action IN ('approve', 'deny')),
  amount INTEGER NOT NULL CHECK (amount >= 0),
  rule_set_id TEXT NOT NULL,
  outcome TEXT NOT NULL,
  inputs_json TEXT NOT NULL,
  steps_json TEXT NOT NULL,
  decided_by TEXT NOT NULL,
  decided_at TEXT NOT NULL,
  idempotency_key TEXT NOT NULL UNIQUE,
  rules_run_id TEXT REFERENCES rules_engine_runs (id),
  reopened_at TEXT,
  reopened_by TEXT,
  reopen_reason TEXT
);

CREATE TABLE IF NOT EXISTS escalations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  case_id INTEGER NOT NULL REFERENCES cases (id),
  previous_status TEXT NOT NULL,
  reason TEXT NOT NULL,
  sent_by TEXT NOT NULL,
  sent_at TEXT NOT NULL,
  released_by TEXT,
  released_at TEXT
);

CREATE TABLE IF NOT EXISTS partners (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  partner_type TEXT NOT NULL,
  public_key_pem TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('approved', 'suspended')),
  address TEXT,
  contact_name TEXT,
  contact_email TEXT,
  contact_phone TEXT,
  registered_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS partner_consents (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  person_id TEXT NOT NULL,
  partner_id TEXT NOT NULL REFERENCES partners (id),
  consent_reference TEXT NOT NULL,
  granted_at TEXT NOT NULL,
  expires_at TEXT,
  revoked_at TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS partner_consents_reference ON partner_consents (consent_reference);

CREATE TABLE IF NOT EXISTS partner_records (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  partner_id TEXT NOT NULL REFERENCES partners (id),
  record_id TEXT NOT NULL,
  person_id TEXT NOT NULL,
  record_type TEXT NOT NULL CHECK (record_type IN ('hours', 'exemption')),
  program TEXT NOT NULL DEFAULT 'snap' CHECK (program IN ('snap', 'medicaid')),
  month TEXT,
  activity TEXT,
  activity_description TEXT,
  hours INTEGER CHECK (hours IS NULL OR hours >= 0),
  exemption_code TEXT,
  starts_on TEXT,
  ends_on TEXT,
  consent_reference TEXT,
  issued_at TEXT NOT NULL,
  received_at TEXT NOT NULL,
  record_json TEXT NOT NULL,
  signature TEXT NOT NULL,
  replaces_record_id TEXT,
  superseded_by TEXT,
  review_status TEXT NOT NULL DEFAULT 'pending' CHECK (review_status IN ('pending', 'approved', 'declined')),
  reviewed_by TEXT,
  reviewed_at TEXT,
  review_note TEXT,
  UNIQUE (partner_id, record_id)
);

CREATE INDEX IF NOT EXISTS partner_records_person ON partner_records (person_id);

CREATE TABLE IF NOT EXISTS staff_users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('caseworker', 'admin')),
  is_owner INTEGER NOT NULL DEFAULT 0 CHECK (is_owner IN (0, 1) AND (is_owner = 0 OR role = 'admin')),
  clerk_user_id TEXT,
  password_hash TEXT NOT NULL,
  must_change_password INTEGER NOT NULL DEFAULT 0,
  failed_attempts INTEGER NOT NULL DEFAULT 0,
  locked_until TEXT,
  disabled_at TEXT,
  created_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS staff_single_owner ON staff_users(is_owner) WHERE is_owner = 1;
CREATE UNIQUE INDEX IF NOT EXISTS staff_clerk_identity ON staff_users(clerk_user_id) WHERE clerk_user_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS staff_sessions (
  token_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES staff_users (id),
  created_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS staff_owner_setup (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  code_hash TEXT NOT NULL,
  expires_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS staff_clerk_links (
  user_id INTEGER PRIMARY KEY REFERENCES staff_users(id),
  code_hash TEXT NOT NULL UNIQUE,
  expires_at TEXT NOT NULL,
  email_hash TEXT
);

CREATE TABLE IF NOT EXISTS person_codes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  person_id TEXT NOT NULL,
  code_hash TEXT NOT NULL,
  issued_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  used_at TEXT
);

CREATE INDEX IF NOT EXISTS person_codes_person ON person_codes (person_id);

CREATE TABLE IF NOT EXISTS person_access (
  person_id TEXT PRIMARY KEY,
  failed_attempts INTEGER NOT NULL DEFAULT 0,
  locked_until TEXT
);

CREATE TABLE IF NOT EXISTS person_sessions (
  token_hash TEXT PRIMARY KEY,
  person_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS applicant_codes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  case_id INTEGER NOT NULL REFERENCES cases (id),
  code_hash TEXT NOT NULL,
  issued_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  used_at TEXT,
  revoked_at TEXT
);
CREATE INDEX IF NOT EXISTS applicant_codes_case ON applicant_codes (case_id);

CREATE TABLE IF NOT EXISTS applicant_access (
  case_id INTEGER PRIMARY KEY REFERENCES cases (id),
  failed_attempts INTEGER NOT NULL DEFAULT 0,
  locked_until TEXT
);

CREATE TABLE IF NOT EXISTS applicant_sessions (
  token_hash TEXT PRIMARY KEY,
  case_id INTEGER NOT NULL REFERENCES cases (id),
  created_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS applicant_sessions_case ON applicant_sessions (case_id);

-- Resident membership is separate from staff grants and platform ownership.
-- Case access is explicit and may be linked only after the resident proves
-- control with the existing agency-issued, expiring, single-use code.
CREATE TABLE IF NOT EXISTS resident_memberships (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  clerk_user_id TEXT NOT NULL,
  agency_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  disabled_at TEXT,
  UNIQUE (clerk_user_id, agency_id)
);
CREATE INDEX IF NOT EXISTS resident_memberships_agency ON resident_memberships (agency_id, created_at);

CREATE TABLE IF NOT EXISTS resident_case_links (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  membership_id INTEGER NOT NULL REFERENCES resident_memberships(id),
  case_kind TEXT NOT NULL CHECK (case_kind IN ('income', 'program-case')),
  case_key TEXT NOT NULL,
  proofed_at TEXT NOT NULL,
  proof_method TEXT NOT NULL DEFAULT 'legacy_unverified'
    CHECK (proof_method IN ('legacy_unverified', 'applicant_access_code', 'person_access_code', 'signed_filing')),
  created_at TEXT NOT NULL,
  disabled_at TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS resident_case_links_active_case
  ON resident_case_links (case_kind, case_key) WHERE disabled_at IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS resident_case_links_active_member
  ON resident_case_links (membership_id, case_kind, case_key) WHERE disabled_at IS NULL;
CREATE INDEX IF NOT EXISTS resident_case_links_membership
  ON resident_case_links (membership_id, case_kind, disabled_at);

-- Synthetic-only messaging configuration and operation metadata. No message bodies or codes.
CREATE TABLE IF NOT EXISTS code_delivery_policy (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  policy_json TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS code_delivery_destinations (
  id TEXT PRIMARY KEY,
  case_id INTEGER NOT NULL REFERENCES cases (id),
  channel TEXT NOT NULL CHECK (channel IN ('email', 'sms')),
  destination TEXT,
  status TEXT NOT NULL CHECK (status IN ('pending', 'verified', 'withdrawn', 'expired')),
  created_at TEXT NOT NULL,
  verified_at TEXT,
  verified_by INTEGER,
  consent_at TEXT,
  consent_version TEXT
);
CREATE INDEX IF NOT EXISTS delivery_destinations_case ON code_delivery_destinations (case_id);
CREATE TABLE IF NOT EXISTS code_deliveries (
  id TEXT PRIMARY KEY,
  case_id INTEGER NOT NULL REFERENCES cases (id),
  destination_id TEXT NOT NULL REFERENCES code_delivery_destinations (id),
  destination_hash TEXT NOT NULL,
  actor_id INTEGER NOT NULL,
  credential_id INTEGER REFERENCES applicant_codes (id),
  operation_key TEXT NOT NULL UNIQUE,
  request_hash TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending', 'simulated_delivered', 'failed', 'unknown', 'cancelled')),
  reason TEXT NOT NULL,
  policy_revision INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  provider_reference TEXT
);
CREATE INDEX IF NOT EXISTS code_deliveries_window ON code_deliveries (created_at);

-- Provider routing is stored per agency database. It contains no API credentials
-- and cannot affect staff authentication or program rule configuration.
CREATE TABLE IF NOT EXISTS ai_provider_policy (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  policy_json TEXT NOT NULL,
  revision INTEGER NOT NULL CHECK (revision >= 1),
  updated_at TEXT NOT NULL,
  updated_by TEXT NOT NULL
);

-- Agency-wide settings that only the owner can change. Each key is checked by the code that reads it.
CREATE TABLE IF NOT EXISTS agency_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  updated_by TEXT NOT NULL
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
`;

export function openDatabase(path) {
  const db = new DatabaseSync(path);
  try {
    if (path !== ':memory:') db.exec('PRAGMA journal_mode = WAL');
    migrateLegacyDatabaseSchema(db);
    initializeDatabase(db, [
      SCHEMA,
      STAFF_PROGRAM_ACCESS_SCHEMA,
      SHARED_POLICY_TEST_SCHEMA,
      SUPPORT_SCHEMA,
      PARTNER_EVALUATION_SCHEMA,
      PARTNER_MEMBERSHIP_SCHEMA,
      PROGRAM_CASE_SCHEMA,
      PARTNER_KEYS_SCHEMA,
      QC_CORRECTION_SCHEMA,
      RESIDENT_CASE_LINK_SCHEMA,
      RESIDENT_BENEFIT_INTERVIEW_SCHEMA,
      PUBLIC_BENEFIT_INTERVIEW_SCHEMA,
      PROGRAM_REFERENCE_RELEASE_SCHEMA,
      PROGRAM_REFERENCE_PUBLISHER_SCHEMA,
      FEDERAL_SNAP_SCREENING_REFERENCE_SCHEMA,
      JURISDICTION_INCOME_SCHEMA,
      AGENCY_BRANDING_SCHEMA,
      AGENCY_INVITATION_SENDER_SCHEMA,
      VITA_PRACTICE_SCHEMA,
      VITA_REFERRAL_SENDER_SCHEMA,
      IEE_VITA_REFERRAL_SCHEMA,
    ]);
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}

// Runs the work and saves every change together, or none of them if it throws.
export function withTransaction(db, work) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = work();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}
