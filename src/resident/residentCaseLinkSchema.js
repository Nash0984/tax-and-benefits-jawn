const PROOF_METHODS = "'legacy_unverified', 'applicant_access_code', 'person_access_code', 'signed_filing'";

export function migrateResidentCaseLinkSchema(db) {
  const columns = new Set(db.prepare('PRAGMA table_info(resident_case_links)').all().map(({ name }) => name));
  if (columns.has('proof_method')) return;
  db.exec(`ALTER TABLE resident_case_links ADD COLUMN proof_method TEXT NOT NULL
    DEFAULT 'legacy_unverified' CHECK (proof_method IN (${PROOF_METHODS}))`);
}
