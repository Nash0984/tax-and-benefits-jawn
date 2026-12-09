CREATE TABLE IF NOT EXISTS platform_agency_jurisdiction_authorities (
  authority_id TEXT PRIMARY KEY,
  agency_id TEXT NOT NULL REFERENCES platform_agency_registry(agency_id),
  jurisdiction_code TEXT NOT NULL,
  scope TEXT NOT NULL CHECK(scope IN ('statewide','regional','local')),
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

CREATE INDEX IF NOT EXISTS platform_agency_jurisdiction_authorities_scope
  ON platform_agency_jurisdiction_authorities(status, jurisdiction_code, scope);

CREATE INDEX IF NOT EXISTS platform_agency_jurisdiction_authorities_agency
  ON platform_agency_jurisdiction_authorities(agency_id, status, created_at);

CREATE TABLE IF NOT EXISTS platform_agency_rule_attributions (
  attribution_id TEXT PRIMARY KEY,
  agency_id TEXT NOT NULL REFERENCES platform_agency_registry(agency_id),
  rule_id TEXT NOT NULL,
  program_code TEXT NOT NULL,
  jurisdiction_code TEXT NOT NULL,
  agency_role TEXT NOT NULL CHECK(agency_role IN ('rule_issuer','state_agency','program_administrator')),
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

CREATE INDEX IF NOT EXISTS platform_agency_rule_attributions_scope
  ON platform_agency_rule_attributions(status, program_code, jurisdiction_code, rule_id);

CREATE INDEX IF NOT EXISTS platform_agency_rule_attributions_agency
  ON platform_agency_rule_attributions(agency_id, status, created_at);

CREATE TABLE IF NOT EXISTS platform_agency_services (
  service_id TEXT PRIMARY KEY,
  agency_id TEXT NOT NULL UNIQUE REFERENCES platform_agency_registry(agency_id),
  service_key TEXT NOT NULL UNIQUE,
  service_name TEXT NOT NULL,
  service_kind TEXT NOT NULL CHECK(service_kind = 'local_registry_service'),
  status TEXT NOT NULL CHECK(status IN ('configured','unavailable','retired')),
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_by TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  retired_by TEXT,
  retired_at TEXT
);

CREATE INDEX IF NOT EXISTS platform_agency_services_status
  ON platform_agency_services(status, service_key);
