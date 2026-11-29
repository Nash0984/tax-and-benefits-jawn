export const PARTNER_EVALUATION_SCHEMA = `
CREATE TABLE IF NOT EXISTS partner_rules_evaluations (
  id TEXT PRIMARY KEY,
  agency_id TEXT NOT NULL,
  person_id TEXT NOT NULL,
  program TEXT NOT NULL CHECK (program = 'SNAP'),
  month TEXT NOT NULL,
  compiler_version TEXT NOT NULL,
  input_hash TEXT NOT NULL,
  input_json TEXT NOT NULL,
  rule_hash TEXT NOT NULL,
  rule_json TEXT NOT NULL,
  reference_json TEXT NOT NULL,
  policy_revision INTEGER NOT NULL,
  actor_id TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('started', 'completed', 'failed')),
  solver_json TEXT,
  llm_status TEXT NOT NULL,
  provider_id TEXT,
  model_id TEXT,
  instructions_text TEXT NOT NULL,
  prompt_hash TEXT NOT NULL,
  llm_input_json TEXT,
  llm_output_json TEXT,
  error_code TEXT,
  assistance_error_code TEXT,
  started_at TEXT NOT NULL,
  completed_at TEXT
);
CREATE INDEX IF NOT EXISTS partner_rules_evaluation_history
  ON partner_rules_evaluations (agency_id, person_id, month, started_at DESC);
`;
