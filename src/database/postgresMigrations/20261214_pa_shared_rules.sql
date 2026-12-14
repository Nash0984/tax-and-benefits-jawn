CREATE TABLE IF NOT EXISTS platform_pa_shared_rule_releases (
  manifest_sha256 TEXT PRIMARY KEY CHECK (manifest_sha256 ~ '^[a-f0-9]{64}$'),
  repository TEXT NOT NULL,
  revision TEXT NOT NULL CHECK (revision ~ '^[a-f0-9]{40}$'),
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS platform_pa_shared_rule_records (
  manifest_sha256 TEXT NOT NULL REFERENCES platform_pa_shared_rule_releases(manifest_sha256) ON DELETE RESTRICT,
  source_path TEXT NOT NULL,
  record_id TEXT NOT NULL,
  program_code TEXT NOT NULL,
  jurisdiction_code TEXT NOT NULL CHECK (jurisdiction_code = 'PA'),
  record_sha256 TEXT NOT NULL CHECK (record_sha256 ~ '^[a-f0-9]{64}$'),
  record_json TEXT NOT NULL CHECK (pg_input_is_valid(record_json, 'json')),
  PRIMARY KEY (manifest_sha256, source_path),
  UNIQUE (manifest_sha256, record_id)
);

CREATE INDEX IF NOT EXISTS platform_pa_shared_rule_lookup
  ON platform_pa_shared_rule_records(manifest_sha256, program_code, jurisdiction_code);
