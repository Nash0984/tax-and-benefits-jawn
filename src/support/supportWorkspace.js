import { createCipheriv, createDecipheriv, createHash, hkdfSync, randomBytes, randomUUID } from 'node:crypto';
import { AppError } from '../errors.js';
import { appendAudit } from '../audit/auditLog.js';
import { withTransaction } from '../database/openDatabase.js';
import { isE164PhoneNumber } from '../messaging/telnyxInboundWebhook.js';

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

const CHANNELS = ['email', 'sms', 'chat', 'phone', 'mail'];
const LIVE_APPROVAL_CHANNELS = [
  { id: 'email', label: 'Email', identityType: 'sender' },
  { id: 'sms', label: 'SMS/text', identityType: 'sender' },
  { id: 'chat', label: 'Web/app chat', identityType: 'sender' },
  { id: 'phone', label: 'Voice/phone', identityType: 'caller' },
  { id: 'mail', label: 'Postal mail', identityType: 'sender' },
  { id: 'push', label: 'Push notifications', identityType: 'sender' },
  { id: 'inApp', label: 'Applicant in-app inbox', identityType: 'sender' },
];
const LIVE_APPROVAL_PURPOSES = [
  { id: 'general_support', label: 'General support' },
  { id: 'private_case_support', label: 'Private case support' },
  { id: 'legal_notice', label: 'Legal notice' },
];
const LIVE_APPROVAL_GATES = ['consent', 'retention', 'identity', 'operations'];
const CATEGORIES = ['general', 'private_case', 'legal_notice'];
const LANGUAGES = ['en', 'es', 'fr', 'other'];
const ACCESSIBILITY = ['standard', 'large_print', 'screen_reader', 'relay'];
const FIXTURES = {
  none: 'No contact stored', email_fixture: 'Fictional email fixture',
  phone_fixture: 'Fictional phone fixture', mail_fixture: 'Fictional postal fixture',
};
const TEMPLATES = [
  { id: 'hours', label: 'Synthetic request for response hours' },
  { id: 'documents', label: 'Synthetic document guidance (no case details)' },
  { id: 'callback', label: 'Synthetic request for human callback' },
  { id: 'notice', label: 'Synthetic notice placeholder — not a legal notice' },
];
const DEFAULT_POLICY = {
  timeZone: 'UTC', days: [1, 2, 3, 4, 5], opens: '09:00', closes: '17:00',
  allowedRoles: ['admin', 'caseworker'], guidanceReviewIntervalDays: 365,
};
const fail = (status, code, message) => { throw new AppError(status, code, message); };
function fields(input, allowed) {
  if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).some((key) => !allowed.includes(key))) {
    fail(400, 'invalid_support_input', 'Use only supported synthetic fields. Never enter contact details, case information, or credentials.');
  }
}
function choice(value, values) {
  if (!values.includes(value)) fail(400, 'invalid_support_choice', 'Choose a supported option.');
  return value;
}

const GUIDANCE_KINDS = ['script', 'reference_article'];
const GUIDANCE_FIELDS = ['kind', 'title', 'jurisdiction', 'sourceTitle', 'sourceUrl', 'reviewedOn', 'content'];
const NEW_GUIDANCE_FIELDS = [...GUIDANCE_FIELDS, 'replacesGuidanceId'];
const GUIDANCE_PRIVACY_PATTERNS = [
  /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i,
  /(?:\+?1[\s.-]?)?(?:\(?\d{3}\)?[\s.-]?)\d{3}[\s.-]?\d{4}/,
  /\b\d{3}-\d{2}-\d{4}\b/,
  /\b(?:case|application|client|account)\s*(?:number|no\.?|#|id)\s*[:#-]?\s*[A-Z0-9-]{3,}\b/i,
  /\b(?:date of birth|social security number|ssn|dob)\b/i,
  /\b(?:caller|client|applicant|customer)\s*:\s/i,
  /\b(?:caller|client|applicant|customer)\b.{0,60}\b(?:said|reported|stated|told|shared|disclosed)\b/i,
  /\b(?:transcript|call recording|recorded call)\b/i,
];

function nonemptyText(value, label, maxLength) {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > maxLength
    || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value)) {
    fail(400, 'invalid_support_guidance', `Enter a valid ${label} of no more than ${maxLength} characters.`);
  }
  return value.trim();
}

function validateGuidance(input, clock, isNew = false) {
  fields(input, isNew ? NEW_GUIDANCE_FIELDS : GUIDANCE_FIELDS);
  const kind = choice(input.kind, GUIDANCE_KINDS);
  const title = nonemptyText(input.title, 'title', 160);
  const jurisdiction = nonemptyText(input.jurisdiction, 'jurisdiction', 120);
  const sourceTitle = nonemptyText(input.sourceTitle, 'source title', 200);
  const content = nonemptyText(input.content, 'guidance text', 12000);
  const reviewedOn = input.reviewedOn;
  if (typeof reviewedOn !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(reviewedOn)
    || Number.isNaN(Date.parse(`${reviewedOn}T00:00:00.000Z`))
    || new Date(`${reviewedOn}T00:00:00.000Z`).toISOString().slice(0, 10) !== reviewedOn
    || reviewedOn > clock().toISOString().slice(0, 10)) {
    fail(400, 'invalid_support_guidance', 'Use a valid source review date that is not in the future.');
  }
  let sourceUrl;
  try {
    sourceUrl = new URL(input.sourceUrl);
  } catch {
    fail(400, 'invalid_support_guidance', 'Use a valid HTTPS source URL.');
  }
  if (sourceUrl.protocol !== 'https:' || sourceUrl.username || sourceUrl.password
    || sourceUrl.href.length > 500
    || GUIDANCE_PRIVACY_PATTERNS.slice(0, 3).some((pattern) => pattern.test(sourceUrl.href))) {
    fail(400, 'invalid_support_guidance', 'Use a valid HTTPS source URL without embedded credentials.');
  }
  if ([title, jurisdiction, sourceTitle, content].some((value) => GUIDANCE_PRIVACY_PATTERNS.some((pattern) => pattern.test(value)))) {
    fail(400, 'support_guidance_private_content', 'Guidance cannot contain contact details, personal case identifiers, caller narratives, or transcripts.');
  }
  const replacementValue = isNew ? input.replacesGuidanceId : null;
  const replacesGuidanceId = replacementValue == null || replacementValue === '' ? null : replacementValue;
  if (replacesGuidanceId !== null
    && (typeof replacesGuidanceId !== 'string' || replacesGuidanceId.length > 100 || !replacesGuidanceId.trim())) {
    fail(400, 'invalid_support_guidance', 'Choose a valid withdrawn guidance item to replace.');
  }
  return { kind, title, jurisdiction, sourceTitle, sourceUrl: sourceUrl.href, reviewedOn, content, replacesGuidanceId };
}

export function createSupportWorkspace({
  db, agencyId, agencyName, clock = () => new Date(),
  contentEncryptionKey = process.env.SUPPORT_CONTENT_ENCRYPTION_KEY ?? process.env.SESSION_SECRET,
}) {
  db.prepare('INSERT OR IGNORE INTO support_policy VALUES (1, ?)').run(JSON.stringify(DEFAULT_POLICY));
  const now = () => clock().toISOString();
  const encryptionKey = typeof contentEncryptionKey === 'string' && Buffer.byteLength(contentEncryptionKey) >= 32
    ? Buffer.from(hkdfSync('sha256', Buffer.from(contentEncryptionKey), Buffer.from(agencyId), Buffer.from('support-inbound-content-v1'), 32))
    : null;
  const insertDefaultApproval = db.prepare(`INSERT OR IGNORE INTO support_live_contact_approvals
    (channel, purpose, approval_gate, status, policy_version, evidence_reference, updated_by, updated_at)
    VALUES (?, ?, ?, 'disabled', NULL, NULL, NULL, ?)`);
  for (const channel of LIVE_APPROVAL_CHANNELS) {
    for (const purpose of LIVE_APPROVAL_PURPOSES) {
      for (const gate of LIVE_APPROVAL_GATES) {
        insertDefaultApproval.run(channel.id, purpose.id, gate, now());
      }
    }
  }
  const policy = () => ({ ...DEFAULT_POLICY, ...JSON.parse(db.prepare('SELECT policy_json FROM support_policy WHERE id = 1').get().policy_json) });
  function permitted(user) {
    const active = user && db.prepare('SELECT id, role FROM staff_users WHERE id = ? AND disabled_at IS NULL').get(user.id);
    if (!active || active.role !== user.role || !policy().allowedRoles.includes(active.role)) {
      fail(403, 'support_not_authorized', 'Your agency role cannot use this support workspace.');
    }
  }
  function admin(user) {
    if (user.role !== 'admin') fail(403, 'support_admin_required', 'An agency administrator must perform this action.');
  }
  function activeReplyPolicy() {
    return db.prepare(`SELECT * FROM support_reply_content_policies
      WHERE status = 'approved' ORDER BY reviewed_at DESC, submitted_at DESC, id DESC LIMIT 1`).get() ?? null;
  }
  function replyCipherContext(interactionId, policyId) {
    return Buffer.from(`${agencyId}\u0000${interactionId}\u0000${policyId}`);
  }
  function encryptReply(text, interactionId, policyId) {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', encryptionKey, iv);
    cipher.setAAD(replyCipherContext(interactionId, policyId));
    const ciphertext = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
    return { ciphertext: ciphertext.toString('base64'), iv: iv.toString('base64'), authTag: cipher.getAuthTag().toString('base64') };
  }
  function decryptReply(record, interactionId) {
    const decipher = createDecipheriv('aes-256-gcm', encryptionKey, Buffer.from(record.iv, 'base64'));
    decipher.setAAD(replyCipherContext(interactionId, record.policy_id));
    decipher.setAuthTag(Buffer.from(record.auth_tag, 'base64'));
    return Buffer.concat([
      decipher.update(Buffer.from(record.ciphertext, 'base64')),
      decipher.final(),
    ]).toString('utf8');
  }
  function deleteRetainedReplies(reason, actor, policyId = null) {
    const records = db.prepare(`SELECT interaction_id AS interactionId, policy_id AS policyId
      FROM support_reply_content${policyId ? ' WHERE policy_id = ?' : ''}`)
      .all(...(policyId ? [policyId] : []));
    const at = now();
    for (const record of records) {
      appendAudit(db, {
        actor,
        event: `support.provider_reply_${reason}`,
        at,
        details: { agencyId, interactionId: record.interactionId, policyId: record.policyId },
      });
    }
    db.prepare(`DELETE FROM support_reply_content${policyId ? ' WHERE policy_id = ?' : ''}`)
      .run(...(policyId ? [policyId] : []));
    return records.length;
  }
  function expire() {
    // Development-only fixed lifetime; live retention needs separate agency approval.
    const cutoff = new Date(clock().getTime() - 7 * 86400000).toISOString();
    withTransaction(db, () => {
      const at = now();
      const expired = db.prepare(`SELECT interaction_id AS interactionId, policy_id AS policyId
        FROM support_reply_content WHERE expires_at <= ?`).all(at);
      for (const record of expired) {
        appendAudit(db, {
          actor: 'support-retention-service',
          event: 'support.provider_reply_expired',
          at,
          details: { agencyId, interactionId: record.interactionId, policyId: record.policyId },
        });
      }
      db.prepare('DELETE FROM support_reply_content WHERE expires_at <= ?').run(at);
      db.prepare(`DELETE FROM support_interactions
        WHERE updated_at <= ?
          AND id NOT IN (SELECT interaction_id FROM support_reply_content WHERE expires_at > ?)`)
        .run(cutoff, at);
      db.prepare('DELETE FROM support_verifications WHERE expires_at <= ?').run(at);
    });
  }
  function row(id) {
    const result = typeof id === 'string' && db.prepare('SELECT * FROM support_interactions WHERE id = ?').get(id);
    if (!result) fail(404, 'support_not_found', 'This interaction is not available in this agency.');
    return result;
  }
  function verification(item, user) {
    return db.prepare('SELECT expires_at FROM support_verifications WHERE interaction_id = ? AND actor_id = ? AND expires_at > ?')
      .get(item.id, user.id, now())?.expires_at ?? null;
  }
  function summary(item, user) {
    const expires = verification(item, user);
    const call = db.prepare(`SELECT id, state, assigned_to AS assignedTo, started_at AS startedAt,
      updated_at AS updatedAt, ended_at AS endedAt FROM support_calls
      WHERE interaction_id = ? ORDER BY started_at DESC LIMIT 1`).get(item.id) ?? null;
    const appointment = db.prepare(`SELECT id, scheduled_at AS scheduledAt, status,
      assigned_to AS assignedTo, created_at AS createdAt FROM support_callback_appointments
      WHERE interaction_id = ? ORDER BY created_at DESC LIMIT 1`).get(item.id) ?? null;
    return {
      id: item.id, channel: item.channel, category: item.category, queue: item.queue,
      status: item.status, assignedTo: item.assigned_to, language: item.language,
      accessibility: item.accessibility, createdAt: item.created_at, updatedAt: item.updated_at,
      source: item.source ?? 'staff_synthetic', provider: item.provider ?? null,
      contactLabel: FIXTURES[item.contact_fixture], verified: Boolean(expires), call, appointment,
    };
  }
  function replyReviewAllowed(user, item, active = activeReplyPolicy()) {
    if (!encryptionKey || !active || item.source !== 'provider_inbound') return false;
    let roles;
    try { roles = JSON.parse(active.access_roles_json); } catch { return false; }
    return Array.isArray(roles) && roles.includes(user.role);
  }
  function replyContentPolicy(user) {
    const latest = db.prepare(`SELECT p.*, submitter.display_name AS submitted_by_name,
      reviewer.display_name AS reviewed_by_name
      FROM support_reply_content_policies p
      JOIN staff_users submitter ON submitter.id = p.submitted_by
      LEFT JOIN staff_users reviewer ON reviewer.id = p.reviewed_by
      ORDER BY p.submitted_at DESC, p.id DESC LIMIT 1`).get() ?? null;
    if (user.role !== 'admin') {
      const active = activeReplyPolicy();
      return { enabled: Boolean(active && replyReviewAllowed(user, { source: 'provider_inbound' }, active)) };
    }
    if (!latest) return { encryptionAvailable: Boolean(encryptionKey), active: null, pending: null };
    const details = (record) => {
      if (!record) return null;
      const names = db.prepare(`SELECT submitter.display_name AS submittedBy, reviewer.display_name AS reviewedBy
        FROM support_reply_content_policies p
        JOIN staff_users submitter ON submitter.id = p.submitted_by
        LEFT JOIN staff_users reviewer ON reviewer.id = p.reviewed_by WHERE p.id = ?`).get(record.id);
      return {
        id: record.id, purpose: record.purpose, accessRoles: JSON.parse(record.access_roles_json),
        retentionDays: record.retention_days, status: record.status,
        submittedById: record.submitted_by,
        submittedBy: record.submitted_by_name ?? names?.submittedBy,
        submittedAt: record.submitted_at,
        reviewedBy: record.reviewed_by_name ?? names?.reviewedBy,
        reviewedAt: record.reviewed_at,
      };
    };
    const active = activeReplyPolicy();
    const pending = db.prepare(`SELECT p.*, submitter.display_name AS submitted_by_name,
      reviewer.display_name AS reviewed_by_name
      FROM support_reply_content_policies p
      JOIN staff_users submitter ON submitter.id = p.submitted_by
      LEFT JOIN staff_users reviewer ON reviewer.id = p.reviewed_by
      WHERE p.status = 'pending_review' ORDER BY p.submitted_at DESC, p.id DESC LIMIT 1`).get() ?? null;
    return { encryptionAvailable: Boolean(encryptionKey), active: details(active), pending: details(pending), latest: details(latest) };
  }
  function guidanceRevision(row) {
    const reviewDueOn = row.status === 'approved'
      ? reviewDueDate(row.reviewed_on, policy().guidanceReviewIntervalDays)
      : null;
    return {
      id: row.id, revision: row.revision_number, kind: row.kind, title: row.title,
      jurisdiction: row.jurisdiction, sourceTitle: row.source_title, sourceUrl: row.source_url,
      reviewedOn: row.reviewed_on, content: row.content, status: row.status,
      createdBy: row.created_by_name, createdById: row.created_by, createdAt: row.created_at,
      reviewer: row.reviewer_name, approvedAt: row.reviewed_at,
      reviewDueOn,
      reviewOverdue: reviewDueOn !== null && reviewDueOn < clock().toISOString().slice(0, 10),
    };
  }
  function reviewDueDate(reviewedOn, intervalDays) {
    const due = new Date(`${reviewedOn}T00:00:00.000Z`);
    due.setUTCDate(due.getUTCDate() + intervalDays);
    return due.toISOString().slice(0, 10);
  }
  function listGuidance(user) {
    permitted(user);
    const guides = db.prepare('SELECT id FROM support_guidance ORDER BY created_at DESC, id').all();
    const result = [];
    for (const guide of guides) {
      const revisions = db.prepare(`SELECT r.*, author.display_name AS created_by_name, reviewer.display_name AS reviewer_name
        FROM support_guidance_revisions r
        JOIN staff_users author ON author.id = r.created_by
        LEFT JOIN staff_users reviewer ON reviewer.id = r.reviewed_by
        WHERE r.guidance_id = ? ORDER BY r.revision_number DESC`).all(guide.id).map(guidanceRevision);
      const latestApproved = revisions.find((revision) => revision.status === 'approved') ?? null;
      const withdrawal = db.prepare(`SELECT w.withdrawn_at, staff.display_name AS withdrawn_by_name
        FROM support_guidance_withdrawals w
        JOIN staff_users staff ON staff.id = w.withdrawn_by
        WHERE w.guidance_id = ?`).get(guide.id) ?? null;
      if (user.role !== 'admin') {
        if (latestApproved && !withdrawal) {
          const { createdById: _createdById, ...publishedRevision } = latestApproved;
          result.push({ id: guide.id, latestApproved: publishedRevision });
        }
        continue;
      }
      const pendingRevision = revisions.find((revision) => revision.status === 'pending_review') ?? null;
      if (pendingRevision) pendingRevision.canReview = pendingRevision.createdById !== user.id;
      const replaces = db.prepare(`SELECT predecessor.id, revision.title
        FROM support_guidance_replacements replacement
        JOIN support_guidance predecessor ON predecessor.id = replacement.predecessor_guidance_id
        LEFT JOIN support_guidance_revisions revision ON revision.id = (
          SELECT approved.id FROM support_guidance_revisions approved
          WHERE approved.guidance_id = predecessor.id AND approved.status = 'approved'
          ORDER BY approved.revision_number DESC LIMIT 1
        )
        WHERE replacement.successor_guidance_id = ?`).get(guide.id);
      const replacedBy = db.prepare(`SELECT successor.id, revision.title,
          CASE WHEN withdrawal.guidance_id IS NOT NULL THEN 'withdrawn'
            WHEN revision.status = 'approved' THEN 'approved'
            WHEN revision.status = 'pending_review' THEN 'pending_review'
            ELSE 'not_approved' END AS status
        FROM support_guidance_replacements replacement
        JOIN support_guidance successor ON successor.id = replacement.successor_guidance_id
        LEFT JOIN support_guidance_withdrawals withdrawal ON withdrawal.guidance_id = successor.id
        LEFT JOIN support_guidance_revisions revision
          ON revision.guidance_id = successor.id
          AND revision.revision_number = (SELECT MAX(latest.revision_number)
            FROM support_guidance_revisions latest WHERE latest.guidance_id = successor.id)
        WHERE replacement.predecessor_guidance_id = ? ORDER BY successor.created_at, successor.id`)
        .all(guide.id).map((item) => ({ id: item.id, title: item.title, status: item.status }));
      result.push({
        id: guide.id,
        latestApproved,
        pendingRevision,
        revisions,
        replacesGuidance: replaces ? { id: replaces.id, title: replaces.title } : null,
        replacedBy,
        withdrawal: withdrawal ? {
          withdrawnBy: withdrawal.withdrawn_by_name,
          withdrawnAt: withdrawal.withdrawn_at,
        } : null,
      });
    }
    return result;
  }
  function createGuidance(input, user) {
    permitted(user);
    admin(user);
    const guidance = validateGuidance(input, clock, true);
    if (guidance.replacesGuidanceId) {
      const predecessor = db.prepare('SELECT id FROM support_guidance WHERE id = ?')
        .get(guidance.replacesGuidanceId);
      if (!predecessor) fail(404, 'support_guidance_not_found', 'This guidance is not available in this agency.');
      if (!db.prepare('SELECT 1 FROM support_guidance_withdrawals WHERE guidance_id = ?')
        .get(guidance.replacesGuidanceId)) {
        fail(409, 'support_guidance_replacement_not_withdrawn', 'Only withdrawn guidance can be marked as replaced.');
      }
    }
    const id = randomUUID();
    const revisionId = randomUUID();
    const at = now();
    withTransaction(db, () => {
      db.prepare('INSERT INTO support_guidance VALUES (?, ?, ?)').run(id, user.id, at);
      if (guidance.replacesGuidanceId) {
        db.prepare(`INSERT INTO support_guidance_replacements
          (successor_guidance_id, predecessor_guidance_id, linked_by, linked_at)
          VALUES (?, ?, ?, ?)`).run(id, guidance.replacesGuidanceId, user.id, at);
      }
      db.prepare(`INSERT INTO support_guidance_revisions
        (id, guidance_id, revision_number, kind, title, jurisdiction, source_title, source_url,
         reviewed_on, content, status, created_by, created_at)
        VALUES (?, ?, 1, ?, ?, ?, ?, ?, ?, ?, 'pending_review', ?, ?)`)
        .run(revisionId, id, guidance.kind, guidance.title, guidance.jurisdiction, guidance.sourceTitle,
          guidance.sourceUrl, guidance.reviewedOn, guidance.content, user.id, at);
      appendAudit(db, { actor: `staff:${user.id}`, event: 'support.guidance_revision_submitted', at,
        details: { agencyId, guidanceId: id, revisionId, revision: 1, kind: guidance.kind } });
    });
    return listGuidance(user).find((item) => item.id === id);
  }
  function reviseGuidance(id, input, user) {
    permitted(user);
    admin(user);
    const guide = db.prepare('SELECT id FROM support_guidance WHERE id = ?').get(id);
    if (!guide) fail(404, 'support_guidance_not_found', 'This guidance is not available in this agency.');
    if (db.prepare('SELECT 1 FROM support_guidance_withdrawals WHERE guidance_id = ?').get(id)) {
      fail(409, 'support_guidance_withdrawn', 'Withdrawn guidance cannot be revised or republished.');
    }
    if (db.prepare("SELECT 1 FROM support_guidance_revisions WHERE guidance_id = ? AND status = 'pending_review'").get(id)) {
      fail(409, 'support_guidance_review_pending', 'Finish reviewing the pending revision before submitting another.');
    }
    const guidance = validateGuidance(input, clock);
    const revision = db.prepare('SELECT COALESCE(MAX(revision_number), 0) + 1 AS next FROM support_guidance_revisions WHERE guidance_id = ?').get(id).next;
    const revisionId = randomUUID();
    const at = now();
    withTransaction(db, () => {
      db.prepare(`INSERT INTO support_guidance_revisions
        (id, guidance_id, revision_number, kind, title, jurisdiction, source_title, source_url,
         reviewed_on, content, status, created_by, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending_review', ?, ?)`)
        .run(revisionId, id, revision, guidance.kind, guidance.title, guidance.jurisdiction,
          guidance.sourceTitle, guidance.sourceUrl, guidance.reviewedOn, guidance.content, user.id, at);
      appendAudit(db, { actor: `staff:${user.id}`, event: 'support.guidance_revision_submitted', at,
        details: { agencyId, guidanceId: id, revisionId, revision, kind: guidance.kind } });
    });
    return listGuidance(user).find((item) => item.id === id);
  }
  function reviewGuidance(id, revisionId, input, user) {
    permitted(user);
    admin(user);
    fields(input, ['decision']);
    const decision = choice(input.decision, ['approve', 'reject']);
    const revision = db.prepare(`SELECT * FROM support_guidance_revisions
      WHERE id = ? AND guidance_id = ?`).get(revisionId, id);
    if (!revision) fail(404, 'support_guidance_revision_not_found', 'This guidance revision is not available in this agency.');
    if (db.prepare('SELECT 1 FROM support_guidance_withdrawals WHERE guidance_id = ?').get(id)) {
      fail(409, 'support_guidance_withdrawn', 'Withdrawn guidance cannot be reviewed or republished.');
    }
    if (revision.status !== 'pending_review') {
      fail(409, 'support_guidance_already_reviewed', 'Only a pending revision can be reviewed.');
    }
    if (revision.created_by === user.id) {
      fail(403, 'support_guidance_independent_review_required', 'A different active agency administrator must review this revision.');
    }
    const at = now();
    const status = decision === 'approve' ? 'approved' : 'rejected';
    withTransaction(db, () => {
      db.prepare('UPDATE support_guidance_revisions SET status = ?, reviewed_by = ?, reviewed_at = ? WHERE id = ? AND status = ?')
        .run(status, user.id, at, revisionId, 'pending_review');
      appendAudit(db, { actor: `staff:${user.id}`, event: `support.guidance_revision_${status}`, at,
        details: { agencyId, guidanceId: id, revisionId, revision: revision.revision_number } });
    });
    return listGuidance(user).find((item) => item.id === id);
  }
  function withdrawGuidance(id, user) {
    permitted(user);
    admin(user);
    const guide = db.prepare('SELECT id FROM support_guidance WHERE id = ?').get(id);
    if (!guide) fail(404, 'support_guidance_not_found', 'This guidance is not available in this agency.');
    if (!db.prepare("SELECT 1 FROM support_guidance_revisions WHERE guidance_id = ? AND status = 'approved'").get(id)) {
      fail(409, 'support_guidance_not_published', 'Only published guidance can be withdrawn.');
    }
    if (db.prepare('SELECT 1 FROM support_guidance_withdrawals WHERE guidance_id = ?').get(id)) {
      fail(409, 'support_guidance_already_withdrawn', 'This guidance has already been withdrawn.');
    }
    const at = now();
    withTransaction(db, () => {
      db.prepare('INSERT INTO support_guidance_withdrawals (guidance_id, withdrawn_by, withdrawn_at) VALUES (?, ?, ?)')
        .run(id, user.id, at);
      appendAudit(db, {
        actor: `staff:${user.id}`,
        event: 'support.guidance_withdrawn',
        at,
        details: { agencyId, guidanceId: id },
      });
    });
    return listGuidance(user).find((item) => item.id === id);
  }
  function event(item, user, name, templateId = null, outcome = null) {
    const at = now();
    db.prepare('INSERT INTO support_history VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(randomUUID(), item.id, name, at, user.id, templateId, outcome);
    db.prepare('UPDATE support_interactions SET updated_at = ? WHERE id = ?').run(at, item.id);
    // Deliberately exclude content, contacts, case IDs, preferences, and verification evidence.
    appendAudit(db, { actor: `staff:${user.id}`, event: `support.${name}`, at,
      details: { agencyId, interactionId: item.id, mode: 'synthetic' } });
  }
  function detail(id, user) {
    permitted(user);
    expire();
    const item = row(id);
    const expires = verification(item, user);
    const locked = item.category !== 'general' && !expires;
    const history = db.prepare(`SELECT id, event, at, actor_id AS actorId, template_id AS templateId, outcome
      FROM support_history WHERE interaction_id = ? ORDER BY at, rowid`).all(id)
      .map((entry) => locked ? { ...entry, templateId: null } : entry);
    const activeReply = activeReplyPolicy();
    const retainedReply = db.prepare(`SELECT policy_id FROM support_reply_content
      WHERE interaction_id = ? AND expires_at > ?`).get(id, now());
    return {
      ...summary(item, user), verificationExpiresAt: expires, contentLocked: locked, history,
      canReviewInboundReply: Boolean(retainedReply && retainedReply.policy_id === activeReply?.id
        && replyReviewAllowed(user, item, activeReply)),
    };
  }
  function reviewInboundReply(id, user) {
    permitted(user);
    expire();
    const item = row(id);
    const active = activeReplyPolicy();
    if (!replyReviewAllowed(user, item, active)) {
      fail(403, 'support_reply_review_not_authorized', 'Your agency role is not authorized to review this inbound reply.');
    }
    const record = db.prepare(`SELECT policy_id, ciphertext, iv, auth_tag, expires_at
      FROM support_reply_content WHERE interaction_id = ? AND expires_at > ?`)
      .get(id, now());
    if (!record || record.policy_id !== active.id) {
      fail(404, 'support_reply_content_unavailable', 'No retained inbound reply is available for this interaction.');
    }
    const text = decryptReply(record, item.id);
    appendAudit(db, {
      actor: `staff:${user.id}`,
      event: 'support.provider_reply_viewed',
      at: now(),
      details: { agencyId, interactionId: item.id, policyId: record.policy_id },
    });
    return { text, expiresAt: record.expires_at };
  }
  function contactCenterStats() {
    const stats = db.prepare(`SELECT
      COUNT(DISTINCT CASE WHEN i.channel = 'phone' THEN i.id END) AS phoneInteractions,
      COUNT(DISTINCT i.id) AS totalInteractions,
      COUNT(DISTINCT CASE WHEN i.channel = 'phone' AND c.state IN ('practice_connected', 'practice_held') THEN i.id END) AS activePracticeCalls,
      COUNT(DISTINCT CASE WHEN i.status = 'awaiting_human' THEN i.id END) AS awaitingHuman,
      COUNT(DISTINCT CASE WHEN s.disabled_at IS NULL THEN i.assigned_to END) AS assignedStaff,
      COUNT(DISTINCT CASE WHEN i.channel = 'phone' AND a.status = 'scheduled' THEN i.id END) AS scheduledCallbacks
      FROM support_interactions i
      LEFT JOIN support_calls c ON c.interaction_id = i.id
      LEFT JOIN support_callback_appointments a ON a.interaction_id = i.id
      LEFT JOIN staff_users s ON s.id = i.assigned_to`).get();
    const interactionsByChannel = Object.fromEntries(CHANNELS.map((channel) => [channel, 0]));
    for (const row of db.prepare('SELECT channel, COUNT(*) AS count FROM support_interactions GROUP BY channel').all()) {
      interactionsByChannel[row.channel] = Number(row.count);
    }
    return {
      ...Object.fromEntries(Object.entries(stats).map(([key, value]) => [key, Number(value)])),
      interactionsByChannel,
    };
  }
  function liveContactApprovals() {
    const saved = db.prepare(`SELECT channel, purpose, approval_gate AS gate, status, policy_version AS policyVersion,
      evidence_reference AS evidenceReference, updated_by AS updatedBy, updated_at AS updatedAt
      FROM support_live_contact_approvals`).all();
    const byKey = new Map(saved.map((item) => [`${item.channel}:${item.purpose}:${item.gate}`, item]));
    return LIVE_APPROVAL_CHANNELS.flatMap((channel) => LIVE_APPROVAL_PURPOSES.map((purpose) => ({
      channel: channel.id,
      channelLabel: channel.label,
      purpose: purpose.id,
      purposeLabel: purpose.label,
      identityType: channel.identityType,
      approvals: Object.fromEntries(LIVE_APPROVAL_GATES.map((gate) => {
        const record = byKey.get(`${channel.id}:${purpose.id}:${gate}`);
        return [gate, record ? {
          status: record.status,
          policyVersion: record.policyVersion,
          evidenceReference: record.evidenceReference,
          updatedBy: record.updatedBy,
          updatedAt: record.updatedBy === null ? null : record.updatedAt,
        } : { status: 'disabled', policyVersion: null, evidenceReference: null, updatedBy: null, updatedAt: null }];
      })),
    })));
  }
  function overview(user) {
    permitted(user);
    expire();
    return {
      agencyName, mode: 'synthetic', liveEnabled: false, recordingEnabled: false,
      policy: policy(), canConfigure: user.role === 'admin', channels: CHANNELS, templates: TEMPLATES,
      replyContentPolicy: replyContentPolicy(user),
      liveContactApprovals: liveContactApprovals(),
      canManageGuidance: user.role === 'admin', guidance: listGuidance(user),
      staff: db.prepare('SELECT id, display_name AS displayName, role FROM staff_users WHERE disabled_at IS NULL AND platform_owner_id IS NULL ORDER BY display_name').all(),
      contactCenterStats: contactCenterStats(),
      interactions: db.prepare('SELECT * FROM support_interactions ORDER BY updated_at DESC, rowid DESC LIMIT 200').all().map((item) => summary(item, user)),
    };
  }
  function create(input, user) {
    permitted(user);
    fields(input, ['channel', 'category', 'language', 'accessibility', 'contactFixture']);
    const channel = choice(input.channel, CHANNELS);
    const category = choice(input.category, CATEGORIES);
    if (category === 'legal_notice') admin(user);
    const language = choice(input.language ?? 'en', LANGUAGES);
    const accessibility = choice(input.accessibility ?? 'standard', ACCESSIBILITY);
    const fixture = choice(input.contactFixture ?? 'none', Object.keys(FIXTURES));
    const compatible = { email: ['none', 'email_fixture'], sms: ['none', 'phone_fixture'], phone: ['none', 'phone_fixture'], chat: ['none'], mail: ['none', 'mail_fixture'] };
    choice(fixture, compatible[channel]);
    const id = randomUUID();
    withTransaction(db, () => {
      db.prepare(`INSERT INTO support_interactions
        (id, channel, category, queue, status, assigned_to, language, accessibility, contact_fixture, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?)`)
        .run(id, channel, category, { general: 'general', private_case: 'casework', legal_notice: 'notices' }[category],
          'open', language, accessibility, fixture, now(), now());
      event(row(id), user, 'created');
    });
    return detail(id, user);
  }
  function receiveTelnyxInbound(input) {
    if (!input || typeof input !== 'object'
      || typeof input.providerEventId !== 'string' || input.providerEventId.length < 1 || input.providerEventId.length > 200
      || typeof input.providerMessageId !== 'string' || input.providerMessageId.length < 1 || input.providerMessageId.length > 200
      || !Array.isArray(input.destinations) || input.destinations.length < 1 || input.destinations.length > 10
      || input.destinations.some((destination) => !isE164PhoneNumber(destination))) {
      fail(400, 'invalid_provider_event', 'The provider event is not valid.');
    }
    const providerEventHash = createHash('sha256').update(`telnyx:event:${input.providerEventId}`).digest('hex');
    const providerMessageHash = createHash('sha256').update(`telnyx:message:${input.providerMessageId}`).digest('hex');
    const at = now();
    const interactionId = randomUUID();
    return withTransaction(db, () => {
      if (db.prepare(`SELECT 1 FROM support_provider_event_receipts
        WHERE provider_event_hash = ? OR provider_message_hash = ?`).get(providerEventHash, providerMessageHash)) {
        return { accepted: true, duplicate: true };
      }
      db.prepare(`INSERT INTO support_interactions
        (id, channel, category, queue, status, assigned_to, language, accessibility, contact_fixture,
         created_at, updated_at, source, provider)
        VALUES (?, 'sms', 'general', 'general', 'awaiting_human', NULL, 'en', 'standard', 'none', ?, ?, 'provider_inbound', 'telnyx')`)
        .run(interactionId, at, at);
      db.prepare('INSERT INTO support_provider_event_receipts VALUES (?, ?, ?, ?)')
        .run(providerEventHash, providerMessageHash, interactionId, at);
      db.prepare('INSERT INTO support_history VALUES (?, ?, ?, ?, 0, NULL, ?)')
        .run(randomUUID(), interactionId, 'provider_received', at, 'verified_provider_event');
      const replyPolicy = activeReplyPolicy();
      if (encryptionKey && replyPolicy && typeof input.text === 'string'
        && input.text.trim() && input.text.length <= 5000
        && !/[\u0000-\u0008\u000b\u000c\u000e\u000f\u0010-\u001f\u007f]/.test(input.text)) {
        const encrypted = encryptReply(input.text, interactionId, replyPolicy.id);
        const expiresAt = new Date(clock().getTime() + replyPolicy.retention_days * 86400000).toISOString();
        db.prepare(`INSERT INTO support_reply_content
          (interaction_id, policy_id, ciphertext, iv, auth_tag, received_at, expires_at)
          VALUES (?, ?, ?, ?, ?, ?, ?)`)
          .run(interactionId, replyPolicy.id, encrypted.ciphertext, encrypted.iv, encrypted.authTag, at, expiresAt);
      }
      appendAudit(db, {
        actor: 'provider:telnyx',
        event: 'support.provider_inbound_received',
        at,
        details: { agencyId, interactionId, provider: 'telnyx', mode: 'verified_inbound' },
      });
      return { accepted: true, duplicate: false };
    });
  }
  function verify(id, input, user) {
    permitted(user);
    expire();
    fields(input, ['identityVerified', 'authorityVerified']);
    const item = row(id);
    if (item.category === 'legal_notice') admin(user);
    if (input.identityVerified !== true || input.authorityVerified !== true) {
      fail(400, 'support_verification_required', 'Confirm synthetic identity and authority to discuss this interaction.');
    }
    withTransaction(db, () => {
      db.prepare('INSERT OR REPLACE INTO support_verifications VALUES (?, ?, ?)')
        .run(id, user.id, new Date(clock().getTime() + 10 * 60000).toISOString());
      event(item, user, 'verified');
    });
    return detail(id, user);
  }
  function message(id, input, user) {
    permitted(user);
    expire();
    const item = row(id);
    const allowedMessageFields = ['templateId', 'direction', 'outcome'];
    if (item.category === 'legal_notice') allowedMessageFields.push('noticeApproved');
    fields(input, allowedMessageFields);
    if (item.status === 'resolved') fail(409, 'support_resolved', 'Reopen this interaction first.');
    if (item.category === 'legal_notice') admin(user);
    if (item.category !== 'general' && !verification(item, user)) {
      fail(403, 'support_verification_required', 'Verify synthetic identity and authority before viewing or discussing private information.');
    }
    const templateId = choice(input.templateId, TEMPLATES.map((entry) => entry.id));
    if ((item.category === 'legal_notice') !== (templateId === 'notice')) {
      fail(400, 'support_notice_template', 'Use the notice placeholder only in the legal notice queue.');
    }
    const direction = choice(input.direction, ['inbound', 'outbound']);
    const outcome = choice(input.outcome, direction === 'inbound' ? ['simulated_received'] : ['simulated_delivered', 'failed', 'unknown']);
    if (item.category === 'legal_notice' && direction === 'outbound' && input.noticeApproved !== true) {
      fail(400, 'support_notice_approval_required', 'Confirm synthetic notice review. This does not deliver a legally valid notice.');
    }
    withTransaction(db, () => event(item, user, direction, templateId, outcome));
    return detail(id, user);
  }
  function update(id, input, user) {
    permitted(user);
    expire();
    const action = choice(input?.action, ['assign', 'handoff', 'escalate', 'resolve', 'reopen', 'preferences']);
    fields(input, action === 'preferences' ? ['action', 'language', 'accessibility']
      : ['assign', 'handoff'].includes(action) ? ['action', 'assignedTo'] : ['action']);
    const item = row(id);
    let assignee = item.assigned_to;
    let status = item.status;
    let queue = item.queue;
    let language = item.language;
    let accessibility = item.accessibility;
    const activeCall = db.prepare(`SELECT 1 FROM support_calls
      WHERE interaction_id = ? AND state IN ('practice_connected', 'practice_held')`).get(id);
    if (activeCall && ['assign', 'handoff', 'escalate', 'resolve', 'reopen'].includes(action)) {
      fail(409, 'support_call_active', 'End the practice call before changing ownership or resolving the interaction.');
    }
    if (item.status === 'escalated' && ['assign', 'resolve', 'reopen', 'handoff'].includes(action)) admin(user);
    if (item.status === 'resolved' && action !== 'reopen') fail(409, 'support_resolved', 'Reopen this interaction first.');
    if (['assign', 'handoff'].includes(action)) {
      assignee = input.assignedTo;
      if (assignee !== null && (!Number.isSafeInteger(assignee) || !db.prepare('SELECT 1 FROM staff_users WHERE id = ? AND disabled_at IS NULL').get(assignee))) {
        fail(400, 'support_invalid_assignee', 'Choose active staff from this agency.');
      }
      if (action === 'assign' && user.role !== 'admin' && assignee !== user.id) admin(user);
      if (action === 'handoff') {
        if (assignee === null) fail(400, 'support_assignee_required', 'Choose a human staff recipient.');
        if (user.role !== 'admin' && item.assigned_to !== null && item.assigned_to !== user.id) fail(403, 'support_assignment_required', 'Only the assigned worker or an administrator may hand off.');
        status = 'awaiting_human';
      } else status = 'open';
      queue = { general: 'general', private_case: 'casework', legal_notice: 'notices' }[item.category];
    }
    if (action === 'escalate') { status = 'escalated'; queue = 'escalation'; assignee = null; }
    if (action === 'resolve') {
      if (user.role !== 'admin' && item.assigned_to !== user.id) fail(403, 'support_assignment_required', 'Only the assigned worker or an administrator may resolve.');
      status = 'resolved';
    }
    if (action === 'reopen') {
      status = 'open';
      queue = { general: 'general', private_case: 'casework', legal_notice: 'notices' }[item.category];
    }
    if (action === 'preferences') {
      language = choice(input.language, LANGUAGES);
      accessibility = choice(input.accessibility, ACCESSIBILITY);
    }
    withTransaction(db, () => {
      db.prepare('UPDATE support_interactions SET assigned_to = ?, status = ?, queue = ?, language = ?, accessibility = ? WHERE id = ?')
        .run(assignee, status, queue, language, accessibility, id);
      // Assignment is not identity verification; prior attestations do not transfer with a handoff.
      if (['assign', 'handoff', 'escalate', 'resolve', 'reopen'].includes(action)) {
        db.prepare('DELETE FROM support_verifications WHERE interaction_id = ?').run(id);
      }
      event(item, user, action);
    });
    return detail(id, user);
  }
  function callControl(id, input, user) {
    permitted(user);
    expire();
    const action = choice(input?.action, ['start', 'hold', 'resume', 'warm_transfer', 'end']);
    fields(input, action === 'warm_transfer' ? ['action', 'assignedTo'] : ['action']);
    const item = row(id);
    if (item.channel !== 'phone') fail(400, 'support_phone_required', 'Practice call controls are only available for phone interactions.');
    if (item.status === 'resolved') fail(409, 'support_resolved', 'Reopen this interaction first.');
    if (item.status === 'escalated') admin(user);
    if (item.category === 'legal_notice') admin(user);
    if (item.category !== 'general' && !verification(item, user)) {
      fail(403, 'support_verification_required', 'Verify synthetic identity and authority before using private interaction controls.');
    }
    if (action === 'start' && user.role !== 'admin' && item.assigned_to !== user.id) {
      fail(403, 'support_assignment_required', 'Assign this phone interaction to yourself before starting its practice call.');
    }
    const at = now();
    withTransaction(db, () => {
      const current = db.prepare(`SELECT * FROM support_calls
        WHERE interaction_id = ? ORDER BY started_at DESC LIMIT 1`).get(id);
      if (action === 'start') {
        if (current && current.state !== 'practice_ended') {
          fail(409, 'support_call_already_active', 'End the current practice call before starting another.');
        }
        const callId = randomUUID();
        db.prepare(`INSERT INTO support_calls
          (id, interaction_id, state, assigned_to, started_at, updated_at, ended_at)
          VALUES (?, ?, 'practice_connected', ?, ?, ?, NULL)`)
          .run(callId, id, item.assigned_to ?? user.id, at, at);
      } else {
        if (!current || current.state === 'practice_ended') {
          fail(409, 'support_call_not_active', 'Start a practice call before using call controls.');
        }
        if (user.role !== 'admin' && current.assigned_to !== user.id) {
          fail(403, 'support_assignment_required', 'Only the assigned worker or an administrator may control this practice call.');
        }
        if (action === 'hold') {
          if (current.state !== 'practice_connected') fail(409, 'support_call_not_connected', 'Only an active practice call can be put on hold.');
          db.prepare(`UPDATE support_calls SET state = 'practice_held', updated_at = ? WHERE id = ?`).run(at, current.id);
        } else if (action === 'resume') {
          if (current.state !== 'practice_held') fail(409, 'support_call_not_held', 'Only a held practice call can be resumed.');
          db.prepare(`UPDATE support_calls SET state = 'practice_connected', updated_at = ? WHERE id = ?`).run(at, current.id);
        } else if (action === 'warm_transfer') {
          if (current.state !== 'practice_connected') fail(409, 'support_call_not_connected', 'Resume the practice call before transferring it.');
          const targetId = input.assignedTo;
          if (!Number.isSafeInteger(targetId) || targetId === user.id
            || !db.prepare('SELECT 1 FROM staff_users WHERE id = ? AND disabled_at IS NULL').get(targetId)) {
            fail(400, 'support_invalid_assignee', 'Choose another active staff member in this agency.');
          }
          if (user.role !== 'admin' && current.assigned_to !== user.id) {
            fail(403, 'support_assignment_required', 'Only the assigned worker or an administrator may transfer this practice call.');
          }
          db.prepare('UPDATE support_interactions SET assigned_to = ?, status = ?, queue = ? WHERE id = ?')
            .run(targetId, 'awaiting_human', item.queue, id);
          db.prepare('UPDATE support_calls SET assigned_to = ?, updated_at = ? WHERE id = ?')
            .run(targetId, at, current.id);
          db.prepare('DELETE FROM support_verifications WHERE interaction_id = ?').run(id);
        } else if (action === 'end') {
          db.prepare(`UPDATE support_calls SET state = 'practice_ended', updated_at = ?, ended_at = ? WHERE id = ?`)
            .run(at, at, current.id);
        }
      }
      event(item, user, `call_${action}`, null, 'practice_only');
    });
    return detail(id, user);
  }
  function appointmentControl(id, input, user) {
    permitted(user);
    expire();
    const action = choice(input?.action, ['schedule', 'cancel']);
    fields(input, action === 'schedule' ? ['action', 'scheduledAt'] : ['action']);
    const item = row(id);
    if (item.channel !== 'phone') fail(400, 'support_phone_required', 'Callback reminders are only available for phone interactions.');
    if (item.status === 'resolved') fail(409, 'support_resolved', 'Reopen this interaction first.');
    if (item.status === 'escalated' || item.category === 'legal_notice') admin(user);
    if (item.category !== 'general' && !verification(item, user)) {
      fail(403, 'support_verification_required', 'Verify synthetic identity and authority before scheduling a private callback.');
    }
    if (user.role !== 'admin' && item.assigned_to !== user.id) {
      fail(403, 'support_assignment_required', 'Assign this phone interaction to yourself before managing its callback reminder.');
    }
    const activeCall = db.prepare(`SELECT 1 FROM support_calls
      WHERE interaction_id = ? AND state IN ('practice_connected', 'practice_held')`).get(id);
    if (activeCall) fail(409, 'support_call_active', 'End the practice call before changing its callback reminder.');

    const at = now();
    withTransaction(db, () => {
      const current = db.prepare(`SELECT * FROM support_callback_appointments
        WHERE interaction_id = ? AND status = 'scheduled'`).get(id);
      if (action === 'schedule') {
        const scheduledAt = input.scheduledAt;
        if (typeof scheduledAt !== 'string'
          || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(scheduledAt)) {
          fail(400, 'invalid_callback_time', 'Choose a valid callback date and time.');
        }
        const target = new Date(scheduledAt);
        const delay = target.getTime() - clock().getTime();
        if (!Number.isFinite(target.getTime()) || target.toISOString() !== scheduledAt
          || delay <= 0 || delay > 6 * 86400000) {
          fail(400, 'invalid_callback_time', 'Choose a callback time within the next 6 days.');
        }
        if (current) fail(409, 'callback_already_scheduled', 'Cancel the existing callback reminder before scheduling another.');
        const callbackAssignee = item.assigned_to ?? user.id;
        if (!db.prepare('SELECT 1 FROM staff_users WHERE id = ? AND disabled_at IS NULL').get(callbackAssignee)) {
          fail(400, 'support_invalid_assignee', 'Assign the callback to active staff in this agency.');
        }
        db.prepare(`INSERT INTO support_callback_appointments
          (id, interaction_id, scheduled_at, status, assigned_to, created_by, created_at, updated_at)
          VALUES (?, ?, ?, 'scheduled', ?, ?, ?, ?)`)
          .run(randomUUID(), id, scheduledAt, callbackAssignee, user.id, at, at);
      } else {
        if (!current) fail(409, 'callback_not_scheduled', 'There is no scheduled callback reminder to cancel.');
        if (user.role !== 'admin' && current.assigned_to !== user.id) {
          fail(403, 'support_assignment_required', 'Only the assigned staff member or an administrator may cancel this callback reminder.');
        }
        db.prepare(`UPDATE support_callback_appointments SET status = 'cancelled', updated_at = ? WHERE id = ?`)
          .run(at, current.id);
      }
      event(item, user, action === 'schedule' ? 'callback_scheduled' : 'callback_cancelled', null, 'practice_only');
    });
    return detail(id, user);
  }
  function updatePolicy(input, user) {
    permitted(user);
    admin(user);
    fields(input, Object.keys(DEFAULT_POLICY));
    const guidanceReviewIntervalDays = input.guidanceReviewIntervalDays
      ?? policy().guidanceReviewIntervalDays;
    let validZone = false;
    if (typeof input.timeZone === 'string' && input.timeZone.length <= 80) {
      try { new Intl.DateTimeFormat('en', { timeZone: input.timeZone }); validZone = true; } catch { /* Reject invalid zones. */ }
    }
    const time = /^(?:[01][0-9]|2[0-3]):[0-5][0-9]$/;
    if (!validZone || !time.test(input.opens) || !time.test(input.closes) || input.opens >= input.closes
      || !Array.isArray(input.days) || !input.days.length || input.days.length > 7
      || new Set(input.days).size !== input.days.length || input.days.some((day) => !Number.isInteger(day) || day < 0 || day > 6)
      || !Array.isArray(input.allowedRoles) || !input.allowedRoles.includes('admin')
      || input.allowedRoles.length > 2 || new Set(input.allowedRoles).size !== input.allowedRoles.length
      || input.allowedRoles.some((role) => !['admin', 'caseworker'].includes(role))
      || !Number.isInteger(guidanceReviewIntervalDays) || guidanceReviewIntervalDays < 1 || guidanceReviewIntervalDays > 3650) {
      fail(400, 'invalid_support_policy', 'Use valid response hours, timezone, days, roles, and a guidance review interval from 1 to 3650 days. Administrator access must remain enabled.');
    }
    withTransaction(db, () => {
      db.prepare('UPDATE support_policy SET policy_json = ? WHERE id = 1')
        .run(JSON.stringify({ ...input, guidanceReviewIntervalDays }));
      db.prepare('DELETE FROM support_verifications').run();
      appendAudit(db, { actor: `staff:${user.id}`, event: 'support.policy_updated', at: now(), details: { agencyId, mode: 'synthetic' } });
    });
    return overview(user);
  }
  function updateLiveContactApproval(input, user) {
    permitted(user);
    admin(user);
    fields(input, ['channel', 'purpose', 'gate', 'status', 'policyVersion', 'evidenceReference']);
    const channel = LIVE_APPROVAL_CHANNELS.find((item) => item.id === input.channel);
    const purpose = LIVE_APPROVAL_PURPOSES.find((item) => item.id === input.purpose);
    const gate = choice(input.gate, LIVE_APPROVAL_GATES);
    const status = choice(input.status, ['disabled', 'approved']);
    if (!channel || !purpose) fail(400, 'invalid_live_contact_approval', 'Choose a supported channel and contact purpose.');
    const policyVersion = input.policyVersion;
    const evidenceReference = input.evidenceReference;
    const referencePattern = /^[A-Za-z][A-Za-z0-9._:/-]{0,119}$/;
    if (status === 'approved') {
      if (typeof policyVersion !== 'string' || !referencePattern.test(policyVersion.trim())
        || typeof evidenceReference !== 'string' || !referencePattern.test(evidenceReference.trim())
        || /(?:^|[._:/-])(?:case|applicant|client|ssn|dob|phone|email)(?:[._:/-]|$)/i.test(evidenceReference)) {
        fail(400, 'invalid_live_contact_approval', 'Approved gates need an opaque policy version and agency evidence reference, not personal data.');
      }
    } else if ((policyVersion != null && (typeof policyVersion !== 'string' || policyVersion.length > 120))
      || (evidenceReference != null && (typeof evidenceReference !== 'string' || evidenceReference.length > 120))) {
      fail(400, 'invalid_live_contact_approval', 'Use a valid policy version and evidence reference.');
    }
    const at = now();
    const savedVersion = status === 'approved' ? policyVersion.trim() : null;
    const savedEvidence = status === 'approved' ? evidenceReference.trim() : null;
    withTransaction(db, () => {
      db.prepare(`INSERT INTO support_live_contact_approvals
        (channel, purpose, approval_gate, status, policy_version, evidence_reference, updated_by, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(channel, purpose, approval_gate) DO UPDATE SET
          status=excluded.status, policy_version=excluded.policy_version,
          evidence_reference=excluded.evidence_reference, updated_by=excluded.updated_by,
          updated_at=excluded.updated_at`)
        .run(channel.id, purpose.id, gate, status, savedVersion, savedEvidence, user.id, at);
      appendAudit(db, {
        actor: `staff:${user.id}`,
        event: status === 'approved' ? 'support.live_contact_gate_approved' : 'support.live_contact_gate_disabled',
        at,
        details: {
          agencyId, channel: channel.id, purpose: purpose.id, gate, status,
          policyVersion: savedVersion, evidenceReference: savedEvidence,
        },
      });
    });
    return overview(user);
  }
  function proposeReplyContentPolicy(input, user) {
    permitted(user);
    admin(user);
    if (!encryptionKey) {
      fail(503, 'support_reply_encryption_unavailable', 'Inbound reply retention requires a configured encryption key.');
    }
    fields(input, ['purpose', 'accessRoles', 'retentionDays']);
    const purpose = input.purpose;
    const accessRoles = input.accessRoles;
    const retentionDays = input.retentionDays;
    if (typeof purpose !== 'string' || purpose.trim().length < 3 || purpose.trim().length > 500
      || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(purpose)
      || !Array.isArray(accessRoles) || accessRoles.length < 1 || accessRoles.length > 2
      || new Set(accessRoles).size !== accessRoles.length
      || accessRoles.some((role) => !['admin', 'caseworker'].includes(role))
      || !Number.isSafeInteger(retentionDays) || retentionDays < 1 || retentionDays > 3650) {
      fail(400, 'invalid_support_reply_policy', 'Provide a purpose, one or more authorized staff roles, and a retention schedule from 1 to 3650 days.');
    }
    if (db.prepare("SELECT 1 FROM support_reply_content_policies WHERE status = 'pending_review'").get()) {
      fail(409, 'support_reply_policy_review_pending', 'A pending inbound-reply policy must be reviewed before another can be submitted.');
    }
    const id = randomUUID();
    const at = now();
    withTransaction(db, () => {
      db.prepare(`INSERT INTO support_reply_content_policies
        (id, purpose, access_roles_json, retention_days, status, submitted_by, submitted_at, reviewed_by, reviewed_at)
        VALUES (?, ?, ?, ?, 'pending_review', ?, ?, NULL, NULL)`)
        .run(id, purpose.trim(), JSON.stringify(accessRoles), retentionDays, user.id, at);
      appendAudit(db, {
        actor: `staff:${user.id}`,
        event: 'support.provider_reply_policy_submitted',
        at,
        details: { agencyId, policyId: id, accessRoles, retentionDays },
      });
    });
    return overview(user);
  }
  function reviewReplyContentPolicy(id, input, user) {
    permitted(user);
    admin(user);
    fields(input, ['decision']);
    const decision = choice(input.decision, ['approve', 'reject']);
    const draft = db.prepare(`SELECT * FROM support_reply_content_policies
      WHERE id = ? AND status = 'pending_review'`).get(id);
    if (!draft) fail(404, 'support_reply_policy_not_found', 'This pending inbound-reply policy is not available in this agency.');
    if (draft.submitted_by === user.id) {
      fail(403, 'support_reply_policy_independent_review_required', 'A different active agency administrator must review this policy.');
    }
    const at = now();
    withTransaction(db, () => {
      if (decision === 'approve') {
        const previous = activeReplyPolicy();
        if (previous) {
          db.prepare(`UPDATE support_reply_content_policies SET status = 'superseded'
            WHERE id = ? AND status = 'approved'`).run(previous.id);
          deleteRetainedReplies('purged', `staff:${user.id}`, previous.id);
        }
      }
      const status = decision === 'approve' ? 'approved' : 'rejected';
      db.prepare(`UPDATE support_reply_content_policies
        SET status = ?, reviewed_by = ?, reviewed_at = ? WHERE id = ? AND status = 'pending_review'`)
        .run(status, user.id, at, id);
      appendAudit(db, {
        actor: `staff:${user.id}`,
        event: `support.provider_reply_policy_${status}`,
        at,
        details: { agencyId, policyId: id },
      });
    });
    return overview(user);
  }
  function disableReplyContentPolicy(user) {
    permitted(user);
    admin(user);
    const at = now();
    let deleted = 0;
    withTransaction(db, () => {
      deleted = deleteRetainedReplies('purged', `staff:${user.id}`);
      db.prepare(`UPDATE support_reply_content_policies SET status = 'disabled', reviewed_by = ?, reviewed_at = ?
        WHERE status IN ('approved', 'pending_review')`).run(user.id, at);
      appendAudit(db, {
        actor: `staff:${user.id}`,
        event: 'support.provider_reply_policy_disabled',
        at,
        details: { agencyId, deletedReplyCount: deleted },
      });
    });
    return overview(user);
  }
  function liveContactApprovalHistory(user) {
    permitted(user);
    admin(user);
    const channels = new Map(LIVE_APPROVAL_CHANNELS.map((item) => [item.id, item.label]));
    const purposes = new Map(LIVE_APPROVAL_PURPOSES.map((item) => [item.id, item.label]));
    const gates = new Map(LIVE_APPROVAL_GATES.map((item) => [item, item === 'identity' ? 'Sender/caller identity' : item[0].toUpperCase() + item.slice(1)]));
    const entries = db.prepare(`SELECT at, actor, event, details_json
      FROM audit_log
      WHERE event IN ('support.live_contact_gate_approved', 'support.live_contact_gate_disabled')
      ORDER BY seq`).all();
    return entries.flatMap((entry) => {
      let details;
      try {
        details = JSON.parse(entry.details_json);
      } catch {
        return [];
      }
      if (details.agencyId !== agencyId
        || !channels.has(details.channel)
        || !purposes.has(details.purpose)
        || !gates.has(details.gate)) return [];
      const status = entry.event === 'support.live_contact_gate_approved' ? 'approved' : 'disabled';
      const actorId = /^staff:([1-9]\d*)$/.exec(entry.actor)?.[1];
      const actorName = actorId
        ? db.prepare('SELECT display_name FROM staff_users WHERE id = ?').get(Number(actorId))?.display_name
        : null;
      return [{
        at: entry.at,
        actor: actorName || 'Legacy operator (account unavailable)',
        channel: details.channel,
        channelLabel: channels.get(details.channel),
        purpose: details.purpose,
        purposeLabel: purposes.get(details.purpose),
        gate: details.gate,
        gateLabel: gates.get(details.gate),
        status,
        policyVersion: status === 'approved' && typeof details.policyVersion === 'string' ? details.policyVersion : null,
        evidenceReference: status === 'approved' && typeof details.evidenceReference === 'string'
          ? details.evidenceReference : null,
      }];
    });
  }
  return {
    overview, create, detail, receiveTelnyxInbound, verify, message, update, callControl, appointmentControl, updatePolicy,
    expire, updateLiveContactApproval, liveContactApprovalHistory,
    proposeReplyContentPolicy, reviewReplyContentPolicy, disableReplyContentPolicy, reviewInboundReply,
    listGuidance, createGuidance, reviseGuidance, reviewGuidance, withdrawGuidance,
  };
}
