export const PARTNER_MEMBERSHIP_SCHEMA = `
CREATE TABLE IF NOT EXISTS partner_memberships (
  id TEXT PRIMARY KEY,
  partner_id TEXT NOT NULL REFERENCES partners (id),
  clerk_user_id TEXT NOT NULL,
  display_name TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('active', 'disabled')),
  invited_at TEXT NOT NULL,
  joined_at TEXT NOT NULL,
  disabled_at TEXT,
  disabled_by TEXT,
  UNIQUE (partner_id, clerk_user_id)
);

CREATE INDEX IF NOT EXISTS partner_memberships_clerk_user
  ON partner_memberships (clerk_user_id, status);
CREATE INDEX IF NOT EXISTS partner_memberships_partner
  ON partner_memberships (partner_id, status);

CREATE TABLE IF NOT EXISTS partner_membership_invitations (
  id TEXT PRIMARY KEY,
  partner_id TEXT NOT NULL REFERENCES partners (id),
  code_hash TEXT NOT NULL UNIQUE,
  email_hash TEXT NOT NULL,
  issued_by TEXT NOT NULL,
  issued_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  claimed_at TEXT,
  claimed_by TEXT,
  cancelled_at TEXT,
  cancelled_by TEXT
);

CREATE INDEX IF NOT EXISTS partner_membership_invitations_open
  ON partner_membership_invitations (partner_id, expires_at)
  WHERE claimed_at IS NULL AND cancelled_at IS NULL;
`;
