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
`;
