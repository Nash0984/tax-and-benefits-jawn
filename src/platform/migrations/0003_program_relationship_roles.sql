ALTER TABLE platform_agency_program_administrations
  RENAME TO platform_agency_program_administrations_legacy;

CREATE TABLE platform_agency_program_relationships (
  relationship_id TEXT PRIMARY KEY,
  agency_id TEXT NOT NULL REFERENCES platform_agency_registry(agency_id),
  agency_role TEXT NOT NULL CHECK(agency_role IN (
    'program_administrator',
    'state_agency',
    'oversight_authority',
    'funding_authority',
    'application_processor',
    'program_coordinator'
  )),
  program_code TEXT NOT NULL,
  jurisdiction_code TEXT NOT NULL,
  source_checked_on TEXT NOT NULL,
  effective_from TEXT,
  effective_to TEXT,
  source_url TEXT NOT NULL,
  citation TEXT NOT NULL,
  source_quote TEXT NOT NULL,
  source_quote_sha256 TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('recorded','retired')),
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  retired_by TEXT,
  retired_at TEXT
);

INSERT INTO platform_agency_program_relationships (
  relationship_id,agency_id,agency_role,program_code,jurisdiction_code,source_checked_on,
  effective_from,effective_to,source_url,citation,source_quote,source_quote_sha256,
  status,created_by,created_at,retired_by,retired_at
)
SELECT administration_id,agency_id,agency_role,program_code,jurisdiction_code,source_checked_on,
  effective_from,effective_to,source_url,citation,source_quote,source_quote_sha256,
  status,created_by,created_at,retired_by,retired_at
FROM platform_agency_program_administrations_legacy;

DROP TABLE platform_agency_program_administrations_legacy;
DROP INDEX IF EXISTS platform_agency_program_administrations_scope;
DROP INDEX IF EXISTS platform_agency_program_administrations_agency;

CREATE INDEX platform_agency_program_relationships_scope
  ON platform_agency_program_relationships(status, program_code, jurisdiction_code);

CREATE INDEX platform_agency_program_relationships_agency
  ON platform_agency_program_relationships(agency_id, status, created_at);

CREATE TABLE platform_agency_scope_reviews (
  review_id TEXT PRIMARY KEY,
  agency_id TEXT NOT NULL REFERENCES platform_agency_registry(agency_id),
  program_code TEXT NOT NULL,
  jurisdiction_code TEXT NOT NULL,
  source_checked_on TEXT NOT NULL,
  effective_from TEXT,
  effective_to TEXT,
  source_url TEXT NOT NULL,
  citation TEXT NOT NULL,
  source_quote TEXT NOT NULL,
  reason TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('unresolved','resolved','withdrawn')),
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  closed_by TEXT,
  closed_at TEXT
);

CREATE INDEX platform_agency_scope_reviews_open
  ON platform_agency_scope_reviews(agency_id, status, program_code, jurisdiction_code);

CREATE TABLE platform_agency_identity_history (
  history_id TEXT PRIMARY KEY,
  agency_id TEXT NOT NULL REFERENCES platform_agency_registry(agency_id),
  legal_name TEXT NOT NULL,
  display_name TEXT NOT NULL,
  identity_source_url TEXT NOT NULL,
  identity_citation TEXT NOT NULL,
  identity_quote TEXT NOT NULL,
  identity_quote_sha256 TEXT NOT NULL,
  identity_checked_on TEXT NOT NULL,
  replaced_by TEXT NOT NULL,
  replaced_at TEXT NOT NULL
);

CREATE INDEX platform_agency_identity_history_agency
  ON platform_agency_identity_history(agency_id, replaced_at, history_id);

CREATE TABLE platform_agency_service_history (
  history_id TEXT PRIMARY KEY,
  service_id TEXT NOT NULL REFERENCES platform_agency_services(service_id),
  service_key TEXT NOT NULL,
  service_name TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('configured','unavailable','retired')),
  replaced_by TEXT NOT NULL,
  replaced_at TEXT NOT NULL
);

CREATE INDEX platform_agency_service_history_service
  ON platform_agency_service_history(service_id, replaced_at, history_id);
