export function ensureContactCenterProviderSchema(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS platform_contact_provider_selection (
    channel_id TEXT PRIMARY KEY,
    provider_id TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    updated_by TEXT NOT NULL REFERENCES platform_owner_accounts(id)
  )`);
  if (db.prepare('PRAGMA foreign_key_list(platform_contact_provider_selection)').all()
    .some((foreignKey) => foreignKey.table === 'platform_owner')) {
    db.exec('BEGIN IMMEDIATE');
    try {
      db.exec(`
      ALTER TABLE platform_contact_provider_selection RENAME TO platform_contact_provider_selection_legacy;
      CREATE TABLE platform_contact_provider_selection (
        channel_id TEXT PRIMARY KEY,
        provider_id TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        updated_by TEXT NOT NULL REFERENCES platform_owner_accounts(id)
      );
      INSERT INTO platform_contact_provider_selection (channel_id, provider_id, updated_at, updated_by)
        SELECT channel_id, provider_id, updated_at, updated_by FROM platform_contact_provider_selection_legacy;
      DROP TABLE platform_contact_provider_selection_legacy;`);
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }
}
