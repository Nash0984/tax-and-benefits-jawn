CREATE TABLE IF NOT EXISTS platform_agency_registry (
  agency_id TEXT PRIMARY KEY,
  legal_name TEXT NOT NULL,
  display_name TEXT NOT NULL,
  identity_source_url TEXT NOT NULL,
  identity_citation TEXT NOT NULL,
  identity_quote TEXT NOT NULL,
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

CREATE TABLE IF NOT EXISTS platform_agency_program_relationships (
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
  status TEXT NOT NULL CHECK(status IN ('recorded','retired')),
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  retired_by TEXT,
  retired_at TEXT
);

CREATE INDEX IF NOT EXISTS platform_agency_program_relationships_scope
  ON platform_agency_program_relationships(status, program_code, jurisdiction_code);

CREATE INDEX IF NOT EXISTS platform_agency_program_relationships_agency
  ON platform_agency_program_relationships(agency_id, status, created_at);

CREATE TABLE IF NOT EXISTS platform_agency_jurisdiction_authorities (
  authority_id TEXT PRIMARY KEY,
  agency_id TEXT NOT NULL REFERENCES platform_agency_registry(agency_id),
  program_code TEXT,
  jurisdiction_code TEXT NOT NULL,
  scope TEXT NOT NULL CHECK(scope IN ('statewide','regional','local')),
  source_checked_on TEXT NOT NULL,
  effective_from TEXT,
  effective_to TEXT,
  source_url TEXT NOT NULL,
  citation TEXT NOT NULL,
  source_quote TEXT NOT NULL,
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

CREATE INDEX IF NOT EXISTS platform_agency_jurisdiction_authorities_program_scope
  ON platform_agency_jurisdiction_authorities(agency_id, status, jurisdiction_code, program_code);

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

CREATE TABLE IF NOT EXISTS platform_agency_scope_reviews (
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

CREATE INDEX IF NOT EXISTS platform_agency_scope_reviews_open
  ON platform_agency_scope_reviews(agency_id, status, program_code, jurisdiction_code);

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

CREATE TABLE IF NOT EXISTS platform_agency_identity_history (
  history_id TEXT PRIMARY KEY,
  agency_id TEXT NOT NULL REFERENCES platform_agency_registry(agency_id),
  legal_name TEXT NOT NULL,
  display_name TEXT NOT NULL,
  identity_source_url TEXT NOT NULL,
  identity_citation TEXT NOT NULL,
  identity_quote TEXT NOT NULL,
  identity_checked_on TEXT NOT NULL,
  replaced_by TEXT NOT NULL,
  replaced_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS platform_agency_identity_history_agency
  ON platform_agency_identity_history(agency_id, replaced_at, history_id);

CREATE TABLE IF NOT EXISTS platform_agency_service_history (
  history_id TEXT PRIMARY KEY,
  service_id TEXT NOT NULL REFERENCES platform_agency_services(service_id),
  service_key TEXT NOT NULL,
  service_name TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('configured','unavailable','retired')),
  replaced_by TEXT NOT NULL,
  replaced_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS platform_agency_service_history_service
  ON platform_agency_service_history(service_id, replaced_at, history_id);
