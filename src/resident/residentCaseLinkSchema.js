export const RESIDENT_CASE_LINK_SCHEMA = `
CREATE TABLE IF NOT EXISTS resident_case_links (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  membership_id INTEGER NOT NULL REFERENCES resident_memberships(id),
  case_kind TEXT NOT NULL CHECK (case_kind IN ('income', 'program-case')),
  case_key TEXT NOT NULL,
  proofed_at TEXT NOT NULL,
  proof_method TEXT NOT NULL DEFAULT 'legacy_unverified'
    CHECK (proof_method IN ('legacy_unverified', 'applicant_access_code', 'person_access_code', 'signed_filing')),
  created_at TEXT NOT NULL,
  disabled_at TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS resident_case_links_active_case
  ON resident_case_links (case_kind, case_key) WHERE disabled_at IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS resident_case_links_active_member
  ON resident_case_links (membership_id, case_kind, case_key) WHERE disabled_at IS NULL;
CREATE INDEX IF NOT EXISTS resident_case_links_membership
  ON resident_case_links (membership_id, case_kind, disabled_at);
`;
