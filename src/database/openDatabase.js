import { DatabaseSync } from 'node:sqlite';
import { randomUUID } from 'node:crypto';
import { appendAudit, verifyAuditLog } from '../audit/auditLog.js';
import { SUPPORT_SCHEMA } from '../support/supportSchema.js';
import { PARTNER_EVALUATION_SCHEMA } from '../rules/partnerEvaluationSchema.js';
import { PARTNER_MEMBERSHIP_SCHEMA } from '../partners/partnerMembershipSchema.js';
import { migrateProgramCaseSchema } from '../programs/programCaseSchema.js';
import { migratePartnerKeySchema } from '../partners/partnerKeys.js';
import { QC_CORRECTION_SCHEMA } from '../eligibility/qcCorrectionSchema.js';
import { migrateBenefitInterviewSchema, migratePublicBenefitInterviewSchema } from '../resident/benefitInterviewSchema.js';
import { migrateResidentCaseLinkSchema } from '../resident/residentCaseLinkSchema.js';
import { STAFF_PROGRAM_ACCESS_SCHEMA } from '../auth/staffProgramAccess.js';
import { SHARED_POLICY_TEST_SCHEMA } from '../rules/shared/service.js';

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

CREATE TABLE IF NOT EXISTS partner_records (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  partner_id TEXT NOT NULL REFERENCES partners (id),
  record_id TEXT NOT NULL,
  person_id TEXT NOT NULL,
  record_type TEXT NOT NULL CHECK (record_type IN ('hours', 'exemption')),
  program TEXT NOT NULL DEFAULT 'snap' CHECK (program IN ('snap', 'medicaid')),
  month TEXT,
  activity TEXT,
  hours INTEGER CHECK (hours IS NULL OR hours >= 0),
  exemption_code TEXT,
  starts_on TEXT,
  ends_on TEXT,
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
  password_hash TEXT NOT NULL,
  must_change_password INTEGER NOT NULL DEFAULT 0,
  failed_attempts INTEGER NOT NULL DEFAULT 0,
  locked_until TEXT,
  disabled_at TEXT,
  created_at TEXT NOT NULL
);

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

// A database made before staff review existed has no review columns. Its records were already counted, so they
// are marked approved by "migration" and keep counting; every record received from now on starts as pending.
function addReviewColumns(db) {
  const columns = db.prepare('PRAGMA table_info(partner_records)').all().map((column) => column.name);
  if (columns.includes('review_status')) return;
  db.exec(`ALTER TABLE partner_records ADD COLUMN review_status TEXT NOT NULL DEFAULT 'pending' CHECK (review_status IN ('pending', 'approved', 'declined'));
    ALTER TABLE partner_records ADD COLUMN reviewed_by TEXT;
    ALTER TABLE partner_records ADD COLUMN reviewed_at TEXT;
    ALTER TABLE partner_records ADD COLUMN review_note TEXT;
    UPDATE partner_records SET review_status = 'approved', reviewed_by = 'migration', reviewed_at = received_at;`);
}

// Every partner record made before Medicaid records existed is a SNAP record, so the column defaults to snap.
function addPartnerRecordProgram(db) {
  const columns = db.prepare('PRAGMA table_info(partner_records)').all().map((column) => column.name);
  if (columns.includes('program')) return;
  db.exec("ALTER TABLE partner_records ADD COLUMN program TEXT NOT NULL DEFAULT 'snap' CHECK (program IN ('snap', 'medicaid'))");
}

// A consent made before expiry existed has no end date. It is given one year from the day it was granted, so
// each old consent keeps working for a while and then ends like every new one. A row with no end date counts as ended.
function addConsentExpiry(db) {
  const columns = db.prepare('PRAGMA table_info(partner_consents)').all().map((column) => column.name);
  if (columns.includes('expires_at')) return;
  db.exec('ALTER TABLE partner_consents ADD COLUMN expires_at TEXT');
  const update = db.prepare('UPDATE partner_consents SET expires_at = ? WHERE id = ?');
  for (const row of db.prepare('SELECT id, granted_at FROM partner_consents').all()) {
    const end = new Date(row.granted_at);
    end.setUTCFullYear(end.getUTCFullYear() + 1);
    update.run(end.toISOString(), row.id);
  }
}

function addPartnerConsentReferences(db) {
  const columns = new Set(db.prepare('PRAGMA table_info(partner_consents)').all().map((column) => column.name));
  if (!columns.has('consent_reference')) db.exec('ALTER TABLE partner_consents ADD COLUMN consent_reference TEXT');
  const update = db.prepare('UPDATE partner_consents SET consent_reference = ? WHERE id = ? AND consent_reference IS NULL');
  for (const row of db.prepare('SELECT id FROM partner_consents WHERE consent_reference IS NULL').all()) {
    update.run(randomUUID(), row.id);
  }
  db.exec('CREATE UNIQUE INDEX IF NOT EXISTS partner_consents_reference ON partner_consents(consent_reference)');
}

function addIncomeConsentProviderColumns(db) {
  const columns = db.prepare('PRAGMA table_info(income_consents)').all().map((column) => column.name);
  if (!columns.includes('provider_id')) db.exec('ALTER TABLE income_consents ADD COLUMN provider_id TEXT');
  if (!columns.includes('provider_name')) db.exec('ALTER TABLE income_consents ADD COLUMN provider_name TEXT');
  if (!columns.includes('provider_model_id')) db.exec('ALTER TABLE income_consents ADD COLUMN provider_model_id TEXT');
  if (!columns.includes('rules_provider_id')) db.exec('ALTER TABLE income_consents ADD COLUMN rules_provider_id TEXT');
  if (!columns.includes('rules_model_id')) db.exec('ALTER TABLE income_consents ADD COLUMN rules_model_id TEXT');
  const caseColumns = db.prepare('PRAGMA table_info(cases)').all().map((column) => column.name);
  if (!caseColumns.includes('is_synthetic')) db.exec('ALTER TABLE cases ADD COLUMN is_synthetic INTEGER NOT NULL DEFAULT 0 CHECK (is_synthetic IN (0, 1))');
  const decisionColumns = db.prepare('PRAGMA table_info(decisions)').all().map((column) => column.name);
  if (!decisionColumns.includes('rules_run_id')) db.exec('ALTER TABLE decisions ADD COLUMN rules_run_id TEXT REFERENCES rules_engine_runs (id)');
  const rulesColumns = db.prepare('PRAGMA table_info(rules_engine_runs)').all().map((column) => column.name);
  if (!rulesColumns.includes('reference_json')) db.exec("ALTER TABLE rules_engine_runs ADD COLUMN reference_json TEXT NOT NULL DEFAULT '{}'");
  if (!rulesColumns.includes('instructions_text')) db.exec('ALTER TABLE rules_engine_runs ADD COLUMN instructions_text TEXT');
  if (!rulesColumns.includes('llm_authority_json')) db.exec('ALTER TABLE rules_engine_runs ADD COLUMN llm_authority_json TEXT');
  // Why the optional model assistance failed. It never changes the run status.
  if (!rulesColumns.includes('assistance_error_code')) db.exec('ALTER TABLE rules_engine_runs ADD COLUMN assistance_error_code TEXT');
  const partnerEvaluationColumns = db.prepare('PRAGMA table_info(partner_rules_evaluations)').all().map((column) => column.name);
  if (!partnerEvaluationColumns.includes('assistance_error_code')) {
    db.exec('ALTER TABLE partner_rules_evaluations ADD COLUMN assistance_error_code TEXT');
  }
}

function addSupportInboundColumns(db) {
  const columns = new Set(db.prepare('PRAGMA table_info(support_interactions)').all().map((column) => column.name));
  if (!columns.has('source')) {
    db.exec("ALTER TABLE support_interactions ADD COLUMN source TEXT NOT NULL DEFAULT 'staff_synthetic' CHECK (source IN ('staff_synthetic', 'provider_inbound'))");
  }
  if (!columns.has('provider')) db.exec('ALTER TABLE support_interactions ADD COLUMN provider TEXT');
  db.exec(`CREATE TABLE IF NOT EXISTS support_provider_event_receipts (
    provider_event_hash TEXT PRIMARY KEY,
    provider_message_hash TEXT NOT NULL UNIQUE,
    interaction_id TEXT NOT NULL UNIQUE REFERENCES support_interactions(id) ON DELETE CASCADE,
    received_at TEXT NOT NULL
  )`);
}

// Ordered, named schema changes. Each runs once per database and is recorded here, so a
// database shows which changes it has had and a change never runs twice. The base schema
// statements are all CREATE IF NOT EXISTS and still run on every open, in the order below.
const SCHEMA_MIGRATIONS_TABLE = `CREATE TABLE IF NOT EXISTS schema_migrations (
  id TEXT PRIMARY KEY,
  applied_at TEXT NOT NULL
)`;

function runOnce(db, id, change) {
  if (db.prepare('SELECT 1 FROM schema_migrations WHERE id = ?').get(id)) return;
  change(db);
  db.prepare('INSERT INTO schema_migrations (id, applied_at) VALUES (?, ?)').run(id, new Date().toISOString());
}

export function listAppliedMigrations(db) {
  return db.prepare('SELECT id, applied_at AS appliedAt FROM schema_migrations ORDER BY applied_at, id').all();
}

function addStaffIdentityColumns(db) {
  const staffColumns = db.prepare('PRAGMA table_info(staff_users)').all().map((column) => column.name);
  if (!staffColumns.includes('is_owner')) {
    db.exec("ALTER TABLE staff_users ADD COLUMN is_owner INTEGER NOT NULL DEFAULT 0 CHECK (is_owner IN (0, 1) AND (is_owner = 0 OR role = 'admin'))");
  }
  db.exec('CREATE UNIQUE INDEX IF NOT EXISTS staff_single_owner ON staff_users(is_owner) WHERE is_owner = 1');
  if (!staffColumns.includes('clerk_user_id')) db.exec('ALTER TABLE staff_users ADD COLUMN clerk_user_id TEXT');
  db.exec('CREATE UNIQUE INDEX IF NOT EXISTS staff_clerk_identity ON staff_users(clerk_user_id) WHERE clerk_user_id IS NOT NULL');
}

function removePlatformOwnerShadowAccounts(db) {
  const columns = new Set(db.prepare('PRAGMA table_info(staff_users)').all().map((column) => column.name));
  if (!columns.has('platform_owner_id')) return;

  const shadows = db.prepare('SELECT id, platform_owner_id FROM staff_users WHERE platform_owner_id IS NOT NULL ORDER BY id').all();
  const ownerIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  if (shadows.some(({ platform_owner_id: ownerId }) => !ownerIdPattern.test(ownerId))) {
    throw new Error('An obsolete platform-owner staff record has no valid owner identity; resolve it before removing the shadow-account schema.');
  }
  if (shadows.length && !verifyAuditLog(db).ok) {
    throw new Error('The agency audit history must verify before obsolete platform-owner staff records can be retired.');
  }

  const removableReferences = new Set(['staff_sessions', 'staff_clerk_links', 'staff_program_assignments']);
  const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").all();
  for (const { id } of shadows) {
    for (const { name } of tables) {
      const table = `"${name.replaceAll('"', '""')}"`;
      for (const foreignKey of db.prepare(`PRAGMA foreign_key_list(${table})`).all()) {
        if (foreignKey.table !== 'staff_users') continue;
        const column = `"${foreignKey.from.replaceAll('"', '""')}"`;
        const referenceCount = db.prepare(`SELECT COUNT(*) AS count FROM ${table} WHERE ${column}=?`).get(id).count;
        if (referenceCount && !removableReferences.has(name)) {
          throw new Error(`An obsolete platform-owner staff record is still referenced by ${name}; preserve its case history before upgrading.`);
        }
      }
    }
  }

  withTransaction(db, () => {
    for (const { id, platform_owner_id: ownerId } of shadows) {
      db.prepare('DELETE FROM staff_users WHERE id=? AND platform_owner_id=?').run(id, ownerId);
      appendAudit(db, {
        actor: `platform-owner:${ownerId}`,
        event: 'platform.agency_shadow_account.retired',
        details: { legacyStaffUserId: id },
      });
    }
    db.exec('DROP INDEX IF EXISTS staff_platform_identity; ALTER TABLE staff_users DROP COLUMN platform_owner_id;');
  });
}

function addCodeRevocationAndEmailHashColumns(db) {
  if (!db.prepare('PRAGMA table_info(applicant_codes)').all().some((column) => column.name === 'revoked_at')) {
    db.exec('ALTER TABLE applicant_codes ADD COLUMN revoked_at TEXT');
  }
  if (!db.prepare('PRAGMA table_info(staff_clerk_links)').all().some((column) => column.name === 'email_hash')) {
    db.exec('ALTER TABLE staff_clerk_links ADD COLUMN email_hash TEXT');
  }
}

export function openDatabase(path) {
  const db = new DatabaseSync(path);
  try {
    db.exec('PRAGMA foreign_keys = ON');
    if (path !== ':memory:') db.exec('PRAGMA journal_mode = WAL');
    db.exec(SCHEMA_MIGRATIONS_TABLE);
    db.exec(SCHEMA);
    runOnce(db, '0001_case_household_size_range', migrateCaseHouseholdSizeRange);
    db.exec(STAFF_PROGRAM_ACCESS_SCHEMA);
    db.exec(SHARED_POLICY_TEST_SCHEMA);
    db.exec(SUPPORT_SCHEMA);
    db.exec(PARTNER_EVALUATION_SCHEMA);
    db.exec(PARTNER_MEMBERSHIP_SCHEMA);
    runOnce(db, '0002_program_case_schema', migrateProgramCaseSchema);
    db.exec(QC_CORRECTION_SCHEMA);
    runOnce(db, '0003_resident_case_link_schema', migrateResidentCaseLinkSchema);
    runOnce(db, '0004_benefit_interview_schema', migrateBenefitInterviewSchema);
    runOnce(db, '0005_partner_record_review_columns', addReviewColumns);
    runOnce(db, '0006_partner_consent_expiry', addConsentExpiry);
    runOnce(db, '0007_partner_consent_references', addPartnerConsentReferences);
    runOnce(db, '0008_income_consent_provider_columns', addIncomeConsentProviderColumns);
    runOnce(db, '0009_support_inbound_columns', addSupportInboundColumns);
    runOnce(db, '0010_document_retention_columns', addDocumentRetentionColumns);
    runOnce(db, '0011_staff_identity_columns', addStaffIdentityColumns);
    runOnce(db, '0012_code_revocation_and_email_hash_columns', addCodeRevocationAndEmailHashColumns);
    runOnce(db, '0013_partner_keys', migratePartnerKeySchema);
    runOnce(db, '0014_partner_record_program', addPartnerRecordProgram);
    runOnce(db, '0015_public_benefit_interview_schema', migratePublicBenefitInterviewSchema);
    runOnce(db, '0016_remove_platform_owner_shadow_accounts', removePlatformOwnerShadowAccounts);
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}

function migrateCaseHouseholdSizeRange(db) {
  const definition = db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='cases'").get()?.sql;
  if (!definition || !/household_size\s+between\s+1\s+and\s+17/i.test(definition)) return;

  const rebuiltDefinition = definition
    .replace(/^CREATE TABLE\s+(?:IF NOT EXISTS\s+)?["`]?cases["`]?\s*\(/i, 'CREATE TABLE cases_unbounded_household_size (')
    .replace(/household_size\s+between\s+1\s+and\s+17/i, 'household_size >= 1');
  if (rebuiltDefinition === definition) throw new Error('The case household-size constraint could not be updated.');
  const columns = db.prepare('PRAGMA table_info(cases)').all()
    .map(({ name }) => `"${name.replaceAll('"', '""')}"`).join(', ');
  if (!columns) throw new Error('The case table has no columns to preserve.');

  let transactionStarted = false;
  db.exec('PRAGMA foreign_keys = OFF');
  try {
    db.exec('BEGIN IMMEDIATE');
    transactionStarted = true;
    db.exec(rebuiltDefinition);
    db.exec(`INSERT INTO cases_unbounded_household_size (${columns}) SELECT ${columns} FROM cases`);
    db.exec('DROP TABLE cases');
    db.exec('ALTER TABLE cases_unbounded_household_size RENAME TO cases');
    db.exec('COMMIT');
    transactionStarted = false;
  } catch (error) {
    if (transactionStarted) db.exec('ROLLBACK');
    throw error;
  } finally {
    db.exec('PRAGMA foreign_keys = ON');
  }
  const violations = db.prepare('PRAGMA foreign_key_check').all();
  if (violations.length > 0) throw new Error('The household-size schema update found broken case references.');
}

function addDocumentRetentionColumns(db) {
  const columns = new Set(db.prepare('PRAGMA table_info(documents)').all().map((column) => column.name));
  if (!columns.has('program')) db.exec("ALTER TABLE documents ADD COLUMN program TEXT NOT NULL DEFAULT 'SNAP'");
  if (!columns.has('jurisdiction_code')) db.exec("ALTER TABLE documents ADD COLUMN jurisdiction_code TEXT NOT NULL DEFAULT 'US'");
  if (!columns.has('consent_id')) db.exec('ALTER TABLE documents ADD COLUMN consent_id TEXT REFERENCES income_consents (id)');
  if (!columns.has('retention_policy_id')) db.exec('ALTER TABLE documents ADD COLUMN retention_policy_id TEXT');
  if (!columns.has('retention_expires_at')) db.exec('ALTER TABLE documents ADD COLUMN retention_expires_at TEXT');
  if (!columns.has('access_blocked_at')) db.exec('ALTER TABLE documents ADD COLUMN access_blocked_at TEXT');
  db.exec(`UPDATE documents SET consent_id=(
      SELECT id FROM income_consents
      WHERE income_consents.case_id=documents.case_id
        AND income_consents.source_mode='uploaded_document'
        AND income_consents.accepted_at <= documents.uploaded_at
      ORDER BY income_consents.accepted_at DESC LIMIT 1
    ) WHERE consent_id IS NULL;`);
  db.exec(`CREATE INDEX IF NOT EXISTS documents_retention_expiry ON documents (retention_expires_at);
    CREATE INDEX IF NOT EXISTS documents_consent ON documents (case_id, consent_id);`);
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
