export function migrateBenefitInterviewSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS resident_benefit_interviews (
      id TEXT PRIMARY KEY,
      agency_id TEXT NOT NULL,
      membership_id INTEGER NOT NULL REFERENCES resident_memberships(id),
      version INTEGER NOT NULL DEFAULT 1,
      step INTEGER NOT NULL DEFAULT 0,
      answers_json TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(answers_json)),
      programs_json TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(programs_json)),
      receipt_json TEXT CHECK (receipt_json IS NULL OR json_valid(receipt_json)),
      submitted_version INTEGER,
      updated_at TEXT NOT NULL
    );
    CREATE UNIQUE INDEX IF NOT EXISTS resident_benefit_interviews_active
      ON resident_benefit_interviews (agency_id, membership_id) WHERE receipt_json IS NULL;
    CREATE INDEX IF NOT EXISTS resident_benefit_interviews_history
      ON resident_benefit_interviews (agency_id, membership_id, updated_at);
  `);
  const columns = new Set(db.prepare('PRAGMA table_info(resident_benefit_interviews)').all().map(({ name }) => name));
  if (!columns.has('identity_proof_case_id')) {
    db.exec('ALTER TABLE resident_benefit_interviews ADD COLUMN identity_proof_case_id TEXT');
  }
}

export function migratePublicBenefitInterviewSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS public_benefit_interviews (
      id TEXT PRIMARY KEY,
      agency_id TEXT NOT NULL,
      token_hash TEXT NOT NULL,
      version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
      step INTEGER NOT NULL DEFAULT 0 CHECK (step >= 0),
      answers_json TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(answers_json)),
      programs_json TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(programs_json)),
      receipt_json TEXT CHECK (receipt_json IS NULL OR json_valid(receipt_json)),
      submitted_version INTEGER,
      updated_at TEXT NOT NULL,
      expires_at TEXT NOT NULL
    );
    CREATE UNIQUE INDEX IF NOT EXISTS public_benefit_interviews_token
      ON public_benefit_interviews (agency_id, token_hash);
    CREATE INDEX IF NOT EXISTS public_benefit_interviews_expiry
      ON public_benefit_interviews (agency_id, expires_at);
  `);
}
