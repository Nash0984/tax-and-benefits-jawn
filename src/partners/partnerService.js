import { createPublicKey, randomUUID } from 'node:crypto';
import { appendAudit } from '../audit/auditLog.js';
import { withTransaction } from '../database/openDatabase.js';
import { AppError } from '../errors.js';
import { createRateLimiter } from '../server/rateLimiter.js';
import { abawdRulesForMonth } from './abawdRules.js';
import { canonicalJson } from './canonicalJson.js';
import { keyFingerprint, MAX_ACTIVE_PARTNER_KEYS, verifyPartnerSignature } from './partnerKeys.js';

const ID_PATTERN = /^[A-Za-z0-9-]{3,64}$/; // accepts "food-bank-12", rejects "a b" and "../x"
const MONTH_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/; // accepts 2026-10, rejects 2026-13
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const SCHEMA_VERSION = '1.0';
const ALLOWED_CLOCK_SKEW_MS = 5 * 60 * 1000;
const MAXIMUM_STATUS_MONTHS = 36;
const CONSENT_MAXIMUM_DAYS = 365;
const CONSENT_SOON_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;

const reject = (status, code, message) => new AppError(status, code, message);

function requireId(value, label) {
  if (typeof value !== 'string' || !ID_PATTERN.test(value)) throw reject(400, 'invalid_value', `${label} must be 3 to 64 letters, digits or dashes.`);
  return value;
}

function monthBounds(month) {
  const [year, number] = month.split('-').map(Number);
  const last = new Date(Date.UTC(year, number, 0)).getUTCDate();
  return { first: `${month}-01`, last: `${month}-${String(last).padStart(2, '0')}` };
}

function monthsBetween(from, to) {
  const months = [];
  let [year, month] = from.split('-').map(Number);
  const [endYear, endMonth] = to.split('-').map(Number);
  while (year < endYear || (year === endYear && month <= endMonth)) {
    months.push(`${year}-${String(month).padStart(2, '0')}`);
    month += 1;
    if (month === 13) {
      month = 1;
      year += 1;
    }
    if (months.length > MAXIMUM_STATUS_MONTHS) break;
  }
  return months;
}

function isValidDate(text) {
  if (!DATE_PATTERN.test(text ?? '')) return false;
  const date = new Date(`${text}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === text;
}

export const DEFAULT_PARTNER_LIMITS = { attemptsPerMinute: 600, refusalsLoggedPerMinute: 20 };
export const DEFAULT_MAX_RECORD_AGE_MS = 7 * DAY_MS;

const PROGRAMS = ['snap', 'medicaid'];

// rules: the current rule file; records are checked against it when they arrive. rulePeriods: every dated rule file,
// including the current one; the monthly status judges each month by the file in force on its first day.
// medicaidRules: the Medicaid community engagement rule file, given only when the agency runs Medicaid. Its
// partnerRecords block names what a partner may report. A Medicaid record never changes a SNAP month, and the reverse.
export function createPartnerService({ db, rules, rulePeriods = [rules], clock = () => new Date(), limits = {}, agencyId,
  isProgramCasePerson = () => false, medicaidRules = null }) {
  const now = () => clock().toISOString();
  const cap = { ...DEFAULT_PARTNER_LIMITS, ...limits };
  const maxRecordAgeMs = cap.maxRecordAgeMs ?? DEFAULT_MAX_RECORD_AGE_MS;
  if (!Number.isSafeInteger(maxRecordAgeMs) || maxRecordAgeMs <= 0) {
    throw new TypeError('limits.maxRecordAgeMs must be a positive whole number of milliseconds.');
  }
  // Every attempt counts, accepted or refused, by the partner ID the sender claims. A partner sending a whole sheet stays well under it.
  const attempts = createRateLimiter({ limit: cap.attemptsPerMinute, windowMs: 60 * 1000, clock });
  // A refusal is written to the audit log, so a flood of refusals could fill it. Past this many a minute the log gets one summary line instead.
  const refusalLog = createRateLimiter({ limit: cap.refusalsLoggedPerMinute, windowMs: 60 * 1000, clock });
  const claimedPartner = (record) => (typeof record?.partnerId === 'string' && ID_PATTERN.test(record.partnerId) ? record.partnerId : 'unknown');
  const activityByCode = new Map(rules.hourActivities.map((item) => [item.code, item]));
  const exemptionByCode = new Map(rules.exemptions.map((item) => [item.code, item]));
  const removedByCode = new Map((rules.removedExemptions ?? []).map((item) => [item.code, item]));
  const medicaid = medicaidRules?.partnerRecords ?? null;
  if (medicaidRules && !medicaid) throw new TypeError('The Medicaid rule file has no partnerRecords block.');
  const medicaidActivityByCode = new Map((medicaid?.hourActivities ?? []).map((item) => [item.code, item]));
  const medicaidExemptionByCode = new Map((medicaid?.exemptions ?? []).map((item) => [item.code, item]));
  for (const item of [...medicaidActivityByCode.values(), ...medicaidExemptionByCode.values()]) {
    for (const type of item.partnerTypes) {
      if (!rules.partnerTypes.includes(type)) throw new TypeError(`Medicaid partner record ${item.code} names partner type ${type}, which the partner register does not use.`);
    }
  }
  const lookups = {
    snap: {
      activities: activityByCode,
      activityDescriptions: new Map((rules.activityDescriptions ?? []).map((item) => [item.code, item])),
      exemptions: exemptionByCode,
      maximumHours: rules.maximumHoursInOneRecord,
    },
    medicaid: {
      activities: medicaidActivityByCode,
      activityDescriptions: new Map((medicaid?.activityDescriptions ?? []).map((item) => [item.code, item])),
      exemptions: medicaidExemptionByCode,
      maximumHours: medicaidRules?.maximumHoursInOneMonth,
    },
  };
  const programOf = (record) => record.program ?? 'snap';
  const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  const PHONE_PATTERN = /^[0-9+() .-]{7,32}$/;

  function cleanOptionalText(value, maxLength, label) {
    if (value === undefined || value === null || value === '') return null;
    if (typeof value !== 'string') throw reject(400, 'invalid_value', `${label} must be text.`);
    const trimmed = value.trim();
    if (trimmed === '') return null;
    if (trimmed.length > maxLength) throw reject(400, 'invalid_value', `${label} is 1 to ${maxLength} characters.`);
    return trimmed;
  }

  function cleanPartnerContact({ address, contactName, contactEmail, contactPhone } = {}) {
    const cleanAddress = cleanOptionalText(address, 300, 'Partner address');
    const cleanName = cleanOptionalText(contactName, 120, 'Contact name');
    const cleanEmail = cleanOptionalText(contactEmail, 200, 'Contact email');
    if (cleanEmail !== null && !EMAIL_PATTERN.test(cleanEmail)) {
      throw reject(400, 'invalid_value', 'Contact email must be a valid email address.');
    }
    const cleanPhone = cleanOptionalText(contactPhone, 32, 'Contact phone');
    if (cleanPhone !== null && !PHONE_PATTERN.test(cleanPhone)) {
      throw reject(400, 'invalid_value', 'Contact phone must be 7 to 32 digits or phone punctuation.');
    }
    return { address: cleanAddress, contactName: cleanName, contactEmail: cleanEmail, contactPhone: cleanPhone };
  }

  function pointOfContactFrom(row, prefix = '') {
    const name = prefix === 'partner_' ? row.partner_contact_name ?? null : row.contact_name ?? null;
    const email = prefix === 'partner_' ? row.partner_contact_email ?? null : row.contact_email ?? null;
    const phone = prefix === 'partner_' ? row.partner_contact_phone ?? null : row.contact_phone ?? null;
    if (name === null && email === null && phone === null) return null;
    return { name, email, phone };
  }

  // Reads a public key a partner sent. Only an Ed25519 public key is accepted, and a private key is refused outright.
  function parsePartnerKey(publicKeyPem) {
    if (typeof publicKeyPem !== 'string' || publicKeyPem.length > 10000
      || !publicKeyPem.trim().startsWith('-----BEGIN PUBLIC KEY-----') || publicKeyPem.includes('PRIVATE KEY')) {
      throw reject(400, 'invalid_public_key', 'Provide the organization’s public PEM key only. Never send a private key.');
    }
    let key;
    try {
      key = createPublicKey(publicKeyPem);
    } catch {
      throw reject(400, 'invalid_public_key', 'The public key is not a valid PEM key.');
    }
    if (key.asymmetricKeyType !== 'ed25519') throw reject(400, 'invalid_public_key', 'Partner keys must be Ed25519.');
    return key;
  }

  function registerPartner({ id, name, partnerType, publicKeyPem, address, contactName, contactEmail, contactPhone }, actor) {
    requireId(id, 'Partner ID');
    if (typeof name !== 'string' || name.trim() === '' || name.length > 200) throw reject(400, 'invalid_value', 'Partner name is 1 to 200 characters.');
    if (!rules.partnerTypes.includes(partnerType)) throw reject(400, 'unknown_partner_type', `Partner type must be one of: ${rules.partnerTypes.join(', ')}.`);
    const contact = cleanPartnerContact({ address, contactName, contactEmail, contactPhone });
    const key = parsePartnerKey(publicKeyPem);
    const exists = db.prepare('SELECT 1 FROM partners WHERE id = ?').get(id);
    if (exists) throw reject(409, 'partner_exists', 'A partner with that ID is already registered.');
    return withTransaction(db, () => {
      const at = now();
      const pem = key.export({ type: 'spki', format: 'pem' });
      db.prepare(
        `INSERT INTO partners (id, name, partner_type, public_key_pem, status, address, contact_name, contact_email, contact_phone, registered_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        id,
        name.trim(),
        partnerType,
        pem,
        'approved',
        contact.address,
        contact.contactName,
        contact.contactEmail,
        contact.contactPhone,
        at,
      );
      db.prepare("INSERT INTO partner_keys (partner_id, public_key_pem, fingerprint, status, added_at, added_by) VALUES (?, ?, ?, 'active', ?, ?)")
        .run(id, pem, keyFingerprint(pem), at, actor ?? 'staff');
      appendAudit(db, { actor, event: 'partner.registered', details: { partnerId: id, partnerType }, at });
      const pointOfContact = pointOfContactFrom({
        contact_name: contact.contactName,
        contact_email: contact.contactEmail,
        contact_phone: contact.contactPhone,
      });
      return { id, name: name.trim(), partnerType, status: 'approved', address: contact.address, pointOfContact };
    });
  }

  function updatePartnerContact(id, contactInput = {}, actor) {
    requirePartner(id);
    const contact = cleanPartnerContact(contactInput);
    return withTransaction(db, () => {
      const at = now();
      db.prepare('UPDATE partners SET address = ?, contact_name = ?, contact_email = ?, contact_phone = ? WHERE id = ?')
        .run(contact.address, contact.contactName, contact.contactEmail, contact.contactPhone, id);
      const pointOfContact = pointOfContactFrom({
        contact_name: contact.contactName,
        contact_email: contact.contactEmail,
        contact_phone: contact.contactPhone,
      });
      appendAudit(db, {
        actor,
        event: 'partner.contact_updated',
        details: {
          partnerId: id,
          hasAddress: contact.address !== null,
          hasPointOfContact: pointOfContact !== null,
        },
        at,
      });
      return { id, address: contact.address, pointOfContact };
    });
  }

  function setPartnerStatus(id, status, actor) {
    requireId(id, 'Partner ID');
    if (!['approved', 'suspended'].includes(status)) throw reject(400, 'invalid_value', 'Status must be approved or suspended.');
    const row = db.prepare('SELECT id FROM partners WHERE id = ?').get(id);
    if (!row) throw reject(404, 'partner_not_found', 'That partner is not registered.');
    return withTransaction(db, () => {
      const at = now();
      db.prepare('UPDATE partners SET status = ? WHERE id = ?').run(status, id);
      appendAudit(db, { actor, event: `partner.${status}`, details: { partnerId: id }, at });
      return { id, status };
    });
  }

  function listPartners() {
    const rows = db.prepare(
      `SELECT id, name, partner_type AS partnerType, status, address, contact_name, contact_email, contact_phone, registered_at AS registeredAt
       FROM partners ORDER BY name, id`,
    ).all();
    return {
      partnerTypes: [...rules.partnerTypes],
      partners: rows.map((row) => ({
        id: row.id,
        name: row.name,
        partnerType: row.partnerType,
        status: row.status,
        address: row.address ?? null,
        pointOfContact: pointOfContactFrom(row),
        registeredAt: row.registeredAt,
      })),
    };
  }

  const KEY_COLUMNS = `id, fingerprint, status, added_at AS addedAt, added_by AS addedBy,
    revoked_at AS revokedAt, revoked_by AS revokedBy, revoked_reason AS revokedReason`;

  function requirePartner(partnerId) {
    requireId(partnerId, 'Partner ID');
    if (!db.prepare('SELECT 1 FROM partners WHERE id = ?').get(partnerId)) throw reject(404, 'partner_not_found', 'That partner is not registered.');
  }

  // Lists a partner's keys by fingerprint. The key text itself is not returned.
  function listPartnerKeys(partnerId) {
    requirePartner(partnerId);
    return { partnerId, keys: db.prepare(`SELECT ${KEY_COLUMNS} FROM partner_keys WHERE partner_id = ? ORDER BY id`).all(partnerId) };
  }

  // Adds a second key so a partner can switch signing keys without a gap. The old key stays active until staff revoke it.
  function addPartnerKey(partnerId, { publicKeyPem } = {}, actor) {
    requirePartner(partnerId);
    const pem = parsePartnerKey(publicKeyPem).export({ type: 'spki', format: 'pem' });
    const fingerprint = keyFingerprint(pem);
    return withTransaction(db, () => {
      const existing = db.prepare('SELECT status FROM partner_keys WHERE partner_id = ? AND fingerprint = ?').get(partnerId, fingerprint);
      if (existing?.status === 'revoked') throw reject(409, 'key_revoked', 'That key was revoked and cannot be added again. Make a new key pair.');
      if (existing) throw reject(409, 'key_exists', 'That key is already active for this partner.');
      const active = db.prepare("SELECT COUNT(*) AS n FROM partner_keys WHERE partner_id = ? AND status = 'active'").get(partnerId).n;
      if (active >= MAX_ACTIVE_PARTNER_KEYS) throw reject(409, 'too_many_keys', `A partner can hold ${MAX_ACTIVE_PARTNER_KEYS} active keys. Revoke one first.`);
      const at = now();
      const result = db.prepare("INSERT INTO partner_keys (partner_id, public_key_pem, fingerprint, status, added_at, added_by) VALUES (?, ?, ?, 'active', ?, ?)")
        .run(partnerId, pem, fingerprint, at, actor ?? 'staff');
      const id = Number(result.lastInsertRowid);
      appendAudit(db, { actor, event: 'partner.key_added', details: { partnerId, keyId: id, fingerprint }, at });
      return { id, partnerId, fingerprint, status: 'active', addedAt: at };
    });
  }

  // Revokes one key at once. Records signed with it are refused from this moment, and it can never be added back.
  function revokePartnerKey(partnerId, keyId, { reason } = {}, actor) {
    requirePartner(partnerId);
    if (typeof reason !== 'string' || reason.trim() === '' || reason.length > 200) throw reject(400, 'invalid_value', 'Give a reason of 1 to 200 characters.');
    return withTransaction(db, () => {
      const key = db.prepare('SELECT id, fingerprint, status FROM partner_keys WHERE partner_id = ? AND id = ?').get(partnerId, keyId);
      if (!key) throw reject(404, 'key_not_found', 'That key does not belong to this partner.');
      if (key.status === 'revoked') throw reject(409, 'key_already_revoked', 'That key is already revoked.');
      const at = now();
      db.prepare("UPDATE partner_keys SET status = 'revoked', revoked_at = ?, revoked_by = ?, revoked_reason = ? WHERE id = ?")
        .run(at, actor ?? 'staff', reason.trim(), key.id);
      appendAudit(db, { actor, event: 'partner.key_revoked', details: { partnerId, keyId: key.id, fingerprint: key.fingerprint, reason: reason.trim() }, at });
      const activeKeys = db.prepare("SELECT COUNT(*) AS n FROM partner_keys WHERE partner_id = ? AND status = 'active'").get(partnerId).n;
      return { id: key.id, partnerId, status: 'revoked', activeKeys };
    });
  }

  const endOfDay = (date) => `${date}T23:59:59.999Z`;
  const ACTIVE_CONSENT = 'revoked_at IS NULL AND expires_at > ?';

  // Reads the end date a person chose, or one year from today. Consent lasts through the end of that day, never longer than a year.
  function consentEnd(expiresOn) {
    const latest = new Date(clock().getTime() + CONSENT_MAXIMUM_DAYS * DAY_MS).toISOString().slice(0, 10);
    if (expiresOn === undefined) return endOfDay(latest);
    if (!isValidDate(expiresOn)) throw reject(400, 'invalid_value', 'expiresOn must be a real date, YYYY-MM-DD.');
    if (expiresOn <= now().slice(0, 10)) throw reject(400, 'invalid_value', 'expiresOn must be after today.');
    if (expiresOn > latest) throw reject(400, 'invalid_value', `Consent can last at most ${CONSENT_MAXIMUM_DAYS} days. The latest date is ${latest}.`);
    return endOfDay(expiresOn);
  }

  // A person agrees to share records with one partner until a date no more than a year away. Granting again to change the date
  // updates the active consent. Granting with no date to an active consent changes nothing.
  function grantConsent({ personId, partnerId, expiresOn }, actor, via = 'staff') {
    requireId(personId, 'Person ID');
    requireId(partnerId, 'Partner ID');
    if (!db.prepare('SELECT 1 FROM partners WHERE id = ?').get(partnerId)) throw reject(404, 'partner_not_found', 'That partner is not registered.');
    const end = consentEnd(expiresOn);
    const active = db.prepare(`SELECT id, expires_at, consent_reference FROM partner_consents WHERE person_id = ? AND partner_id = ? AND ${ACTIVE_CONSENT}`).get(personId, partnerId, now());
    if (active && expiresOn === undefined) {
      return { personId, partnerId, active: true, expiresAt: active.expires_at, consentReference: active.consent_reference };
    }
    return withTransaction(db, () => {
      const at = now();
      if (active) {
        db.prepare('UPDATE partner_consents SET expires_at = ? WHERE id = ?').run(end, active.id);
        appendAudit(db, { actor, event: 'consent.expiry_changed', details: { personId, partnerId, expiresAt: end, via }, at });
      } else {
        db.prepare('INSERT INTO partner_consents (person_id, partner_id, consent_reference, granted_at, expires_at) VALUES (?, ?, ?, ?, ?)')
          .run(personId, partnerId, randomUUID(), at, end);
        appendAudit(db, { actor, event: 'consent.granted', details: { personId, partnerId, expiresAt: end, via }, at });
      }
      const current = db.prepare(`SELECT consent_reference FROM partner_consents WHERE person_id = ? AND partner_id = ? AND ${ACTIVE_CONSENT}`)
        .get(personId, partnerId, at);
      return { personId, partnerId, active: true, expiresAt: end, consentReference: current.consent_reference };
    });
  }

  function revokeConsent({ personId, partnerId }, actor, via = 'staff') {
    requireId(personId, 'Person ID');
    requireId(partnerId, 'Partner ID');
    return withTransaction(db, () => {
      const at = now();
      const result = db
        .prepare('UPDATE partner_consents SET revoked_at = ? WHERE person_id = ? AND partner_id = ? AND revoked_at IS NULL')
        .run(at, personId, partnerId);
      if (result.changes > 0) appendAudit(db, { actor, event: 'consent.revoked', details: { personId, partnerId, via }, at });
      return { personId, partnerId, active: false };
    });
  }

  function checkRecordShape(record) {
    if (record === null || typeof record !== 'object' || Array.isArray(record)) throw reject(400, 'invalid_record', 'The record must be a JSON object.');
    if (record.schemaVersion !== SCHEMA_VERSION) throw reject(400, 'unsupported_version', `schemaVersion must be "${SCHEMA_VERSION}".`);
    requireId(record.recordId, 'recordId');
    requireId(record.partnerId, 'partnerId');
    requireId(record.personId, 'personId');
    if (record.replaces !== undefined) requireId(record.replaces, 'replaces');
    if (record.consentReference !== undefined && !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(record.consentReference)) {
      throw reject(400, 'invalid_value', 'consentReference must be a consent reference issued by this agency.');
    }
    const issued = new Date(record.issuedAt ?? '');
    if (Number.isNaN(issued.getTime())) throw reject(400, 'invalid_value', 'issuedAt must be a date and time.');
    if (issued.getTime() > clock().getTime() + ALLOWED_CLOCK_SKEW_MS) throw reject(400, 'issued_in_future', 'issuedAt is in the future.');
    if (clock().getTime() - issued.getTime() > maxRecordAgeMs) {
      throw reject(400, 'issued_too_old', 'issuedAt is too old. Sign and send a fresh record.');
    }
    if (record.program !== undefined && !PROGRAMS.includes(record.program)) throw reject(400, 'invalid_value', 'program must be snap or medicaid.');
    const program = programOf(record);
    if (program === 'medicaid' && !medicaid) throw reject(403, 'program_not_enabled', 'This agency does not take Medicaid records from partners.');
    if (record.recordType === 'hours') return checkHours(record.hours, program);
    if (record.recordType === 'exemption') return checkExemption(record.exemption, program);
    throw reject(400, 'invalid_value', 'recordType must be hours or exemption.');
  }

  function checkHours(hours, program) {
    const { activities, activityDescriptions, maximumHours } = lookups[program];
    if (!hours || !MONTH_PATTERN.test(hours.month ?? '')) throw reject(400, 'invalid_value', 'hours.month must be YYYY-MM.');
    const activity = activities.get(hours.activity);
    if (!activity) throw reject(400, 'unknown_activity', `hours.activity must be one of: ${[...activities.keys()].join(', ')}.`);
    if (hours.activityDescription !== undefined) {
      if (typeof hours.activityDescription !== 'string' || !activityDescriptions.has(hours.activityDescription)) {
        const known = [...activityDescriptions.keys()].join(', ');
        throw reject(400, 'unknown_activity_description', `hours.activityDescription must be one of: ${known}.`);
      }
    }
    if (!Number.isInteger(hours.hours) || hours.hours < 0 || hours.hours > maximumHours) {
      throw reject(400, 'invalid_value', `hours.hours must be a whole number from 0 to ${maximumHours}.`);
    }
    return { allowedTypes: activity.partnerTypes, citation: activity.citation };
  }

  function checkExemption(exemption, program) {
    const { exemptions } = lookups[program];
    if (!exemption) throw reject(400, 'invalid_value', 'exemption is missing.');
    const removed = program === 'snap' ? removedByCode.get(exemption.code) : null;
    if (removed) throw reject(422, 'exemption_removed', `${removed.label} is no longer an exemption (${removed.removedBy}).`);
    const rule = exemptions.get(exemption.code);
    if (!rule) throw reject(400, 'unknown_exemption', `exemption.code must be one of: ${[...exemptions.keys()].join(', ')}.`);
    if (!isValidDate(exemption.startsOn) || !isValidDate(exemption.endsOn)) throw reject(400, 'invalid_value', 'startsOn and endsOn must be real dates, YYYY-MM-DD.');
    if (exemption.endsOn < exemption.startsOn) throw reject(400, 'invalid_value', 'endsOn is before startsOn.');
    return { allowedTypes: rule.partnerTypes, citation: rule.citation };
  }

  function checkSignature(partner, record, signature) {
    if (typeof signature !== 'string' || signature.length === 0 || signature.length > 200) throw reject(401, 'bad_signature', 'The signature is missing.');
    if (!verifyPartnerSignature(db, partner, record, signature)) throw reject(401, 'bad_signature', 'The signature does not match this record and partner key.');
  }

  function rejectAndLog(error, record, actor = null) {
    const partnerId = claimedPartner(record);
    const seen = refusalLog.hit(partnerId);
    if (seen.allowed) {
      appendAudit(db, {
        actor: actor ?? `partner:${partnerId}`,
        event: 'partner.record_rejected',
        details: { reason: error.code, recordId: typeof record?.recordId === 'string' ? record.recordId.slice(0, 64) : null },
        at: now(),
      });
    } else if (seen.count === seen.limit + 1) {
      appendAudit(db, { actor: `partner:${partnerId}`, event: 'partner.rejections_suppressed', details: { loggedPerMinute: seen.limit }, at: now() });
    }
    return error;
  }

  // Accepts one signed record from a partner. Every check runs on the server; nothing the partner says is trusted
  // until the signature, the partner's approval, its type and the person's consent all pass.
  function submitRecord({ record, signature }, actor = null) {
    const claimed = claimedPartner(record);
    if (actor !== null && (typeof actor !== 'string' || !/^partner_member:user_[A-Za-z0-9]{1,100}$/.test(actor))) {
      throw new TypeError('A partner member audit identity must be a verified Clerk user ID.');
    }
    const auditActor = actor ?? `partner:${claimed}`;
    const turn = attempts.hit(claimed);
    if (!turn.allowed) {
      if (turn.count === turn.limit + 1) appendAudit(db, { actor: auditActor, event: 'partner.rate_limited', details: { perMinute: turn.limit }, at: now() });
      throw new AppError(429, 'rate_limited', `Too many records a minute from this partner. Wait ${turn.retryAfterSeconds} seconds, then send again. Records already accepted are not repeated.`, { retryAfterSeconds: turn.retryAfterSeconds });
    }
    let rule;
    let partner;
    try {
      rule = checkRecordShape(record);
      partner = db.prepare('SELECT * FROM partners WHERE id = ?').get(record.partnerId);
      if (!partner) throw reject(401, 'partner_not_found', 'That partner is not registered.');
      checkSignature(partner, record, signature);
      if (isProgramCasePerson(record.personId)) throw reject(403, 'partner_program_channel_required', 'Use the evidence channel for this program case.');
      if (partner.status !== 'approved') throw reject(403, 'partner_suspended', 'This partner is suspended and cannot send records.');
      if (!rule.allowedTypes.includes(partner.partner_type)) {
        throw reject(403, 'not_allowed_for_partner_type', `A ${partner.partner_type} partner cannot send this kind of record.`);
      }
      const consent = record.consentReference
        ? db.prepare(`SELECT 1 FROM partner_consents WHERE person_id = ? AND partner_id = ? AND consent_reference = ? AND ${ACTIVE_CONSENT}`)
          .get(record.personId, record.partnerId, record.consentReference, now())
        : db.prepare(`SELECT 1 FROM partner_consents WHERE person_id = ? AND partner_id = ? AND ${ACTIVE_CONSENT}`)
          .get(record.personId, record.partnerId, now());
      if (!consent) {
        const last = db.prepare('SELECT revoked_at, expires_at FROM partner_consents WHERE person_id = ? AND partner_id = ? ORDER BY id DESC LIMIT 1').get(record.personId, record.partnerId);
        if (last && last.revoked_at === null) throw reject(403, 'consent_expired', `This person's consent for this partner ended on ${String(last.expires_at).slice(0, 10)}. They need to give it again.`);
        throw reject(403, 'no_consent', 'This person has not given this partner consent to share records.');
      }
      const duplicate = db.prepare('SELECT 1 FROM partner_records WHERE partner_id = ? AND record_id = ?').get(record.partnerId, record.recordId);
      if (duplicate) throw reject(409, 'duplicate_record', 'This partner already sent a record with that recordId.');
      if (record.replaces !== undefined) {
        const old = db.prepare('SELECT * FROM partner_records WHERE partner_id = ? AND record_id = ?').get(record.partnerId, record.replaces);
        if (!old || old.person_id !== record.personId || old.record_type !== record.recordType || old.program !== programOf(record)) {
          throw reject(422, 'cannot_replace', 'replaces must name an earlier record from this partner for the same person, program and type.');
        }
        if (old.superseded_by) throw reject(409, 'already_replaced', 'That record was already replaced.');
      }
    } catch (error) {
      if (error instanceof AppError) throw rejectAndLog(error, record, actor);
      throw error;
    }

    return withTransaction(db, () => {
      const receivedAt = now();
      const hours = record.recordType === 'hours' ? record.hours : null;
      const exemption = record.recordType === 'exemption' ? record.exemption : null;
      db.prepare(
        `INSERT INTO partner_records (partner_id, record_id, person_id, record_type, program, month, activity, activity_description, hours, exemption_code, starts_on, ends_on,
          consent_reference, issued_at, received_at, record_json, signature, replaces_record_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        record.partnerId,
        record.recordId,
        record.personId,
        record.recordType,
        programOf(record),
        hours?.month ?? null,
        hours?.activity ?? null,
        hours?.activityDescription ?? null,
        hours?.hours ?? null,
        exemption?.code ?? null,
        exemption?.startsOn ?? null,
        exemption?.endsOn ?? null,
        record.consentReference ?? null,
        record.issuedAt,
        receivedAt,
        canonicalJson(record),
        signature,
        record.replaces ?? null,
      );
      appendAudit(db, {
        actor: auditActor,
        event: 'partner.record_accepted',
        details: { recordId: record.recordId, personId: record.personId, recordType: record.recordType, program: programOf(record), replaces: record.replaces ?? null, citation: rule.citation },
        at: receivedAt,
      });
      return { accepted: true, reviewStatus: 'pending', recordId: record.recordId, receivedAt, citation: rule.citation };
    });
  }

  // Shows, month by month, whether a person met the hours rule, was exempt, or fell short, from accepted partner
  // records only. Each month uses the rule file in force on its first day, as the abawd_status tool does: Pub. L.
  // 119-21 from 2025-07-04, the earlier file before it, and unknown where no file covers the month. An exemption that
  // file does not list (not yet in force, or removed) does not exempt that month. Age and household facts live in
  // the case file and are not decided here.
  function monthlyStatus(personId, from, to) {
    requireId(personId, 'Person ID');
    if (!MONTH_PATTERN.test(from ?? '') || !MONTH_PATTERN.test(to ?? '') || from > to) throw reject(400, 'invalid_value', 'from and to must be months, YYYY-MM, with from first.');
    const months = monthsBetween(from, to);
    if (months.length > MAXIMUM_STATUS_MONTHS) throw reject(400, 'invalid_value', `Ask for ${MAXIMUM_STATUS_MONTHS} months or fewer.`);
    const { records, pendingRows } = approvedAndPending(personId, 'snap');
    const result = months.map((month) => {
      const { first, last } = monthBounds(month);
      const exemptions = records.filter((row) => row.record_type === 'exemption' && row.starts_on <= last && row.ends_on >= first);
      const hourRows = records.filter((row) => row.record_type === 'hours' && row.month === month);
      const hours = hourRows.reduce((sum, row) => sum + row.hours, 0);
      const sources = (rows) => rows.map((row) => ({ partnerId: row.partner_id, recordId: row.record_id }));
      const pending = pendingRows.filter((row) => (row.record_type === 'hours' ? row.month === month : row.starts_on <= last && row.ends_on >= first)).length;
      const monthRules = abawdRulesForMonth(rulePeriods, month);
      if (!monthRules) {
        return { month, status: 'unknown', ruleSetId: null, reason: `No rule file here covers ${month}. I cannot confirm that.`,
          hours, pendingRecords: pending, sources: sources([...exemptions, ...hourRows]) };
      }
      const inForce = exemptions.filter((row) => monthRules.exemptions.some((rule) => rule.code === row.exemption_code));
      const ignored = [...new Set(exemptions.filter((row) => !inForce.includes(row)).map((row) => row.exemption_code))];
      const base = { month, ruleSetId: monthRules.id, ...(ignored.length > 0 ? { notInForce: ignored } : {}) };
      if (inForce.length > 0) {
        return {
          ...base,
          status: 'exempt',
          exemptions: inForce.map((row) => ({ code: row.exemption_code, citation: monthRules.exemptions.find((rule) => rule.code === row.exemption_code).citation })),
          hours,
          pendingRecords: pending,
          sources: sources([...inForce, ...hourRows]),
        };
      }
      return {
        ...base,
        status: hours >= monthRules.monthlyHoursRequired ? 'met' : 'short',
        hours,
        hoursRequired: monthRules.monthlyHoursRequired,
        pendingRecords: pending,
        sources: sources(hourRows),
      };
    });
    const shortMonths = result.filter((item) => item.status === 'short').length;
    const unknownMonths = result.filter((item) => item.status === 'unknown').length;
    return {
      personId,
      ruleSetId: rules.id,
      months: result,
      shortMonths,
      unknownMonths,
      countableMonthsAllowed: rules.countableMonthsAllowed,
      periodMonths: rules.periodMonths,
      note: 'Counts only records staff approved. Each month uses the rule file in force on its first day; a month no rule file covers is unknown. A short month counts toward the time limit only if the person received SNAP that month. The state decides that from the case file.',
    };
  }

  function approvedAndPending(personId, program) {
    return {
      records: db.prepare("SELECT * FROM partner_records WHERE person_id = ? AND program = ? AND superseded_by IS NULL AND review_status = 'approved'").all(personId, program),
      pendingRows: db.prepare("SELECT * FROM partner_records WHERE person_id = ? AND program = ? AND review_status = 'pending'").all(personId, program),
    };
  }

  // Shows, month by month, what approved Medicaid partner records say about community engagement under 42 CFR
  // 435.552 and 435.554. A specified excluded individual for part or all of a month is excluded that month (435.553(a)(4));
  // at-least-half-time enrollment demonstrates community engagement (435.552(a)(4)); otherwise the hours of all four
  // activities add up (435.552(a)(5)). Whether the requirement applied at all (age 19 to 64, the jurisdiction's start
  // date, Medicare, mandatory groups, the income tests) comes from the case file and is not decided here.
  function medicaidMonthlyStatus(personId, from, to) {
    if (!medicaid) throw reject(403, 'program_not_enabled', 'This agency does not take Medicaid records from partners.');
    requireId(personId, 'Person ID');
    if (!MONTH_PATTERN.test(from ?? '') || !MONTH_PATTERN.test(to ?? '') || from > to) throw reject(400, 'invalid_value', 'from and to must be months, YYYY-MM, with from first.');
    const months = monthsBetween(from, to);
    if (months.length > MAXIMUM_STATUS_MONTHS) throw reject(400, 'invalid_value', `Ask for ${MAXIMUM_STATUS_MONTHS} months or fewer.`);
    const { records, pendingRows } = approvedAndPending(personId, 'medicaid');
    const required = medicaidRules.monthlyHoursRequired;
    const sources = (rows) => rows.map((row) => ({ partnerId: row.partner_id, recordId: row.record_id }));
    const result = months.map((month) => {
      const { first, last } = monthBounds(month);
      const overlaps = (row) => row.starts_on <= last && row.ends_on >= first;
      const dated = records.filter((row) => row.record_type === 'exemption' && overlaps(row));
      const hourRows = records.filter((row) => row.record_type === 'hours' && row.month === month);
      const hours = hourRows.reduce((sum, row) => sum + row.hours, 0);
      const pendingRecords = pendingRows.filter((row) => (row.record_type === 'hours' ? row.month === month : overlaps(row))).length;
      const cited = (rows) => rows.map((row) => ({ code: row.exemption_code, citation: medicaidExemptionByCode.get(row.exemption_code)?.citation ?? null }));
      const excluded = dated.filter((row) => medicaidExemptionByCode.get(row.exemption_code)?.result === 'specified_excluded_individual');
      if (excluded.length > 0) {
        return { month, status: 'excluded', exemptions: cited(excluded), hours, pendingRecords, sources: sources([...excluded, ...hourRows]) };
      }
      const enrolled = dated.filter((row) => medicaidExemptionByCode.get(row.exemption_code)?.result === 'community_engagement');
      if (enrolled.length > 0) {
        return { month, status: 'met', exemptions: cited(enrolled), hours, pendingRecords, sources: sources([...enrolled, ...hourRows]) };
      }
      return { month, status: hours >= required ? 'met' : 'short', hours, hoursRequired: required, pendingRecords, sources: sources(hourRows) };
    });
    return {
      personId,
      program: 'medicaid',
      ruleSetId: medicaidRules.id,
      months: result,
      shortMonths: result.filter((item) => item.status === 'short').length,
      note: 'Counts only Medicaid records staff approved. Whether the requirement applied in a month (age 19 to 64, the jurisdiction start date, Medicare, mandatory groups, the income tests and short-term hardship) comes from the case file. A short month is not a finding of noncompliance: the agency must first check its own data and give notice (42 CFR 435.557, 435.558).',
    };
  }


  const summarize = (row) => (row.record_type === 'hours'
    ? {
      month: row.month,
      activity: row.activity,
      hours: row.hours,
      ...(row.activity_description ? { activityDescription: row.activity_description } : {}),
    }
    : { code: row.exemption_code, startsOn: row.starts_on, endsOn: row.ends_on });
  const citationFor = (row) => {
    const { activities, exemptions } = lookups[row.program ?? 'snap'];
    return (row.record_type === 'hours' ? activities.get(row.activity)?.citation : exemptions.get(row.exemption_code)?.citation) ?? null;
  };

  function describeRow(row) {
    return {
      partnerId: row.partner_id,
      partnerName: row.partner_name,
      partnerType: row.partner_type,
      partnerAddress: row.partner_address ?? null,
      partnerPointOfContact: pointOfContactFrom(row, 'partner_'),
      recordId: row.record_id,
      personId: row.person_id,
      recordType: row.record_type,
      program: row.program ?? 'snap',
      consentReference: row.consent_reference ?? null,
      detail: summarize(row),
      citation: citationFor(row),
      issuedAt: row.issued_at,
      receivedAt: row.received_at,
      replaces: row.replaces_record_id,
      supersededBy: row.superseded_by,
      reviewStatus: row.review_status,
      reviewedBy: row.reviewed_by,
      reviewedAt: row.reviewed_at,
      reviewNote: row.review_note,
    };
  }

  const REVIEW_STATUSES = ['pending', 'approved', 'declined'];

  const reviewPrograms = (programs) => {
    const wanted = (programs ?? PROGRAMS).filter((program) => PROGRAMS.includes(program));
    if (wanted.length === 0) throw new TypeError('A reviewer needs at least one program.');
    return wanted;
  };

  // The review queue: oldest first. No score ranks it, so a claim is never ordered by a guess about the person.
  // programs: the programs this reviewer may review; records for other programs stay out of the queue.
  function listRecords(status = 'pending', programs) {
    if (status !== 'all' && !REVIEW_STATUSES.includes(status)) throw reject(400, 'invalid_value', 'status must be pending, approved, declined or all.');
    const allowed = reviewPrograms(programs);
    const rows = db
      .prepare(
        `SELECT r.*, p.name AS partner_name, p.partner_type AS partner_type,
           p.address AS partner_address, p.contact_name AS partner_contact_name,
           p.contact_email AS partner_contact_email, p.contact_phone AS partner_contact_phone
         FROM partner_records r JOIN partners p ON p.id = r.partner_id
         WHERE (? = 'all' OR r.review_status = ?) AND r.program IN (${allowed.map(() => '?').join(', ')}) AND NOT EXISTS
           (SELECT 1 FROM program_cases c WHERE c.agency_id=? AND c.person_id=r.person_id)
         ORDER BY r.received_at ASC, r.id ASC LIMIT 500`,
      )
      .all(status, status, ...allowed, agencyId ?? '');
    return { status, records: rows.map(describeRow) };
  }

  // Staff approve or decline one received record. Only approved records count in the monthly status. A decline needs a reason.
  // programs: the programs this reviewer may review. A record for another program answers as if it did not exist.
  function reviewRecord(partnerId, recordId, { decision, note } = {}, actor, programs) {
    const allowed = reviewPrograms(programs);
    requireId(partnerId, 'Partner ID');
    requireId(recordId, 'Record ID');
    if (!['approve', 'decline'].includes(decision)) throw reject(400, 'invalid_value', 'decision must be approve or decline.');
    const cleanNote = typeof note === 'string' ? note.trim() : '';
    if (cleanNote.length > 500) throw reject(400, 'invalid_value', 'The note is 500 characters or fewer.');
    if (decision === 'decline' && cleanNote === '') throw reject(400, 'note_required', 'Say why the record is declined.');
    const row = db.prepare('SELECT * FROM partner_records WHERE partner_id = ? AND record_id = ?').get(partnerId, recordId);
    if (!row || isProgramCasePerson(row.person_id) || !allowed.includes(row.program ?? 'snap')) throw reject(404, 'record_not_found', 'No such record.');
    if (row.review_status !== 'pending') throw reject(409, 'already_reviewed', `This record was already ${row.review_status}.`);
    return withTransaction(db, () => {
      const at = now();
      const status = decision === 'approve' ? 'approved' : 'declined';
      if (status === 'approved' && row.replaces_record_id !== null) {
        const old = db.prepare('SELECT * FROM partner_records WHERE partner_id = ? AND record_id = ?').get(partnerId, row.replaces_record_id);
        if (old.superseded_by) throw reject(409, 'already_replaced', 'The record this one corrects was already replaced.');
        db.prepare('UPDATE partner_records SET superseded_by = ? WHERE partner_id = ? AND record_id = ?').run(recordId, partnerId, row.replaces_record_id);
      }
      db.prepare('UPDATE partner_records SET review_status = ?, reviewed_by = ?, reviewed_at = ?, review_note = ? WHERE partner_id = ? AND record_id = ?').run(
        status,
        actor,
        at,
        cleanNote === '' ? null : cleanNote,
        partnerId,
        recordId,
      );
      appendAudit(db, { actor, event: `partner.record_${status}`, details: { partnerId, recordId, personId: row.person_id, recordType: row.record_type, note: cleanNote }, at });
      return { partnerId, recordId, reviewStatus: status, reviewedBy: actor, reviewedAt: at };
    });
  }

  // The newest consent for each partner this person has dealt with: active, ending soon (within 30 days), expired or revoked.
  function consentsFor(personId) {
    const at = now();
    const soon = new Date(clock().getTime() + CONSENT_SOON_DAYS * DAY_MS).toISOString();
    const rows = db
      .prepare(`SELECT c.*, p.name AS partner_name FROM partner_consents c JOIN partners p ON p.id = c.partner_id WHERE c.person_id = ? ORDER BY c.id ASC`)
      .all(personId);
    const newest = new Map(rows.map((row) => [row.partner_id, row]));
    return [...newest.values()].map((row) => {
      let status = 'active';
      if (row.revoked_at !== null) status = 'revoked';
      else if (!(row.expires_at > at)) status = 'expired';
      else if (row.expires_at <= soon) status = 'ending_soon';
      return { personId, partnerId: row.partner_id, partnerName: row.partner_name, consentReference: row.consent_reference,
        grantedAt: row.granted_at, expiresAt: row.expires_at, revokedAt: row.revoked_at, status };
    });
  }

  function buildConsentHandoff({ personId, partnerId }) {
    requireId(personId, 'Person ID');
    requireId(partnerId, 'Partner ID');
    const row = db
      .prepare(
        `SELECT c.consent_reference, c.expires_at, p.name AS partner_name
         FROM partner_consents c JOIN partners p ON p.id = c.partner_id
         WHERE c.person_id = ? AND c.partner_id = ? AND ${ACTIVE_CONSENT}
         ORDER BY c.id DESC LIMIT 1`,
      )
      .get(personId, partnerId, now());
    if (!row) throw reject(404, 'consent_not_found', 'No active consent exists for that organization.');
    return {
      schemaVersion: SCHEMA_VERSION,
      agencyId: agencyId ?? null,
      personId,
      partnerId,
      partnerName: row.partner_name,
      consentReference: row.consent_reference,
      expiresAt: row.expires_at,
      issuedAt: now(),
    };
  }

  // Partners a person may choose to share with: only those the state has approved and not suspended.
  function listApprovedPartners() {
    return db
      .prepare("SELECT id, name, partner_type, address, contact_name, contact_email, contact_phone FROM partners WHERE status = 'approved' ORDER BY name")
      .all()
      .map((row) => ({
        id: row.id,
        name: row.name,
        partnerType: row.partner_type,
        address: row.address ?? null,
        pointOfContact: pointOfContactFrom(row),
      }));
  }

  // Active consents across all people, so staff can see which ones end soon. Only the newest consent per person and partner counts.
  function listConsents(status = 'ending_soon', canAccessPerson = () => true) {
    const wanted = ['active', 'ending_soon', 'expired', 'revoked', 'all'];
    if (!wanted.includes(status)) throw reject(400, 'invalid_value', `status must be one of: ${wanted.join(', ')}.`);

    const at = now();
    const soon = new Date(clock().getTime() + CONSENT_SOON_DAYS * DAY_MS).toISOString();
    const rows = db.prepare('SELECT c.*, p.name AS partner_name FROM partner_consents c JOIN partners p ON p.id = c.partner_id ORDER BY c.id ASC').all();
    const newest = new Map(rows.map((row) => [`${row.person_id}:${row.partner_id}`, row]));
    const all = [...newest.values()].filter((row) => canAccessPerson(row.person_id)).map((row) => {
      let currentStatus = 'active';
      if (row.revoked_at !== null) currentStatus = 'revoked';
      else if (!(row.expires_at > at)) currentStatus = 'expired';
      else if (row.expires_at <= soon) currentStatus = 'ending_soon';
      return { personId: row.person_id, partnerId: row.partner_id, partnerName: row.partner_name, grantedAt: row.granted_at, expiresAt: row.expires_at, revokedAt: row.revoked_at, status: currentStatus };
    });

    const picked = status === 'all' ? all : all.filter((consent) => consent.status === status || (status === 'active' && consent.status === 'ending_soon'));
    return { status, consents: picked.sort((a, b) => String(a.expiresAt).localeCompare(String(b.expiresAt))).slice(0, 500) };
  }

  // The case ledger for one person: every record with its source, who reviewed it, and what still needs a person's attention.
  function personLedger(personId) {
    requireId(personId, 'Person ID');
    const rows = db
      .prepare(
        `SELECT r.*, p.name AS partner_name, p.partner_type AS partner_type, p.status AS partner_status,
           p.address AS partner_address, p.contact_name AS partner_contact_name,
           p.contact_email AS partner_contact_email, p.contact_phone AS partner_contact_phone
         FROM partner_records r JOIN partners p ON p.id = r.partner_id
         WHERE r.person_id = ? ORDER BY COALESCE(r.month, r.starts_on) ASC, r.received_at ASC, r.id ASC`,
      )
      .all(personId);
    const consents = consentsFor(personId);
    const revoked = (partnerId) => consents.some((consent) => consent.partnerId === partnerId && consent.status === 'revoked');
    const consentActive = (partnerId) => consents.some((consent) => consent.partnerId === partnerId && consent.status !== 'revoked');
    const entries = rows.map((row) => {
      const flags = [];
      const partnerPointOfContact = pointOfContactFrom(row, 'partner_');
      const cmsAuditMissing = row.record_type === 'hours'
        ? [
          ...(!row.partner_address ? ['partner_address'] : []),
          ...(!partnerPointOfContact ? ['partner_point_of_contact'] : []),
          ...(!row.activity_description ? ['activity_description'] : []),
        ]
        : [];
      if (row.review_status === 'pending') flags.push('Waiting for staff review');
      if (row.superseded_by) flags.push(`Replaced by ${row.superseded_by}`);
      if (row.review_status === 'approved' && row.partner_status !== 'approved') flags.push('The sending partner is now suspended. Review this record again.');
      if (row.review_status === 'approved' && (revoked(row.partner_id) || !consentActive(row.partner_id))) flags.push('The person has revoked consent for this partner. Review this record again.');
      if ((row.program ?? 'snap') === 'medicaid' && row.record_type === 'hours' && row.activity === 'community_service'
        && row.review_status === 'approved' && cmsAuditMissing.length > 0) {
        flags.push('Missing partner address, contact or activity description for CMS 91 FR 33400 confirmation.');
      }
      if (citationFor(row) === null) flags.push('No citation in the rule file');
      return { ...describeRow(row), cmsAuditMissing, flags };
    });
    const spanFor = (program) => {
      const months = [...new Set(rows.filter((row) => (row.program ?? 'snap') === program).map((row) => row.month ?? row.starts_on.slice(0, 7)))].sort();
      return months.length > 0 ? monthsBetween(months[0], months[months.length - 1]).slice(0, MAXIMUM_STATUS_MONTHS) : [];
    };
    const span = spanFor('snap');
    const status = span.length > 0 ? monthlyStatus(personId, span[0], span[span.length - 1]) : null;
    const medicaidSpan = medicaid ? spanFor('medicaid') : [];
    const medicaidStatus = medicaidSpan.length > 0 ? medicaidMonthlyStatus(personId, medicaidSpan[0], medicaidSpan[medicaidSpan.length - 1]) : null;
    return { personId, entries, consents, needsAttention: entries.filter((entry) => entry.flags.some((flag) => !flag.startsWith('Replaced'))).length,
      monthlyStatus: status, medicaidMonthlyStatus: medicaidStatus };
  }

  return { registerPartner, updatePartnerContact, setPartnerStatus, listPartners, listPartnerKeys, addPartnerKey, revokePartnerKey, grantConsent, revokeConsent, buildConsentHandoff, submitRecord, monthlyStatus, medicaidMonthlyStatus, listRecords, reviewRecord, personLedger, listConsents, consentsFor, listApprovedPartners };
}
