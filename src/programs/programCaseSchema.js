export const PROGRAM_REFERENCE_SUGGESTION_SCHEMA = `
CREATE TABLE IF NOT EXISTS program_reference_suggestions (
  id TEXT PRIMARY KEY, agency_id TEXT NOT NULL, reference_id TEXT NOT NULL, reference_hash TEXT NOT NULL,
  source_citation TEXT NOT NULL, suggestion TEXT NOT NULL, staff_id TEXT NOT NULL, submitted_at TEXT NOT NULL,
  reviewed_at TEXT, reviewer_id TEXT
) STRICT;
CREATE INDEX IF NOT EXISTS program_reference_suggestions_queue
  ON program_reference_suggestions(agency_id, reviewed_at, submitted_at);
CREATE TABLE IF NOT EXISTS program_reference_coverage_gap_reports (
  id TEXT PRIMARY KEY, agency_id TEXT NOT NULL, program TEXT NOT NULL, parameter TEXT NOT NULL,
  layer TEXT NOT NULL, jurisdiction TEXT NOT NULL, basis TEXT NOT NULL, policy_date TEXT NOT NULL,
  staff_id TEXT NOT NULL, submitted_at TEXT NOT NULL, reviewed_at TEXT, reviewer_id TEXT
) STRICT;
CREATE INDEX IF NOT EXISTS program_reference_coverage_gap_reports_queue
  ON program_reference_coverage_gap_reports(agency_id, reviewed_at, submitted_at);
CREATE INDEX IF NOT EXISTS program_reference_coverage_gap_reports_submitter
  ON program_reference_coverage_gap_reports(agency_id, staff_id, submitted_at DESC, id);
`;

export const PROGRAM_CASE_SCHEMA = `
CREATE TABLE IF NOT EXISTS program_cases (
  id TEXT PRIMARY KEY,
  agency_id TEXT NOT NULL,
  reference TEXT NOT NULL,
  person_id TEXT NOT NULL,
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
  updated_at TEXT NOT NULL,
  UNIQUE(agency_id,person_id,program_code,jurisdiction_code)
);
CREATE INDEX IF NOT EXISTS program_case_agency ON program_cases(agency_id,updated_at);
CREATE INDEX IF NOT EXISTS program_case_agency_program ON program_cases(agency_id,upper(program_code),updated_at);
CREATE INDEX IF NOT EXISTS program_case_agency_person ON program_cases(agency_id,person_id);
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
CREATE TABLE IF NOT EXISTS program_case_evidence (
  id TEXT PRIMARY KEY,
  agency_id TEXT NOT NULL,
  case_id TEXT NOT NULL REFERENCES program_cases(id),
  source_type TEXT NOT NULL CHECK(source_type IN ('resident','community_partner')),
  source_id TEXT NOT NULL,
  partner_id TEXT REFERENCES partners(id),
  record_id TEXT NOT NULL,
  record_json TEXT NOT NULL CHECK(json_valid(record_json)),
  record_hash TEXT NOT NULL,
  signature TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','declined')),
  review_json TEXT,
  created_at TEXT NOT NULL,
  UNIQUE(agency_id,source_type,source_id,record_id),
  CHECK(
    (source_type='community_partner' AND source_id=partner_id AND signature IS NOT NULL)
    OR (source_type='resident' AND partner_id IS NULL AND signature IS NULL)
  )
);
CREATE INDEX IF NOT EXISTS program_case_evidence_case ON program_case_evidence(agency_id,case_id,created_at,id);
CREATE INDEX IF NOT EXISTS program_case_evidence_pending ON program_case_evidence(agency_id,case_id)
  WHERE status='pending';
${PROGRAM_REFERENCE_SUGGESTION_SCHEMA}
CREATE TABLE IF NOT EXISTS program_policy_versions (
  id TEXT PRIMARY KEY, agency_id TEXT NOT NULL, package_id TEXT NOT NULL, package_hash TEXT NOT NULL,
  label TEXT NOT NULL, effective_from TEXT NOT NULL, effective_to TEXT,
  parameters_json TEXT NOT NULL, citation TEXT NOT NULL, note TEXT NOT NULL, content_hash TEXT NOT NULL,
  reference_json TEXT,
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
  response_json TEXT, responded_at TEXT,
  on_file_json TEXT CHECK(on_file_json IS NULL OR json_valid(on_file_json))
);
CREATE INDEX IF NOT EXISTS program_information_case ON program_case_information_requests(agency_id,case_id);
CREATE TABLE IF NOT EXISTS program_case_fact_history (
  sequence INTEGER PRIMARY KEY AUTOINCREMENT,
  case_id TEXT NOT NULL REFERENCES program_cases(id),
  agency_id TEXT NOT NULL,
  fact_name TEXT NOT NULL,
  value_json TEXT NOT NULL CHECK(json_valid(value_json)),
  source TEXT NOT NULL CHECK(source IN ('applicant','staff','case_evidence')),
  evidence_id TEXT REFERENCES program_case_evidence(id),
  recorded_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS program_case_fact_history_case
  ON program_case_fact_history(agency_id,case_id,sequence);
CREATE TABLE IF NOT EXISTS program_lifecycle_deadlines (
  id TEXT PRIMARY KEY,
  agency_id TEXT NOT NULL,
  package_id TEXT NOT NULL,
  event_type TEXT NOT NULL CHECK(event_type IN ('renewal','change_report')),
  revision INTEGER NOT NULL,
  effective_from TEXT NOT NULL,
  effective_to TEXT,
  due_on TEXT NOT NULL,
  citation TEXT NOT NULL,
  source_url TEXT NOT NULL,
  source_excerpt TEXT NOT NULL,
  actor TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE(agency_id,package_id,event_type,revision)
);
CREATE INDEX IF NOT EXISTS program_lifecycle_deadline_lookup
  ON program_lifecycle_deadlines(agency_id,package_id,event_type,effective_from,effective_to,revision);
CREATE TABLE IF NOT EXISTS program_emergency_orders (
  id TEXT PRIMARY KEY,
  agency_id TEXT NOT NULL,
  title TEXT NOT NULL,
  issued_by TEXT NOT NULL,
  issued_on TEXT NOT NULL,
  reason TEXT NOT NULL,
  source_url TEXT NOT NULL,
  families_json TEXT NOT NULL CHECK(json_valid(families_json)),
  jurisdiction_code TEXT,
  kinds_json TEXT NOT NULL CHECK(json_valid(kinds_json)),
  due_from TEXT NOT NULL,
  due_through TEXT NOT NULL CHECK(due_through>=due_from),
  new_due_on TEXT NOT NULL CHECK(new_due_on>due_through),
  actor TEXT NOT NULL,
  created_at TEXT NOT NULL,
  ended_at TEXT,
  ended_by TEXT,
  end_note TEXT
);
CREATE INDEX IF NOT EXISTS program_emergency_orders_agency ON program_emergency_orders(agency_id,ended_at,created_at);
CREATE TABLE IF NOT EXISTS program_emergency_order_approvals (
  order_id TEXT NOT NULL REFERENCES program_emergency_orders(id),
  agency_id TEXT NOT NULL,
  family_id TEXT NOT NULL,
  reference TEXT NOT NULL,
  approved_on TEXT NOT NULL,
  source_url TEXT,
  actor TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY(order_id,family_id)
);
CREATE TABLE IF NOT EXISTS program_due_date_changes (
  sequence INTEGER PRIMARY KEY AUTOINCREMENT,
  agency_id TEXT NOT NULL,
  order_id TEXT NOT NULL REFERENCES program_emergency_orders(id),
  case_id TEXT NOT NULL REFERENCES program_cases(id),
  kind TEXT NOT NULL CHECK(kind IN ('renewal','change_report','information_request','review_request')),
  subject_id TEXT NOT NULL,
  previous_due_on TEXT NOT NULL,
  new_due_on TEXT NOT NULL CHECK(new_due_on>previous_due_on),
  changed_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS program_due_date_changes_subject
  ON program_due_date_changes(agency_id,kind,subject_id,sequence);
CREATE INDEX IF NOT EXISTS program_due_date_changes_order ON program_due_date_changes(agency_id,order_id,kind);
CREATE TABLE IF NOT EXISTS program_case_lifecycle_events (
  id TEXT PRIMARY KEY,
  case_id TEXT NOT NULL REFERENCES program_cases(id),
  agency_id TEXT NOT NULL,
  event_type TEXT NOT NULL CHECK(event_type IN ('renewal','change_report')),
  initiation_mode TEXT NOT NULL DEFAULT 'resident_submitted'
    CHECK(initiation_mode IN ('resident_submitted','agency_ex_parte')),
  status TEXT NOT NULL CHECK(status IN ('draft','submitted','in_review','needs_information','processed','closed')),
  version INTEGER NOT NULL DEFAULT 1,
  effective_on TEXT,
  change_category TEXT,
  summary TEXT NOT NULL DEFAULT '',
  facts_json TEXT NOT NULL DEFAULT '{}',
  ex_parte_json TEXT CHECK (ex_parte_json IS NULL OR json_valid(ex_parte_json)),
  due_on TEXT,
  deadline_snapshot_json TEXT,
  prior_snapshot_json TEXT NOT NULL,
  submitted_snapshot_json TEXT,
  staff_note TEXT,
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS program_lifecycle_case_events
  ON program_case_lifecycle_events(agency_id,case_id,created_at DESC);
CREATE TABLE IF NOT EXISTS program_case_lifecycle_revisions (
  id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL REFERENCES program_case_lifecycle_events(id),
  case_id TEXT NOT NULL REFERENCES program_cases(id),
  agency_id TEXT NOT NULL,
  event_version INTEGER NOT NULL,
  action TEXT NOT NULL,
  snapshot_json TEXT NOT NULL,
  actor TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS program_lifecycle_revision_history
  ON program_case_lifecycle_revisions(agency_id,case_id,event_id,created_at);
CREATE TABLE IF NOT EXISTS program_case_lifecycle_evidence (
  id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL REFERENCES program_case_lifecycle_events(id),
  case_id TEXT NOT NULL REFERENCES program_cases(id),
  agency_id TEXT NOT NULL,
  evidence_type TEXT NOT NULL,
  original_name TEXT NOT NULL,
  content_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  sha256 TEXT NOT NULL,
  stored_name TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','accepted','needs_correction','expired')),
  review_json TEXT,
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  cleanup_type TEXT NOT NULL DEFAULT 'synthetic_fixture_operational'
    CHECK(cleanup_type IN ('synthetic_fixture_operational','approved_policy')),
  retention_policy_id TEXT,
  CHECK((cleanup_type='synthetic_fixture_operational' AND retention_policy_id IS NULL)
    OR (cleanup_type='approved_policy' AND retention_policy_id IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS program_lifecycle_evidence_event
  ON program_case_lifecycle_evidence(agency_id,case_id,event_id,created_at);
CREATE TABLE IF NOT EXISTS program_case_lifecycle_evaluations (
  id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL REFERENCES program_case_lifecycle_events(id),
  case_id TEXT NOT NULL REFERENCES program_cases(id),
  agency_id TEXT NOT NULL,
  event_version INTEGER NOT NULL,
  input_hash TEXT NOT NULL,
  input_json TEXT NOT NULL,
  rule_hash TEXT NOT NULL,
  rule_json TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('started','completed','failed')),
  result_json TEXT,
  error_code TEXT,
  actor TEXT NOT NULL,
  created_at TEXT NOT NULL,
  completed_at TEXT
);
CREATE INDEX IF NOT EXISTS program_lifecycle_evaluation_history
  ON program_case_lifecycle_evaluations(agency_id,case_id,event_id,created_at);
CREATE TABLE IF NOT EXISTS program_case_notices (
  id TEXT PRIMARY KEY, case_id TEXT NOT NULL REFERENCES program_cases(id),
  agency_id TEXT NOT NULL, current_revision INTEGER NOT NULL DEFAULT 1,
  created_by TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS program_notice_case
  ON program_case_notices(agency_id,case_id,created_at);
CREATE TABLE IF NOT EXISTS program_case_notice_revisions (
  id TEXT PRIMARY KEY, notice_id TEXT NOT NULL REFERENCES program_case_notices(id),
  case_id TEXT NOT NULL REFERENCES program_cases(id), agency_id TEXT NOT NULL,
  revision INTEGER NOT NULL, schema_version TEXT NOT NULL DEFAULT 'program-notice-v1',
  status TEXT NOT NULL
    CHECK(status IN ('draft','in_review','approved','rejected')),
  kind TEXT NOT NULL CHECK(kind IN ('approval','denial')),
  title TEXT NOT NULL, body TEXT NOT NULL,
  appeal_deadline_on TEXT, deadline_source_json TEXT,
  decision_id TEXT NOT NULL, case_snapshot_json TEXT NOT NULL,
  snapshot_hash TEXT NOT NULL, created_by TEXT NOT NULL, created_at TEXT NOT NULL,
  reviewed_by TEXT, reviewed_at TEXT, review_note TEXT,
  UNIQUE(notice_id,revision)
);
CREATE INDEX IF NOT EXISTS program_notice_revision_case
  ON program_case_notice_revisions(agency_id,case_id,notice_id,revision);
CREATE TABLE IF NOT EXISTS program_case_notice_events (
  id TEXT PRIMARY KEY, notice_id TEXT NOT NULL REFERENCES program_case_notices(id),
  revision_id TEXT NOT NULL REFERENCES program_case_notice_revisions(id),
  agency_id TEXT NOT NULL, actor TEXT NOT NULL, event TEXT NOT NULL,
  details_json TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS program_case_notice_receipts (
  id TEXT PRIMARY KEY, notice_revision_id TEXT NOT NULL REFERENCES program_case_notice_revisions(id),
  notice_id TEXT NOT NULL REFERENCES program_case_notices(id),
  case_id TEXT NOT NULL REFERENCES program_cases(id), agency_id TEXT NOT NULL,
  person_id TEXT NOT NULL, viewed_at TEXT NOT NULL,
  UNIQUE(agency_id,person_id,notice_revision_id)
);
CREATE TABLE IF NOT EXISTS program_case_notice_deliveries (
  id TEXT PRIMARY KEY,
  agency_id TEXT NOT NULL,
  case_id TEXT NOT NULL REFERENCES program_cases(id),
  notice_id TEXT NOT NULL REFERENCES program_case_notices(id),
  notice_revision_id TEXT NOT NULL REFERENCES program_case_notice_revisions(id),
  person_id TEXT NOT NULL,
  channel TEXT NOT NULL CHECK(channel='resident_account'),
  available_at TEXT NOT NULL,
  available_by TEXT NOT NULL,
  UNIQUE(agency_id,person_id,notice_revision_id,channel)
);
CREATE INDEX IF NOT EXISTS program_notice_delivery_case
  ON program_case_notice_deliveries(agency_id,case_id,available_at);
CREATE TABLE IF NOT EXISTS program_case_appeals (
  id TEXT PRIMARY KEY, agency_id TEXT NOT NULL,
  case_id TEXT NOT NULL REFERENCES program_cases(id),
  notice_id TEXT NOT NULL REFERENCES program_case_notices(id),
  notice_revision_id TEXT NOT NULL REFERENCES program_case_notice_revisions(id),
  person_id TEXT NOT NULL, statement TEXT NOT NULL, access_needs TEXT,
  status TEXT NOT NULL CHECK(status IN
    ('filed_in_workspace','staff_review','information_requested','information_received','handoff_prepared')),
  evidence_snapshot_json TEXT NOT NULL, evidence_hash TEXT NOT NULL,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
  UNIQUE(agency_id,person_id,notice_id)
);
CREATE INDEX IF NOT EXISTS program_appeal_queue
  ON program_case_appeals(agency_id,status,created_at);
CREATE TABLE IF NOT EXISTS program_case_appeal_events (
  id TEXT PRIMARY KEY, appeal_id TEXT NOT NULL REFERENCES program_case_appeals(id),
  agency_id TEXT NOT NULL, actor TEXT NOT NULL, event TEXT NOT NULL,
  resident_visible INTEGER NOT NULL CHECK(resident_visible IN (0,1)),
  note TEXT, created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS program_appeal_history
  ON program_case_appeal_events(agency_id,appeal_id,created_at);
`;
