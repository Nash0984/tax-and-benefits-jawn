CREATE TABLE IF NOT EXISTS platform_agency_registry (
  agency_id TEXT PRIMARY KEY,
  legal_name TEXT NOT NULL,
  display_name TEXT NOT NULL,
  identity_source_url TEXT NOT NULL,
  identity_citation TEXT NOT NULL,
  identity_quote TEXT NOT NULL,
  identity_quote_sha256 TEXT NOT NULL,
  identity_checked_on TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('recorded','retired')),
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_by TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  retired_by TEXT,
  retired_at TEXT
);

CREATE INDEX IF NOT EXISTS platform_agency_registry_name
  ON platform_agency_registry(status, legal_name, agency_id);

CREATE UNIQUE INDEX IF NOT EXISTS platform_agency_registry_unique_active_name
  ON platform_agency_registry(lower(trim(legal_name)))
  WHERE status = 'recorded';

CREATE TABLE IF NOT EXISTS platform_agency_program_administrations (
  administration_id TEXT PRIMARY KEY,
  agency_id TEXT NOT NULL REFERENCES platform_agency_registry(agency_id),
  agency_role TEXT NOT NULL CHECK(agency_role = 'program_administrator'),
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

CREATE INDEX IF NOT EXISTS platform_agency_program_administrations_scope
  ON platform_agency_program_administrations(status, program_code, jurisdiction_code);

CREATE INDEX IF NOT EXISTS platform_agency_program_administrations_agency
  ON platform_agency_program_administrations(agency_id, status, created_at);
