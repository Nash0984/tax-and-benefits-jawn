import { createPublicKey, verify } from 'node:crypto';
import { appendAudit } from '../audit/auditLog.js';
import { withTransaction } from '../database/openDatabase.js';
import { AppError } from '../errors.js';
import { canonicalJson } from './canonicalJson.js';

const ID_PATTERN = /^[A-Za-z0-9-]{3,64}$/; // accepts "food-bank-12", rejects "a b" and "../x"
const MONTH_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/; // accepts 2026-10, rejects 2026-13
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const SCHEMA_VERSION = '1.0';
const ALLOWED_CLOCK_SKEW_MS = 5 * 60 * 1000;
const MAXIMUM_STATUS_MONTHS = 36;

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

export function createPartnerService({ db, rules, clock = () => new Date() }) {
  const now = () => clock().toISOString();
  const activityByCode = new Map(rules.hourActivities.map((item) => [item.code, item]));
  const exemptionByCode = new Map(rules.exemptions.map((item) => [item.code, item]));
  const removedByCode = new Map((rules.removedExemptions ?? []).map((item) => [item.code, item]));

  function registerPartner({ id, name, partnerType, publicKeyPem }, actor) {
    requireId(id, 'Partner ID');
    if (typeof name !== 'string' || name.trim() === '' || name.length > 200) throw reject(400, 'invalid_value', 'Partner name is 1 to 200 characters.');
    if (!rules.partnerTypes.includes(partnerType)) throw reject(400, 'unknown_partner_type', `Partner type must be one of: ${rules.partnerTypes.join(', ')}.`);
    let key;
    try {
      key = createPublicKey(publicKeyPem);
    } catch {
      throw reject(400, 'invalid_public_key', 'The public key is not a valid PEM key.');
    }
    if (key.asymmetricKeyType !== 'ed25519') throw reject(400, 'invalid_public_key', 'Partner keys must be Ed25519.');
    const exists = db.prepare('SELECT 1 FROM partners WHERE id = ?').get(id);
    if (exists) throw reject(409, 'partner_exists', 'A partner with that ID is already registered.');
    return withTransaction(db, () => {
      const at = now();
      db.prepare('INSERT INTO partners (id, name, partner_type, public_key_pem, status, registered_at) VALUES (?, ?, ?, ?, ?, ?)').run(
        id,
        name.trim(),
        partnerType,
        key.export({ type: 'spki', format: 'pem' }),
        'approved',
        at,
      );
      appendAudit(db, { actor, event: 'partner.registered', details: { partnerId: id, partnerType }, at });
      return { id, name: name.trim(), partnerType, status: 'approved' };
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

  function grantConsent({ personId, partnerId }, actor) {
    requireId(personId, 'Person ID');
    requireId(partnerId, 'Partner ID');
    if (!db.prepare('SELECT 1 FROM partners WHERE id = ?').get(partnerId)) throw reject(404, 'partner_not_found', 'That partner is not registered.');
    const active = db.prepare('SELECT id FROM partner_consents WHERE person_id = ? AND partner_id = ? AND revoked_at IS NULL').get(personId, partnerId);
    if (active) return { personId, partnerId, active: true };
    return withTransaction(db, () => {
      const at = now();
      db.prepare('INSERT INTO partner_consents (person_id, partner_id, granted_at) VALUES (?, ?, ?)').run(personId, partnerId, at);
      appendAudit(db, { actor, event: 'consent.granted', details: { personId, partnerId }, at });
      return { personId, partnerId, active: true };
    });
  }

  function revokeConsent({ personId, partnerId }, actor) {
    requireId(personId, 'Person ID');
    requireId(partnerId, 'Partner ID');
    return withTransaction(db, () => {
      const at = now();
      const result = db
        .prepare('UPDATE partner_consents SET revoked_at = ? WHERE person_id = ? AND partner_id = ? AND revoked_at IS NULL')
        .run(at, personId, partnerId);
      if (result.changes > 0) appendAudit(db, { actor, event: 'consent.revoked', details: { personId, partnerId }, at });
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
    const issued = new Date(record.issuedAt ?? '');
    if (Number.isNaN(issued.getTime())) throw reject(400, 'invalid_value', 'issuedAt must be a date and time.');
    if (issued.getTime() > clock().getTime() + ALLOWED_CLOCK_SKEW_MS) throw reject(400, 'issued_in_future', 'issuedAt is in the future.');
    if (record.recordType === 'hours') return checkHours(record.hours);
    if (record.recordType === 'exemption') return checkExemption(record.exemption);
    throw reject(400, 'invalid_value', 'recordType must be hours or exemption.');
  }

  function checkHours(hours) {
    if (!hours || !MONTH_PATTERN.test(hours.month ?? '')) throw reject(400, 'invalid_value', 'hours.month must be YYYY-MM.');
    const activity = activityByCode.get(hours.activity);
    if (!activity) throw reject(400, 'unknown_activity', `hours.activity must be one of: ${[...activityByCode.keys()].join(', ')}.`);
    if (!Number.isInteger(hours.hours) || hours.hours < 0 || hours.hours > rules.maximumHoursInOneRecord) {
      throw reject(400, 'invalid_value', `hours.hours must be a whole number from 0 to ${rules.maximumHoursInOneRecord}.`);
    }
    return { allowedTypes: activity.partnerTypes, citation: activity.citation };
  }

  function checkExemption(exemption) {
    if (!exemption) throw reject(400, 'invalid_value', 'exemption is missing.');
    const removed = removedByCode.get(exemption.code);
    if (removed) throw reject(422, 'exemption_removed', `${removed.label} is no longer an exemption (${removed.removedBy}).`);
    const rule = exemptionByCode.get(exemption.code);
    if (!rule) throw reject(400, 'unknown_exemption', `exemption.code must be one of: ${[...exemptionByCode.keys()].join(', ')}.`);
    if (!isValidDate(exemption.startsOn) || !isValidDate(exemption.endsOn)) throw reject(400, 'invalid_value', 'startsOn and endsOn must be real dates, YYYY-MM-DD.');
    if (exemption.endsOn < exemption.startsOn) throw reject(400, 'invalid_value', 'endsOn is before startsOn.');
    return { allowedTypes: rule.partnerTypes, citation: rule.citation };
  }

  function checkSignature(partner, record, signature) {
    if (typeof signature !== 'string' || signature.length === 0 || signature.length > 200) throw reject(401, 'bad_signature', 'The signature is missing.');
    let valid = false;
    try {
      valid = verify(null, Buffer.from(canonicalJson(record), 'utf8'), createPublicKey(partner.public_key_pem), Buffer.from(signature, 'base64'));
    } catch {
      valid = false;
    }
    if (!valid) throw reject(401, 'bad_signature', 'The signature does not match this record and partner key.');
  }

  function rejectAndLog(error, record) {
    appendAudit(db, {
      actor: `partner:${typeof record?.partnerId === 'string' ? record.partnerId.slice(0, 64) : 'unknown'}`,
      event: 'partner.record_rejected',
      details: { reason: error.code, recordId: typeof record?.recordId === 'string' ? record.recordId.slice(0, 64) : null },
      at: now(),
    });
    return error;
  }

  // Accepts one signed record from a partner. Every check runs on the server; nothing the partner says is trusted
  // until the signature, the partner's approval, its type and the person's consent all pass.
  function submitRecord({ record, signature }) {
    let rule;
    let partner;
    try {
      rule = checkRecordShape(record);
      partner = db.prepare('SELECT * FROM partners WHERE id = ?').get(record.partnerId);
      if (!partner) throw reject(401, 'partner_not_found', 'That partner is not registered.');
      checkSignature(partner, record, signature);
      if (partner.status !== 'approved') throw reject(403, 'partner_suspended', 'This partner is suspended and cannot send records.');
      if (!rule.allowedTypes.includes(partner.partner_type)) {
        throw reject(403, 'not_allowed_for_partner_type', `A ${partner.partner_type} partner cannot send this kind of record.`);
      }
      const consent = db
        .prepare('SELECT 1 FROM partner_consents WHERE person_id = ? AND partner_id = ? AND revoked_at IS NULL')
        .get(record.personId, record.partnerId);
      if (!consent) throw reject(403, 'no_consent', 'This person has not given this partner consent to share records.');
      const duplicate = db.prepare('SELECT 1 FROM partner_records WHERE partner_id = ? AND record_id = ?').get(record.partnerId, record.recordId);
      if (duplicate) throw reject(409, 'duplicate_record', 'This partner already sent a record with that recordId.');
      if (record.replaces !== undefined) {
        const old = db.prepare('SELECT * FROM partner_records WHERE partner_id = ? AND record_id = ?').get(record.partnerId, record.replaces);
        if (!old || old.person_id !== record.personId || old.record_type !== record.recordType) {
          throw reject(422, 'cannot_replace', 'replaces must name an earlier record from this partner for the same person and type.');
        }
        if (old.superseded_by) throw reject(409, 'already_replaced', 'That record was already replaced.');
      }
    } catch (error) {
      if (error instanceof AppError) throw rejectAndLog(error, record);
      throw error;
    }

    return withTransaction(db, () => {
      const receivedAt = now();
      const hours = record.recordType === 'hours' ? record.hours : null;
      const exemption = record.recordType === 'exemption' ? record.exemption : null;
      db.prepare(
        `INSERT INTO partner_records (partner_id, record_id, person_id, record_type, month, activity, hours, exemption_code, starts_on, ends_on,
          issued_at, received_at, record_json, signature, replaces_record_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        record.partnerId,
        record.recordId,
        record.personId,
        record.recordType,
        hours?.month ?? null,
        hours?.activity ?? null,
        hours?.hours ?? null,
        exemption?.code ?? null,
        exemption?.startsOn ?? null,
        exemption?.endsOn ?? null,
        record.issuedAt,
        receivedAt,
        canonicalJson(record),
        signature,
        record.replaces ?? null,
      );
      appendAudit(db, {
        actor: `partner:${record.partnerId}`,
        event: 'partner.record_accepted',
        details: { recordId: record.recordId, personId: record.personId, recordType: record.recordType, replaces: record.replaces ?? null, citation: rule.citation },
        at: receivedAt,
      });
      return { accepted: true, reviewStatus: 'pending', recordId: record.recordId, receivedAt, citation: rule.citation };
    });
  }

  // Shows, month by month, whether a person met the hours rule, was exempt, or fell short, from accepted partner
  // records only. Age and household facts live in the case file and are not decided here.
  function monthlyStatus(personId, from, to) {
    requireId(personId, 'Person ID');
    if (!MONTH_PATTERN.test(from ?? '') || !MONTH_PATTERN.test(to ?? '') || from > to) throw reject(400, 'invalid_value', 'from and to must be months, YYYY-MM, with from first.');
    const months = monthsBetween(from, to);
    if (months.length > MAXIMUM_STATUS_MONTHS) throw reject(400, 'invalid_value', `Ask for ${MAXIMUM_STATUS_MONTHS} months or fewer.`);
    const records = db.prepare("SELECT * FROM partner_records WHERE person_id = ? AND superseded_by IS NULL AND review_status = 'approved'").all(personId);
    const pendingRows = db.prepare("SELECT * FROM partner_records WHERE person_id = ? AND review_status = 'pending'").all(personId);
    const result = months.map((month) => {
      const { first, last } = monthBounds(month);
      const exemptions = records.filter((row) => row.record_type === 'exemption' && row.starts_on <= last && row.ends_on >= first);
      const hourRows = records.filter((row) => row.record_type === 'hours' && row.month === month);
      const hours = hourRows.reduce((sum, row) => sum + row.hours, 0);
      const sources = (rows) => rows.map((row) => ({ partnerId: row.partner_id, recordId: row.record_id }));
      const pending = pendingRows.filter((row) => (row.record_type === 'hours' ? row.month === month : row.starts_on <= last && row.ends_on >= first)).length;
      if (exemptions.length > 0) {
        return {
          month,
          status: 'exempt',
          exemptions: exemptions.map((row) => ({ code: row.exemption_code, citation: exemptionByCode.get(row.exemption_code)?.citation ?? null })),
          hours,
          pendingRecords: pending,
          sources: sources([...exemptions, ...hourRows]),
        };
      }
      return {
        month,
        status: hours >= rules.monthlyHoursRequired ? 'met' : 'short',
        hours,
        hoursRequired: rules.monthlyHoursRequired,
        pendingRecords: pending,
        sources: sources(hourRows),
      };
    });
    const shortMonths = result.filter((item) => item.status === 'short').length;
    return {
      personId,
      ruleSetId: rules.id,
      months: result,
      shortMonths,
      countableMonthsAllowed: rules.countableMonthsAllowed,
      periodMonths: rules.periodMonths,
      note: 'Counts only records staff approved. A short month counts toward the time limit only if the person received SNAP that month. The state decides that from the case file.',
    };
  }


  const summarize = (row) => (row.record_type === 'hours' ? { month: row.month, activity: row.activity, hours: row.hours } : { code: row.exemption_code, startsOn: row.starts_on, endsOn: row.ends_on });
  const citationFor = (row) => (row.record_type === 'hours' ? activityByCode.get(row.activity)?.citation : exemptionByCode.get(row.exemption_code)?.citation) ?? null;

  function describeRow(row) {
    return {
      partnerId: row.partner_id,
      partnerName: row.partner_name,
      partnerType: row.partner_type,
      recordId: row.record_id,
      personId: row.person_id,
      recordType: row.record_type,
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

  // The review queue: oldest first. No score ranks it, so a claim is never ordered by a guess about the person.
  function listRecords(status = 'pending') {
    if (status !== 'all' && !REVIEW_STATUSES.includes(status)) throw reject(400, 'invalid_value', 'status must be pending, approved, declined or all.');
    const rows = db
      .prepare(
        `SELECT r.*, p.name AS partner_name, p.partner_type AS partner_type FROM partner_records r JOIN partners p ON p.id = r.partner_id
         WHERE (? = 'all' OR r.review_status = ?) ORDER BY r.received_at ASC, r.id ASC LIMIT 500`,
      )
      .all(status, status);
    return { status, records: rows.map(describeRow) };
  }

  // Staff approve or decline one received record. Only approved records count in the monthly status. A decline needs a reason.
  function reviewRecord(partnerId, recordId, { decision, note } = {}, actor) {
    requireId(partnerId, 'Partner ID');
    requireId(recordId, 'Record ID');
    if (!['approve', 'decline'].includes(decision)) throw reject(400, 'invalid_value', 'decision must be approve or decline.');
    const cleanNote = typeof note === 'string' ? note.trim() : '';
    if (cleanNote.length > 500) throw reject(400, 'invalid_value', 'The note is 500 characters or fewer.');
    if (decision === 'decline' && cleanNote === '') throw reject(400, 'note_required', 'Say why the record is declined.');
    const row = db.prepare('SELECT * FROM partner_records WHERE partner_id = ? AND record_id = ?').get(partnerId, recordId);
    if (!row) throw reject(404, 'record_not_found', 'No such record.');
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

  // The case ledger for one person: every record with its source, who reviewed it, and what still needs a person's attention.
  function personLedger(personId) {
    requireId(personId, 'Person ID');
    const rows = db
      .prepare(
        `SELECT r.*, p.name AS partner_name, p.partner_type AS partner_type, p.status AS partner_status FROM partner_records r JOIN partners p ON p.id = r.partner_id
         WHERE r.person_id = ? ORDER BY COALESCE(r.month, r.starts_on) ASC, r.received_at ASC, r.id ASC`,
      )
      .all(personId);
    const consentActive = (partnerId) => Boolean(db.prepare('SELECT 1 FROM partner_consents WHERE person_id = ? AND partner_id = ? AND revoked_at IS NULL').get(personId, partnerId));
    const entries = rows.map((row) => {
      const flags = [];
      if (row.review_status === 'pending') flags.push('Waiting for staff review');
      if (row.superseded_by) flags.push(`Replaced by ${row.superseded_by}`);
      if (row.review_status === 'approved' && row.partner_status !== 'approved') flags.push('The sending partner is now suspended. Review this record again.');
      if (row.review_status === 'approved' && !consentActive(row.partner_id)) flags.push('The person has revoked consent for this partner. Review this record again.');
      if (citationFor(row) === null) flags.push('No citation in the rule file');
      return { ...describeRow(row), flags };
    });
    const months = [...new Set(rows.map((row) => row.month ?? row.starts_on.slice(0, 7)))].sort();
    const span = months.length > 0 ? monthsBetween(months[0], months[months.length - 1]).slice(0, MAXIMUM_STATUS_MONTHS) : [];
    const status = span.length > 0 ? monthlyStatus(personId, span[0], span[span.length - 1]) : null;
    return { personId, entries, needsAttention: entries.filter((entry) => entry.flags.some((flag) => !flag.startsWith('Replaced'))).length, monthlyStatus: status };
  }

  return { registerPartner, setPartnerStatus, grantConsent, revokeConsent, submitRecord, monthlyStatus, listRecords, reviewRecord, personLedger };
}
