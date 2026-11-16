export const SUPPORT_SCHEMA = `
CREATE TABLE IF NOT EXISTS support_policy (
  id INTEGER PRIMARY KEY CHECK(id = 1), policy_json TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS support_live_contact_approvals (
  channel TEXT NOT NULL,
  purpose TEXT NOT NULL,
  approval_gate TEXT NOT NULL CHECK (approval_gate IN ('consent', 'retention', 'identity', 'operations')),
  status TEXT NOT NULL CHECK (status IN ('disabled', 'approved')),
  policy_version TEXT,
  evidence_reference TEXT,
  updated_by INTEGER REFERENCES staff_users(id),
  updated_at TEXT NOT NULL,
  PRIMARY KEY (channel, purpose, approval_gate)
);
CREATE TABLE IF NOT EXISTS support_guidance (
  id TEXT PRIMARY KEY,
  created_by INTEGER NOT NULL REFERENCES staff_users(id),
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS support_guidance_replacements (
  successor_guidance_id TEXT PRIMARY KEY REFERENCES support_guidance(id) ON DELETE CASCADE,
  predecessor_guidance_id TEXT NOT NULL REFERENCES support_guidance(id),
  linked_by INTEGER NOT NULL REFERENCES staff_users(id),
  linked_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS support_guidance_revisions (
  id TEXT PRIMARY KEY,
  guidance_id TEXT NOT NULL REFERENCES support_guidance(id) ON DELETE CASCADE,
  revision_number INTEGER NOT NULL CHECK (revision_number > 0),
  kind TEXT NOT NULL CHECK (kind IN ('script', 'reference_article')),
  title TEXT NOT NULL,
  jurisdiction TEXT NOT NULL,
  source_title TEXT NOT NULL,
  source_url TEXT NOT NULL,
  reviewed_on TEXT NOT NULL,
  content TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending_review', 'approved', 'rejected')),
  created_by INTEGER NOT NULL REFERENCES staff_users(id),
  created_at TEXT NOT NULL,
  reviewed_by INTEGER REFERENCES staff_users(id),
  reviewed_at TEXT,
  UNIQUE (guidance_id, revision_number)
);
CREATE INDEX IF NOT EXISTS support_guidance_revisions_order
  ON support_guidance_revisions(guidance_id, revision_number DESC);
CREATE UNIQUE INDEX IF NOT EXISTS support_guidance_one_pending_revision
  ON support_guidance_revisions(guidance_id) WHERE status = 'pending_review';
CREATE TABLE IF NOT EXISTS support_guidance_withdrawals (
  guidance_id TEXT PRIMARY KEY REFERENCES support_guidance(id) ON DELETE CASCADE,
  withdrawn_by INTEGER NOT NULL REFERENCES staff_users(id),
  withdrawn_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS support_interactions (
  id TEXT PRIMARY KEY, channel TEXT NOT NULL, category TEXT NOT NULL,
  queue TEXT NOT NULL, status TEXT NOT NULL, assigned_to INTEGER REFERENCES staff_users(id),
  language TEXT NOT NULL, accessibility TEXT NOT NULL, contact_fixture TEXT NOT NULL,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT 'staff_synthetic' CHECK (source IN ('staff_synthetic', 'provider_inbound')),
  provider TEXT
);
CREATE TABLE IF NOT EXISTS support_provider_event_receipts (
  provider_event_hash TEXT PRIMARY KEY,
  provider_message_hash TEXT NOT NULL UNIQUE,
  interaction_id TEXT NOT NULL UNIQUE REFERENCES support_interactions(id) ON DELETE CASCADE,
  received_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS support_reply_content_policies (
  id TEXT PRIMARY KEY,
  purpose TEXT NOT NULL CHECK (length(purpose) BETWEEN 3 AND 500),
  access_roles_json TEXT NOT NULL,
  retention_days INTEGER NOT NULL CHECK (retention_days BETWEEN 1 AND 3650),
  status TEXT NOT NULL CHECK (status IN ('pending_review', 'approved', 'rejected', 'superseded', 'disabled')),
  submitted_by INTEGER NOT NULL REFERENCES staff_users(id),
  submitted_at TEXT NOT NULL,
  reviewed_by INTEGER REFERENCES staff_users(id),
  reviewed_at TEXT
);
CREATE INDEX IF NOT EXISTS support_reply_policy_order
  ON support_reply_content_policies(submitted_at DESC, id);
CREATE TABLE IF NOT EXISTS support_reply_content (
  interaction_id TEXT PRIMARY KEY REFERENCES support_interactions(id) ON DELETE CASCADE,
  policy_id TEXT NOT NULL REFERENCES support_reply_content_policies(id),
  ciphertext TEXT NOT NULL,
  iv TEXT NOT NULL,
  auth_tag TEXT NOT NULL,
  received_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS support_reply_content_expiry ON support_reply_content(expires_at);
CREATE TABLE IF NOT EXISTS support_history (
  id TEXT PRIMARY KEY, interaction_id TEXT NOT NULL REFERENCES support_interactions(id) ON DELETE CASCADE,
  event TEXT NOT NULL, at TEXT NOT NULL, actor_id INTEGER NOT NULL,
  template_id TEXT, outcome TEXT
);
CREATE INDEX IF NOT EXISTS support_history_interaction ON support_history(interaction_id, at);
CREATE TABLE IF NOT EXISTS support_verifications (
  interaction_id TEXT NOT NULL REFERENCES support_interactions(id) ON DELETE CASCADE,
  actor_id INTEGER NOT NULL, expires_at TEXT NOT NULL,
  PRIMARY KEY(interaction_id, actor_id)
);
CREATE TABLE IF NOT EXISTS support_calls (
  id TEXT PRIMARY KEY,
  interaction_id TEXT NOT NULL REFERENCES support_interactions(id) ON DELETE CASCADE,
  state TEXT NOT NULL CHECK (state IN ('practice_connected', 'practice_held', 'practice_ended')),
  assigned_to INTEGER REFERENCES staff_users(id),
  started_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  ended_at TEXT
);
CREATE INDEX IF NOT EXISTS support_calls_interaction ON support_calls(interaction_id, started_at);
CREATE UNIQUE INDEX IF NOT EXISTS support_one_active_practice_call
  ON support_calls(interaction_id)
  WHERE state IN ('practice_connected', 'practice_held');
CREATE TABLE IF NOT EXISTS support_callback_appointments (
  id TEXT PRIMARY KEY,
  interaction_id TEXT NOT NULL REFERENCES support_interactions(id) ON DELETE CASCADE,
  scheduled_at TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('scheduled', 'cancelled')),
  assigned_to INTEGER REFERENCES staff_users(id),
  created_by INTEGER NOT NULL REFERENCES staff_users(id),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS support_callback_by_time ON support_callback_appointments(status, scheduled_at);
CREATE UNIQUE INDEX IF NOT EXISTS support_one_scheduled_callback
  ON support_callback_appointments(interaction_id) WHERE status = 'scheduled';`;
