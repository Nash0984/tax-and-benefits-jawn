import { randomUUID } from 'node:crypto';

export function createProgramNoticeDeliveryService({
  db, agencyId, now, noticeEvent, audit, store,
}) {
  function delivery(revisionId, personId) {
    return db.prepare(`SELECT channel,available_at AS availableAt
      FROM program_case_notice_deliveries
      WHERE agency_id=? AND notice_revision_id=? AND person_id=? AND channel='resident_account'`)
      .get(agencyId, revisionId, personId) ?? null;
  }

  function publishApprovedRevision(revision, actor, row) {
    const existing = delivery(revision.id, row.person_id);
    if (existing) return existing;
    const availableAt = now();
    db.prepare(`INSERT INTO program_case_notice_deliveries
      (id,agency_id,case_id,notice_id,notice_revision_id,person_id,channel,available_at,available_by)
      VALUES(?,?,?,?,?,?,'resident_account',?,?)`)
      .run(randomUUID(), agencyId, row.id, revision.notice_id, revision.id, row.person_id, availableAt, actor);
    noticeEvent(revision.notice_id, revision.id, actor, 'made_available_in_resident_account',
      { channel: 'resident_account', revision: revision.revision });
    audit(row, actor, 'program.notice_made_available_in_resident_account',
      { noticeId: revision.notice_id, noticeRevisionId: revision.id, channel: 'resident_account', revision: revision.revision });
    return delivery(revision.id, row.person_id);
  }

  function reconcileApprovedRevisions() {
    const pending = db.prepare(`SELECT r.* FROM program_case_notice_revisions r
      JOIN program_cases c ON c.id=r.case_id AND c.agency_id=r.agency_id
      WHERE r.agency_id=? AND r.status='approved' AND NOT EXISTS (
        SELECT 1 FROM program_case_notice_deliveries d
        WHERE d.agency_id=r.agency_id AND d.notice_revision_id=r.id
          AND d.person_id=c.person_id AND d.channel='resident_account')`)
      .all(agencyId);
    for (const revision of pending) {
      publishApprovedRevision(revision, 'system:notice-publication-reconciliation', store.find(revision.case_id));
    }
  }

  return { delivery, publishApprovedRevision, reconcileApprovedRevisions };
}
