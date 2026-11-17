import { randomUUID } from 'node:crypto';
import { AppError } from '../errors.js';
import { withTransaction } from '../database/openDatabase.js';
import { exactProgramInput } from './programCaseStore.js';

const invalid = () => { throw new AppError(400, 'invalid_notice_delivery', 'Reload the notice and try again.'); };
const uuid = (value) => typeof value === 'string'
  && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);

export function createProgramNoticeDeliveryService({
  db, agencyId, store, now, staff, requireCurrentSnapshot, noticeEvent, audit,
}) {
  function delivery(revisionId, personId) {
    return db.prepare(`SELECT channel,available_at AS availableAt
      FROM program_case_notice_deliveries
      WHERE agency_id=? AND notice_revision_id=? AND person_id=? AND channel='resident_account'`)
      .get(agencyId, revisionId, personId) ?? null;
  }

  function makeAvailable(noticeId, body, user) {
    const actor = staff(user);
    exactProgramInput(body, ['revisionId']);
    if (!uuid(noticeId) || !uuid(body.revisionId)) invalid();
    const revision = db.prepare(`SELECT r.*,n.current_revision AS currentRevision
      FROM program_case_notice_revisions r
      JOIN program_case_notices n ON n.id=r.notice_id AND n.agency_id=r.agency_id
      WHERE r.agency_id=? AND n.id=? AND r.id=?`)
      .get(agencyId, noticeId, body.revisionId);
    if (!revision) throw new AppError(404, 'program_notice_not_found', 'That notice revision is unavailable.');
    if (revision.status !== 'approved' || revision.currentRevision !== revision.revision) {
      throw new AppError(409, 'program_notice_not_approved', 'Only the current independently approved notice can be made available to the resident.');
    }
    const { row } = requireCurrentSnapshot(revision);
    if (!row.person_id) {
      throw new AppError(409, 'program_notice_resident_account_required', 'Link this case to its resident account before making the notice available.');
    }
    const existing = delivery(revision.id, row.person_id);
    if (existing) return { ...existing, status: 'available_in_resident_account', alreadyAvailable: true };

    const availableAt = now();
    withTransaction(db, () => {
      const current = db.prepare(`SELECT r.*,n.current_revision AS currentRevision
        FROM program_case_notice_revisions r
        JOIN program_case_notices n ON n.id=r.notice_id AND n.agency_id=r.agency_id
        WHERE r.agency_id=? AND n.id=? AND r.id=?`).get(agencyId, noticeId, body.revisionId);
      if (!current || current.status !== 'approved' || current.currentRevision !== current.revision) {
        throw new AppError(409, 'program_notice_not_approved', 'This notice changed. Reload it before making it available.');
      }
      const verified = requireCurrentSnapshot(current);
      if (verified.row.person_id !== row.person_id) {
        throw new AppError(409, 'program_notice_resident_changed', 'The resident linked to this case changed. Reload the case.');
      }
      if (delivery(current.id, row.person_id)) return;
      db.prepare(`INSERT INTO program_case_notice_deliveries
        (id,agency_id,case_id,notice_id,notice_revision_id,person_id,channel,available_at,available_by)
        VALUES(?,?,?,?,?,?,'resident_account',?,?)`)
        .run(randomUUID(), agencyId, row.id, noticeId, current.id, row.person_id, availableAt, actor);
      noticeEvent(noticeId, current.id, actor, 'made_available_in_resident_account',
        { channel: 'resident_account', revision: current.revision });
      audit(row, actor, 'program.notice_made_available_in_resident_account',
        { noticeId, noticeRevisionId: current.id, channel: 'resident_account', revision: current.revision });
    });
    return { ...delivery(revision.id, row.person_id), status: 'available_in_resident_account', alreadyAvailable: false };
  }

  return { delivery, makeAvailable };
}
