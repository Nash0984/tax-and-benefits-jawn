export const PROGRAM_CASE_SCHEMA = `
CREATE TABLE IF NOT EXISTS program_cases (
  id TEXT PRIMARY KEY,
  agency_id TEXT NOT NULL,
  reference TEXT NOT NULL,
  person_id TEXT NOT NULL UNIQUE,
  package_id TEXT NOT NULL,
  package_hash TEXT NOT NULL,
  program_code TEXT NOT NULL,
  jurisdiction_code TEXT NOT NULL,
  policy_date TEXT NOT NULL,
  facts_json TEXT NOT NULL DEFAULT '{}',
  version INTEGER NOT NULL DEFAULT 1,
  state TEXT NOT NULL DEFAULT 'draft' CHECK(state IN ('draft','provided','evaluated','decided','submitted')),
  attestation_json TEXT,
  decision_json TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS program_case_agency ON program_cases(agency_id,updated_at);
CREATE TABLE IF NOT EXISTS program_case_evaluations (
  id TEXT PRIMARY KEY,
  case_id TEXT NOT NULL REFERENCES program_cases(id),
  agency_id TEXT NOT NULL,
  case_version INTEGER NOT NULL,
  input_hash TEXT NOT NULL,
  input_json TEXT NOT NULL,
  rule_hash TEXT NOT NULL,
  rule_json TEXT NOT NULL,
  provider_revision INTEGER NOT NULL,
  provider_json TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('started','completed','failed')),
  result_json TEXT,
  error_code TEXT,
  actor TEXT NOT NULL,
  created_at TEXT NOT NULL,
  completed_at TEXT
);
CREATE INDEX IF NOT EXISTS program_case_evaluations_history ON program_case_evaluations(agency_id,case_id,created_at);
CREATE TABLE IF NOT EXISTS program_case_submissions (
  id TEXT PRIMARY KEY,
  case_id TEXT NOT NULL REFERENCES program_cases(id),
  agency_id TEXT NOT NULL,
  idempotency_key TEXT NOT NULL,
  packet_hash TEXT NOT NULL,
  packet_json TEXT NOT NULL,
  receipt_id TEXT NOT NULL,
  actor TEXT NOT NULL,
  submitted_at TEXT NOT NULL,
  UNIQUE(agency_id,case_id,idempotency_key)
);
CREATE TABLE IF NOT EXISTS program_case_partner_evidence (
  id TEXT PRIMARY KEY,
  agency_id TEXT NOT NULL,
  case_id TEXT NOT NULL REFERENCES program_cases(id),
  partner_id TEXT NOT NULL REFERENCES partners(id),
  record_id TEXT NOT NULL,
  record_json TEXT NOT NULL,
  record_hash TEXT NOT NULL,
  signature TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','declined')),
  review_json TEXT,
  created_at TEXT NOT NULL,
  UNIQUE(agency_id,partner_id,record_id)
);
CREATE INDEX IF NOT EXISTS program_partner_case ON program_case_partner_evidence(agency_id,case_id);
CREATE TABLE IF NOT EXISTS program_policy_versions (
  id TEXT PRIMARY KEY, agency_id TEXT NOT NULL, package_id TEXT NOT NULL, package_hash TEXT NOT NULL,
  label TEXT NOT NULL, effective_from TEXT NOT NULL, effective_to TEXT,
  parameters_json TEXT NOT NULL, citation TEXT NOT NULL, note TEXT NOT NULL, content_hash TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('staged','tested','test_failed','active')),
  actor TEXT NOT NULL, created_at TEXT NOT NULL, activated_at TEXT
);
CREATE INDEX IF NOT EXISTS program_policy_period
  ON program_policy_versions(agency_id,package_id,effective_from);
CREATE TABLE IF NOT EXISTS program_policy_tests (
  id TEXT PRIMARY KEY, agency_id TEXT NOT NULL, policy_id TEXT NOT NULL REFERENCES program_policy_versions(id),
  content_hash TEXT NOT NULL, passed INTEGER NOT NULL, results_json TEXT NOT NULL, evidence_json TEXT NOT NULL DEFAULT '{}',
  actor TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS program_policy_activations (
  sequence INTEGER PRIMARY KEY AUTOINCREMENT, policy_id TEXT NOT NULL UNIQUE REFERENCES program_policy_versions(id),
  agency_id TEXT NOT NULL, supersedes_policy_id TEXT, actor TEXT NOT NULL, activated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS program_case_policy_bindings (
  case_id TEXT PRIMARY KEY REFERENCES program_cases(id), agency_id TEXT NOT NULL,
  policy_id TEXT NOT NULL REFERENCES program_policy_versions(id), snapshot_json TEXT NOT NULL,
  actor TEXT NOT NULL, bound_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS program_case_decisions (
  id TEXT PRIMARY KEY, case_id TEXT NOT NULL REFERENCES program_cases(id),
  agency_id TEXT NOT NULL, decision_json TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS program_case_filings (
  id TEXT PRIMARY KEY, case_id TEXT NOT NULL REFERENCES program_cases(id),
  agency_id TEXT NOT NULL, input_hash TEXT NOT NULL, snapshot_json TEXT NOT NULL,
  actor TEXT NOT NULL, filed_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS program_filing_case ON program_case_filings(agency_id,case_id);
CREATE TABLE IF NOT EXISTS program_case_information_requests (
  id TEXT PRIMARY KEY, case_id TEXT NOT NULL REFERENCES program_cases(id),
  agency_id TEXT NOT NULL, items_json TEXT NOT NULL, due_on TEXT,
  responsible_party TEXT NOT NULL DEFAULT 'applicant' CHECK(responsible_party IN ('applicant','staff')),
  status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','responded')),
  actor TEXT NOT NULL, requested_at TEXT NOT NULL,
  response_json TEXT, responded_at TEXT
);
CREATE INDEX IF NOT EXISTS program_information_case ON program_case_information_requests(agency_id,case_id);
INSERT INTO program_case_decisions(id,case_id,agency_id,decision_json,created_at)
  SELECT 'retained-' || id,id,agency_id,decision_json,updated_at FROM program_cases c
  WHERE decision_json IS NOT NULL AND NOT EXISTS(SELECT 1 FROM program_case_decisions d WHERE d.case_id=c.id AND d.agency_id=c.agency_id);
`;

export function migrateProgramCaseSchema(db) {
  db.exec('BEGIN IMMEDIATE');
  try {
    db.exec(PROGRAM_CASE_SCHEMA);
    if (!db.prepare('PRAGMA table_info(program_policy_tests)').all().some((column) => column.name === 'evidence_json')) {
      db.exec("ALTER TABLE program_policy_tests ADD COLUMN evidence_json TEXT NOT NULL DEFAULT '{}'");
    }
    // Preserve previous information requests without rewriting immutable decisions.
    db.exec(`INSERT OR IGNORE INTO program_case_information_requests
      (id,case_id,agency_id,items_json,actor,requested_at)
      SELECT 'retained-' || id,id,agency_id,json_array(json_extract(decision_json,'$.note')),
        json_extract(decision_json,'$.actor'),COALESCE(json_extract(decision_json,'$.at'),updated_at)
      FROM program_cases WHERE json_extract(decision_json,'$.decision')='request_information'`);
    // Corrections retain both immutable versions for the same effective date.
    // Activation sequence, not an obsolete uniqueness restriction, selects one.
    db.exec('DROP INDEX IF EXISTS program_policy_active_start');
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}
