export const PLATFORM_CONTACT_PROVIDER_SCHEMA = `
CREATE TABLE IF NOT EXISTS platform_contact_provider_selection (
  channel_id TEXT PRIMARY KEY,
  provider_id TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  updated_by TEXT NOT NULL REFERENCES platform_owner_accounts(id)
);
`;
