import { createHash, randomUUID } from 'node:crypto';
import { AppError } from '../errors.js';
import { appendAudit } from '../audit/auditLog.js';
import { withTransaction } from '../database/openDatabase.js';
import { createSyntheticProvider } from './syntheticProvider.js';

const WINDOW_MS = 15 * 60_000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const hash = (value) => createHash('sha256').update(value).digest('hex');
const fail = (status, code, message) => { throw new AppError(status, code, message); };
const DEFAULT_POLICY = {
  enabled: true,
  revision: 1,
  senderLabel: 'Synthetic agency',
  channels: ['email', 'sms'],
  allowedRoles: ['caseworker', 'admin'],
  cooldownSeconds: 60,
  caseLimit: 3,
  staffLimit: 20,
  agencyLimit: 100,
  retentionDays: 7,
  codeLifetimeMinutes: 10,
  consentVersion: 'synthetic-v1',
};
const POLICY_BOUNDS = {
  cooldownSeconds: [1, 3600], caseLimit: [1, 10], staffLimit: [1, 100],
  agencyLimit: [1, 500], retentionDays: [1, 30], codeLifetimeMinutes: [1, 10],
};

function exactFields(value, fields) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).some((key) => !fields.includes(key))) {
    fail(400, 'invalid_delivery_input', 'Use only the supported delivery fields.');
  }
}

function safeDestination(channel, value) {
  if (typeof value !== 'string') fail(400, 'synthetic_destination_required', 'Use a supported synthetic destination.');
  const destination = value.trim().toLowerCase();
  if (channel === 'email' && /^synthetic-[a-z0-9-]{1,32}@example\.invalid$/.test(destination)) return destination;
  // Twilio's documented magic test-number range. Never dispatched to a network here.
  if (channel === 'sms' && /^\+1500555000[1-9]$/.test(destination)) return destination;
  fail(400, 'synthetic_destination_required', 'Use synthetic-[letters, digits or dashes]@example.invalid or +15005550001 through +15005550009. Real contacts are not accepted.');
}

const mask = (row) => !row.destination ? 'Expired synthetic destination'
  : row.channel === 'email' ? `s•••@example.invalid · ${row.id.slice(0, 8)}` : `+1 ••• ••• ${row.destination.slice(-4)}`;

export function createCodeDelivery({ db, applicantAuth, agencyId, displayName, clock = () => new Date(), provider = createSyntheticProvider() }) {
  // Providers supplied by application construction must be simulators. This module never enables live delivery.
  const initial = { ...DEFAULT_POLICY, senderLabel: (displayName || DEFAULT_POLICY.senderLabel).replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 80) || DEFAULT_POLICY.senderLabel };
  db.prepare('INSERT OR IGNORE INTO code_delivery_policy (id, policy_json) VALUES (1, ?)').run(JSON.stringify(initial));
  const now = () => clock().toISOString();
  const policy = () => JSON.parse(db.prepare('SELECT policy_json FROM code_delivery_policy WHERE id = 1').get().policy_json);
  const actor = (user) => `staff:${user.id}`;
  const audit = (event, user, caseId, details = {}) => appendAudit(db, {
    actor: actor(user), event: `delivery.${event}`, caseId, details: { agencyId, mode: 'synthetic', ...details }, at: now(),
  });

  function caseExists(caseId) {
    if (!Number.isSafeInteger(caseId) || caseId < 1) fail(400, 'invalid_case', 'Choose a valid case.');
    if (!db.prepare('SELECT 1 FROM cases WHERE id = ?').get(caseId)) fail(404, 'case_not_found', 'That case does not exist.');
  }

  function permitted(user, settings = policy()) {
    if (!settings.enabled) fail(403, 'delivery_disabled', 'Synthetic code delivery is disabled for this agency.');
    if (!user || !settings.allowedRoles.includes(user.role)) fail(403, 'delivery_not_authorized', 'Your role cannot manage code delivery for this agency.');
  }

  function expireContacts() {
    const cutoff = new Date(clock().getTime() - policy().retentionDays * 86_400_000).toISOString();
    // Synthetic contacts have a short, configurable lifetime. Audit records contain no contact value.
    db.prepare("UPDATE code_delivery_destinations SET destination = NULL, status = 'expired' WHERE destination IS NOT NULL AND created_at <= ?").run(cutoff);
    db.prepare(`UPDATE code_deliveries SET status = 'cancelled', reason = 'destination_expired'
      WHERE status = 'pending' AND destination_id IN (SELECT id FROM code_delivery_destinations WHERE status = 'expired')`).run();
    // Revoke credentials for expired destinations, without resetting authentication-failure counters.
    db.prepare(`UPDATE applicant_codes SET used_at = ?, revoked_at = ? WHERE used_at IS NULL AND id IN (
      SELECT d.credential_id FROM code_deliveries d JOIN code_delivery_destinations c ON c.id = d.destination_id WHERE c.status = 'expired'
    )`).run(now(), now());
  }

  function destination(caseId, id) {
    if (typeof id !== 'string' || !UUID.test(id)) fail(400, 'invalid_destination', 'Choose a valid destination.');
    const row = db.prepare('SELECT * FROM code_delivery_destinations WHERE id = ? AND case_id = ?').get(id, caseId);
    if (!row) fail(404, 'destination_not_found', 'That destination is not available for this case.');
    return row;
  }

  function publicContact(row) {
    return { id: row.id, channel: row.channel, maskedDestination: mask(row), status: row.status, verifiedAt: row.verified_at, consentAt: row.consent_at };
  }

  function publicDelivery(row) {
    const contact = destination(row.case_id, row.destination_id);
    const code = db.prepare('SELECT used_at, revoked_at, expires_at FROM applicant_codes WHERE id = ?').get(row.credential_id);
    const credentialStatus = !code || code.revoked_at ? 'revoked' : code.used_at ? 'used' : code.expires_at <= now() ? 'expired' : 'active';
    return {
      id: row.id, destinationId: row.destination_id, maskedDestination: mask(contact), channel: contact.channel,
      status: row.status, credentialStatus, createdAt: row.created_at, expiresAt: row.expires_at,
      reason: row.reason, policyRevision: row.policy_revision,
    };
  }

  function view(caseId, user) {
    caseExists(caseId);
    expireContacts();
    const settings = policy();
    return {
      mode: 'synthetic', liveEnabled: false, policy: settings,
      canConfigure: user.role === 'admin', canSend: settings.enabled && settings.allowedRoles.includes(user.role),
      destinations: db.prepare('SELECT * FROM code_delivery_destinations WHERE case_id = ? ORDER BY created_at DESC').all(caseId).map(publicContact),
      deliveries: db.prepare('SELECT * FROM code_deliveries WHERE case_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 50').all(caseId).map(publicDelivery),
    };
  }

  function updatePolicy(input, user) {
    if (user.role !== 'admin') fail(403, 'admin_required', 'Only an agency administrator may change delivery settings.');
    exactFields(input, ['enabled', 'senderLabel', 'channels', 'allowedRoles', ...Object.keys(POLICY_BOUNDS)]);
    const settings = { ...policy(), ...input, revision: policy().revision + 1 };
    if (typeof settings.enabled !== 'boolean') fail(400, 'invalid_policy', 'Choose whether synthetic delivery is enabled.');
    if (typeof settings.senderLabel !== 'string' || !/^[^\u0000-\u001f\u007f]{1,80}$/u.test(settings.senderLabel) || !settings.senderLabel.trim()) {
      fail(400, 'invalid_policy', 'Use a sender label of 1 to 80 characters without control characters.');
    }
    for (const [key, allowed] of [['channels', ['email', 'sms']], ['allowedRoles', ['caseworker', 'admin']]]) {
      if (!Array.isArray(settings[key]) || settings[key].length < 1 || settings[key].length > allowed.length
        || new Set(settings[key]).size !== settings[key].length || settings[key].some((value) => !allowed.includes(value))) {
        fail(400, 'invalid_policy', 'Choose supported channels and staff roles.');
      }
    }
    for (const [key, [min, max]] of Object.entries(POLICY_BOUNDS)) {
      if (!Number.isSafeInteger(settings[key]) || settings[key] < min || settings[key] > max) fail(400, 'invalid_policy', `Choose ${key} between ${min} and ${max}.`);
    }
    withTransaction(db, () => {
      db.prepare('UPDATE code_delivery_policy SET policy_json = ? WHERE id = 1').run(JSON.stringify(settings));
      audit('policy_changed', user, undefined, { revision: settings.revision, changedFields: Object.keys(input) });
    });
    expireContacts();
    return settings;
  }

  function addDestination(caseId, input, user) {
    caseExists(caseId);
    permitted(user);
    exactFields(input, ['channel', 'destination', 'syntheticConfirmed']);
    if (input.syntheticConfirmed !== true) fail(400, 'synthetic_confirmation_required', 'Confirm that this destination is fictional.');
    const value = safeDestination(input.channel, input.destination);
    if (!policy().channels.includes(input.channel)) fail(403, 'channel_disabled', 'That channel is disabled for this agency.');
    expireContacts();
    if (db.prepare("SELECT COUNT(*) AS n FROM code_delivery_destinations WHERE case_id = ? AND status IN ('pending','verified')").get(caseId).n >= 10) {
      fail(429, 'destination_limit', 'Withdraw an existing destination before adding another.');
    }
    if (db.prepare("SELECT 1 FROM code_delivery_destinations WHERE case_id = ? AND destination = ? AND status IN ('pending','verified')").get(caseId, value)) {
      fail(409, 'destination_exists', 'That synthetic destination already exists for this case.');
    }
    const id = randomUUID();
    withTransaction(db, () => {
      db.prepare(`INSERT INTO code_delivery_destinations (id, case_id, channel, destination, status, created_at)
        VALUES (?, ?, ?, ?, 'pending', ?)`).run(id, caseId, input.channel, value, now());
      audit('destination_added', user, caseId, { destinationId: id, channel: input.channel });
    });
    return publicContact(destination(caseId, id));
  }

  function verifyDestination(caseId, id, input, user) {
    caseExists(caseId);
    permitted(user);
    exactFields(input, ['identityVerified', 'destinationVerified', 'consentGranted', 'consentVersion']);
    if (input.identityVerified !== true || input.destinationVerified !== true || input.consentGranted !== true || input.consentVersion !== policy().consentVersion) {
      fail(400, 'verification_required', 'Confirm synthetic identity, destination verification, and the current consent wording.');
    }
    expireContacts();
    const contact = destination(caseId, id);
    if (contact.status !== 'pending') fail(409, 'destination_not_pending', 'Add a new destination rather than changing an existing verification.');
    withTransaction(db, () => {
      db.prepare(`UPDATE code_delivery_destinations SET status = 'verified', verified_at = ?, verified_by = ?, consent_at = ?, consent_version = ? WHERE id = ?`)
        .run(now(), user.id, now(), input.consentVersion, id);
      audit('destination_verified', user, caseId, { destinationId: id, method: 'synthetic-staff-check', consentVersion: input.consentVersion, policyRevision: policy().revision });
    });
    return publicContact(destination(caseId, id));
  }

  function withdrawDestination(caseId, id, input, user) {
    caseExists(caseId);
    // Withdrawal is a safety action: allowed to staff even when sending is disabled or roles change.
    exactFields(input, []);
    destination(caseId, id);
    applicantAuth.revoke(caseId, actor(user));
    withTransaction(db, () => {
      db.prepare("UPDATE code_delivery_destinations SET status = 'withdrawn', destination = NULL WHERE id = ?").run(id);
      audit('consent_withdrawn', user, caseId, { destinationId: id });
    });
    return publicContact(destination(caseId, id));
  }

  function checkLimits(caseId, contact, user, settings) {
    const since = new Date(clock().getTime() - WINDOW_MS).toISOString();
    const cooldown = new Date(clock().getTime() - settings.cooldownSeconds * 1000).toISOString();
    const destinationHash = hash(`${agencyId}:${contact.destination}`);
    const recent = db.prepare('SELECT * FROM code_deliveries WHERE created_at > ?').all(since);
    if (db.prepare('SELECT 1 FROM code_deliveries WHERE case_id = ? AND created_at > ?').get(caseId, cooldown)
      || recent.filter((r) => r.case_id === caseId || r.destination_hash === destinationHash).length >= settings.caseLimit
      || recent.filter((r) => r.actor_id === user.id).length >= settings.staffLimit || recent.length >= settings.agencyLimit) {
      fail(429, 'delivery_rate_limited', 'The synthetic delivery limit was reached. Wait before issuing another code.');
    }
    return destinationHash;
  }

  async function send(caseId, input, user) {
    caseExists(caseId);
    exactFields(input, ['destinationId', 'idempotencyKey', 'confirmed', 'scenario', 'policyRevision']);
    if (typeof input.idempotencyKey !== 'string' || !UUID.test(input.idempotencyKey)) fail(400, 'invalid_operation_key', 'Use a new delivery operation key.');
    if (input.confirmed !== true || !['delivered', 'failure', 'timeout'].includes(input.scenario) || !Number.isSafeInteger(input.policyRevision)) {
      fail(400, 'delivery_confirmation_required', 'Confirm this synthetic send and choose a supported simulation outcome.');
    }
    const operationKey = hash(`${agencyId}:${input.idempotencyKey}`);
    const requestHash = hash(JSON.stringify([caseId, input.destinationId, input.scenario, input.policyRevision, user.id]));
    expireContacts();
    const existing = db.prepare('SELECT * FROM code_deliveries WHERE operation_key = ?').get(operationKey);
    if (existing) {
      if (existing.request_hash !== requestHash) fail(409, 'delivery_key_conflict', 'That operation key was already used for another request.');
      // Reading an earlier request never dispatches, even if policy/consent/credentials changed.
      return publicDelivery(existing);
    }
    const settings = policy();
    permitted(user, settings);
    if (input.policyRevision !== settings.revision) fail(409, 'delivery_policy_changed', 'Delivery settings changed. Refresh and confirm again.');
    const contact = destination(caseId, input.destinationId);
    if (contact.status !== 'verified' || !contact.verified_at || !contact.consent_at || contact.consent_version !== settings.consentVersion
      || !settings.channels.includes(contact.channel)) fail(403, 'destination_not_verified', 'Choose a verified, consented destination on an enabled channel.');
    safeDestination(contact.channel, contact.destination);
    let credential;
    const operationId = randomUUID();
    // Single synchronous transaction reserves capacity, invalidates old access, and persists the operation
    // before any provider work. A crash leaves pending/unknown work, never an automatic resend.
    try {
      withTransaction(db, () => {
      const destinationHash = checkLimits(caseId, contact, user, settings);
      credential = applicantAuth.issueCodeWithinTransaction(caseId, actor(user), { lifetimeMs: settings.codeLifetimeMinutes * 60_000, preserveFailures: true });
      const codeId = db.prepare('SELECT id FROM applicant_codes WHERE case_id = ? ORDER BY id DESC LIMIT 1').get(caseId).id;
      db.prepare(`INSERT INTO code_deliveries (id, case_id, destination_id, destination_hash, actor_id, credential_id,
        operation_key, request_hash, status, reason, policy_revision, created_at, expires_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', 'dispatch_pending', ?, ?, ?)`)
        .run(operationId, caseId, contact.id, destinationHash, user.id, codeId, operationKey, requestHash, settings.revision, now(), credential.expiresAt);
      audit('requested', user, caseId, { operationId, destinationId: contact.id, channel: contact.channel, policyRevision: settings.revision, consentVersion: settings.consentVersion });
      });
    } catch (error) {
      if (error instanceof AppError && error.code === 'delivery_rate_limited') audit('rate_limited', user, caseId);
      throw error;
    }
    let result;
    try {
      // Minimal content. Never include case/applicant details or persist/log this text.
      result = await provider.send({
        operationId, scenario: input.scenario, channel: contact.channel, destination: contact.destination,
        text: `${settings.senderLabel}: Your access code is ${credential.code}. Expires ${credential.expiresAt}. Do not share this code.`,
      });
    } catch {
      result = { status: 'unknown', reason: 'provider_outcome_unknown' };
    } finally {
      credential = null;
    }
    const row = db.prepare('SELECT * FROM code_deliveries WHERE id = ?').get(operationId);
    expireContacts();
    const currentContact = destination(caseId, contact.id);
    const code = db.prepare('SELECT used_at, expires_at FROM applicant_codes WHERE id = ?').get(row.credential_id);
    const currentPolicy = policy();
    const cancelled = row.status === 'cancelled' || currentContact.status !== 'verified' || code.used_at || code.expires_at <= now()
      || currentPolicy.revision !== settings.revision
      || !currentPolicy.enabled || !currentPolicy.channels.includes(contact.channel) || !currentPolicy.allowedRoles.includes(user.role);
    const statuses = ['simulated_delivered', 'failed', 'unknown'];
    const reasons = ['simulation_complete', 'simulated_rejection', 'simulated_timeout', 'provider_outcome_unknown'];
    const status = cancelled ? 'cancelled' : statuses.includes(result?.status) ? result.status : 'unknown';
    const reason = cancelled ? 'access_or_destination_changed' : reasons.includes(result?.reason) ? result.reason : 'provider_outcome_unknown';
    withTransaction(db, () => {
      db.prepare('UPDATE code_deliveries SET status = ?, reason = ? WHERE id = ?').run(status, reason, operationId);
      if (status === 'failed' || status === 'cancelled') db.prepare('UPDATE applicant_codes SET used_at = ?, revoked_at = ? WHERE id = ? AND used_at IS NULL').run(now(), now(), row.credential_id);
      audit('result', user, caseId, { operationId, status, reason });
    });
    return publicDelivery(db.prepare('SELECT * FROM code_deliveries WHERE id = ?').get(operationId));
  }

  // Pending entries from a previous process are uncertain, never retried using a recovered secret.
  db.prepare("UPDATE code_deliveries SET status = 'unknown', reason = 'provider_outcome_unknown' WHERE status = 'pending'").run();
  expireContacts();
  return { view, updatePolicy, addDestination, verifyDestination, withdrawDestination, send };
}
