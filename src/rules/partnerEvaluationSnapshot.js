import { createHash } from 'node:crypto';
import { AppError } from '../errors.js';
import { withTransaction } from '../database/openDatabase.js';
import { partnerMonthBounds } from './partnerMonthConstraints.js';

export const evidenceHash = (value) => createHash('sha256').update(JSON.stringify(value)).digest('hex');

export function readPartnerEvaluationSnapshot({ db, partners, personId, month }) {
  if (typeof personId !== 'string' || !/^[A-Za-z0-9-]{3,64}$/.test(personId)) {
    throw new AppError(400, 'invalid_partner_evaluation', 'Use a valid person reference.');
  }
  let bounds;
  try { bounds = partnerMonthBounds(month); } catch {
    throw new AppError(400, 'invalid_partner_evaluation', 'Choose a reporting month, YYYY-MM.');
  }
  return withTransaction(db, () => {
    const rows = db.prepare(`SELECT r.*, p.status AS partner_status
      FROM partner_records r JOIN partners p ON p.id = r.partner_id
      WHERE r.person_id = ? AND r.program = 'snap' AND ((r.record_type = 'hours' AND r.month = ?)
        OR (r.record_type = 'exemption' AND r.starts_on <= ? AND r.ends_on >= ?))
      ORDER BY r.id LIMIT 501`).all(personId, month, bounds.last, bounds.first);
    if (rows.length > 500) throw new AppError(409, 'partner_evaluation_size_limit', 'This month needs a smaller evidence review before formal evaluation.');
    const consents = new Map(partners.consentsFor(personId).map((consent) => [consent.partnerId, consent]));
    const records = rows.map((row) => ({
      partnerId: row.partner_id, recordId: row.record_id, recordHash: evidenceHash(row.record_json),
      recordType: row.record_type, month: row.month, hours: row.hours,
      exemptionCode: row.exemption_code, startsOn: row.starts_on, endsOn: row.ends_on,
      reviewStatus: row.review_status, reviewedAt: row.reviewed_at, superseded: row.superseded_by !== null,
      reviewDecisionHash: evidenceHash({ status: row.review_status, actor: row.reviewed_by, at: row.reviewed_at, note: row.review_note }),
      partnerStatus: row.partner_status, consentStatus: consents.get(row.partner_id)?.status ?? 'missing',
      consentExpiresAt: consents.get(row.partner_id)?.expiresAt ?? null,
    }));
    return { input: { month, records }, reference: partners.monthlyStatus(personId, month, month).months[0] };
  });
}

export function explainPartnerReference(reference, rules, input) {
  const exemptions = reference.exemptions?.length ?? 0;
  const attention = input.records.filter((record) => record.reviewStatus === 'approved' && !record.superseded
    && (record.partnerStatus !== 'approved' || !['active', 'ending_soon'].includes(record.consentStatus))).length;
  return `Staff-approved records for ${reference.month} total ${reference.hours} hours against the recorded ${rules.monthlyHoursRequired}-hour threshold. `
    + (exemptions ? `${exemptions} approved exemption record(s) overlap the month. ` : 'No approved exemption record overlaps the month. ')
    + `${reference.pendingRecords} record(s) still await human review. `
    + (attention ? `${attention} approved source record(s) need renewed review because partner access or consent changed. ` : '')
    + 'This proves the recorded evidence arithmetic only. Staff must establish applicability, receipt of SNAP, exceptions, and any final decision from the case file. '
    + `Hours source: ${rules.citations?.monthlyHoursRequired?.citation ?? 'Citation requires review'}.`;
}
