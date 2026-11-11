import { randomUUID } from 'node:crypto';
import { AppError } from '../errors.js';
import { appendAudit } from '../audit/auditLog.js';
import { withTransaction } from '../database/openDatabase.js';

export const SUPPORT_SCHEMA = `
CREATE TABLE IF NOT EXISTS support_policy (
  id INTEGER PRIMARY KEY CHECK(id = 1), policy_json TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS support_interactions (
  id TEXT PRIMARY KEY, channel TEXT NOT NULL, category TEXT NOT NULL,
  queue TEXT NOT NULL, status TEXT NOT NULL, assigned_to INTEGER REFERENCES staff_users(id),
  language TEXT NOT NULL, accessibility TEXT NOT NULL, contact_fixture TEXT NOT NULL,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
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
);`;

const CHANNELS = ['email', 'sms', 'chat', 'phone', 'mail'];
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
const DEFAULT_POLICY = { timeZone: 'UTC', days: [1, 2, 3, 4, 5], opens: '09:00', closes: '17:00', allowedRoles: ['admin', 'caseworker'] };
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

export function createSupportWorkspace({ db, agencyId, agencyName, clock = () => new Date() }) {
  db.prepare('INSERT OR IGNORE INTO support_policy VALUES (1, ?)').run(JSON.stringify(DEFAULT_POLICY));
  const now = () => clock().toISOString();
  const policy = () => JSON.parse(db.prepare('SELECT policy_json FROM support_policy WHERE id = 1').get().policy_json);
  function permitted(user) {
    const active = user && db.prepare('SELECT id, role FROM staff_users WHERE id = ? AND disabled_at IS NULL').get(user.id);
    if (!active || active.role !== user.role || !policy().allowedRoles.includes(active.role)) {
      fail(403, 'support_not_authorized', 'Your agency role cannot use this support workspace.');
    }
  }
  function admin(user) {
    if (user.role !== 'admin') fail(403, 'support_admin_required', 'An agency administrator must perform this action.');
  }
  function expire() {
    // Development-only fixed lifetime; live retention needs separate agency approval.
    const cutoff = new Date(clock().getTime() - 7 * 86400000).toISOString();
    db.prepare('DELETE FROM support_interactions WHERE updated_at <= ?').run(cutoff);
    db.prepare('DELETE FROM support_verifications WHERE expires_at <= ?').run(now());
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
    return {
      id: item.id, channel: item.channel, category: item.category, queue: item.queue,
      status: item.status, assignedTo: item.assigned_to, language: item.language,
      accessibility: item.accessibility, createdAt: item.created_at, updatedAt: item.updated_at,
      contactLabel: FIXTURES[item.contact_fixture], verified: Boolean(expires),
    };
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
    return { ...summary(item, user), verificationExpiresAt: expires, contentLocked: locked, history };
  }
  function overview(user) {
    permitted(user);
    expire();
    return {
      agencyName, mode: 'synthetic', liveEnabled: false, recordingEnabled: false,
      policy: policy(), canConfigure: user.role === 'admin', channels: CHANNELS, templates: TEMPLATES,
      staff: db.prepare('SELECT id, display_name AS displayName, role FROM staff_users WHERE disabled_at IS NULL AND platform_owner_id IS NULL ORDER BY display_name').all(),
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
      db.prepare('INSERT INTO support_interactions VALUES (?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?)')
        .run(id, channel, category, { general: 'general', private_case: 'casework', legal_notice: 'notices' }[category],
          'open', language, accessibility, fixture, now(), now());
      event(row(id), user, 'created');
    });
    return detail(id, user);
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
  function updatePolicy(input, user) {
    permitted(user);
    admin(user);
    fields(input, Object.keys(DEFAULT_POLICY));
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
      || input.allowedRoles.some((role) => !['admin', 'caseworker'].includes(role))) {
      fail(400, 'invalid_support_policy', 'Use valid response hours, timezone, days, and roles. Administrator access must remain enabled.');
    }
    withTransaction(db, () => {
      db.prepare('UPDATE support_policy SET policy_json = ? WHERE id = 1').run(JSON.stringify(input));
      db.prepare('DELETE FROM support_verifications').run();
      appendAudit(db, { actor: `staff:${user.id}`, event: 'support.policy_updated', at: now(), details: { agencyId, mode: 'synthetic' } });
    });
    return overview(user);
  }
  return { overview, create, detail, verify, message, update, updatePolicy };
}
