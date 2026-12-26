import { randomUUID } from 'node:crypto';
import { AppError } from '../errors.js';
import { withTransaction } from '../database/openDatabase.js';
import { evidenceHash } from '../rules/partnerEvaluationSnapshot.js';
import { continuedBenefitsAnswer, continuedBenefitsQuestion } from './continuedBenefits.js';
import { noticeChecklist } from './noticeChecklist.js';
import { exactProgramInput } from './programCaseStore.js';
import { createProgramNoticeDeliveryService } from './programNoticeDelivery.js';
import { actorIdentifier } from '../audit/actorIdentity.js';
import { caseInputMarks } from '../rules/programReferencePolicy.js';
import { dueDateChanges } from './programEmergencyOrders.js';

const invalid = (message) => { throw new AppError(400, 'invalid_notice_or_appeal', message); };
const controlChars = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/;
const text = (value, min, max) => typeof value === 'string'
  && value.trim().length >= min && value.length <= max && !controlChars.test(value);
const isDate = (value) => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
  && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
const parseJson = (value) => JSON.parse(value);

export function createProgramNoticeAppealService({ db, agencyId, store, access, emergencyOrders }) {
  const now = () => store.now();
  const staff = (user) => {
    if (!user || (!['admin', 'caseworker'].includes(user.role) && user.isPlatformOwner !== true)) {
      throw new AppError(403, 'notice_staff_access_required', 'Only authorized agency caseworkers and administrators may review notices and appeals.');
    }
    return actorIdentifier(user);
  };
  const ownCase = (id, person) => {
    const row = store.find(id);
    if (row.person_id !== person.personId) {
      throw new AppError(404, 'program_case_not_found', 'That program case is unavailable.');
    }
    return row;
  };
  function currentDecision(row) {
    // Local packet forwarding retains the same human determination. It is
    // neither a new decision nor delivery of a notice.
    if (!['decided', 'submitted'].includes(row.state) || !row.decision_json) {
      throw new AppError(409, 'program_decision_required', 'A current human approval or denial is required before preparing a notice.');
    }
    const decision = parseJson(row.decision_json);
    if (!['approve', 'deny'].includes(decision.decision)) {
      throw new AppError(409, 'program_decision_required', 'Only a current human approval or denial can support this notice.');
    }
    const record = db.prepare(`SELECT id,decision_json FROM program_case_decisions
      WHERE agency_id=? AND case_id=? ORDER BY rowid DESC LIMIT 1`).get(agencyId, row.id);
    if (!record || record.decision_json !== row.decision_json) {
      throw new AppError(409, 'program_decision_changed', 'The recorded case decision changed. Reload the case before continuing.');
    }
    return { id: record.id, decision };
  }
  /** Whether this person already had benefits when the notice's decision was made: an earlier approval, or a renewal. */
  function hadBenefitsBefore(caseId, decisionId) {
    return Boolean(db.prepare(`SELECT 1 FROM program_case_decisions decided
      WHERE decided.agency_id=? AND decided.case_id=? AND decided.id=? AND (
        EXISTS (SELECT 1 FROM program_case_decisions earlier
          WHERE earlier.agency_id=decided.agency_id AND earlier.case_id=decided.case_id AND earlier.rowid<decided.rowid
            AND json_extract(earlier.decision_json,'$.decision')='approve')
        OR EXISTS (SELECT 1 FROM program_case_lifecycle_events renewal
          WHERE renewal.agency_id=decided.agency_id AND renewal.case_id=decided.case_id AND renewal.event_type='renewal'
            AND renewal.status<>'draft' AND renewal.created_at<=decided.created_at))`)
      .get(agencyId, caseId, decisionId));
  }
  const checklistFor = (programCode, revision) => noticeChecklist(programCode, revision.kind,
    { appealDateRecorded: Boolean(revision.appeal_deadline_on) });
  function noticeEvent(noticeId, revisionId, actor, event, details = {}) {
    const at = now();
    db.prepare(`INSERT INTO program_case_notice_events
      (id,notice_id,revision_id,agency_id,actor,event,details_json,created_at) VALUES(?,?,?,?,?,?,?,?)`)
      .run(randomUUID(), noticeId, revisionId, agencyId, actor, event, JSON.stringify(details), at);
    return at;
  }
  function appealEvent(appealId, actor, event, { residentVisible = false, note = null } = {}) {
    const at = now();
    db.prepare(`INSERT INTO program_case_appeal_events
      (id,appeal_id,agency_id,actor,event,resident_visible,note,created_at) VALUES(?,?,?,?,?,?,?,?)`)
      .run(randomUUID(), appealId, agencyId, actor, event, residentVisible ? 1 : 0, note, at);
    return at;
  }
  function audit(row, actor, event, details) {
    store.audit(actor, event, row, { agencyId, ...details });
  }
  function deadlineSource(value, dueOn) {
    if (dueOn === null) {
      if (value !== null && value !== undefined) invalid('Do not provide a deadline source without a deadline.');
      return null;
    }
    if (!isDate(dueOn)) invalid('Enter a valid sourced deadline date or leave it blank.');
    exactProgramInput(value, ['title', 'url', 'checkedOn']);
    if (!text(value.title, 3, 250) || !text(value.url, 8, 1000) || !isDate(value.checkedOn)) {
      invalid('A deadline needs a source title, source link, and date last checked.');
    }
    let parsed;
    try { parsed = new URL(value.url); } catch { invalid('Use a valid HTTP or HTTPS source link.'); }
    if (!['http:', 'https:'].includes(parsed.protocol)) invalid('Use a valid HTTP or HTTPS source link.');
    return { title: value.title.trim(), url: parsed.toString(), checkedOn: value.checkedOn };
  }
  function noticePayload(body, includeRevision = false) {
    exactProgramInput(body, ['version', ...(includeRevision ? ['revision'] : []),
      'kind', 'title', 'body', 'appealDeadlineOn', 'deadlineSource']);
    if (!Number.isSafeInteger(body.version)) invalid('Reload the case and try again.');
    if (!['approval', 'denial'].includes(body.kind)) invalid('Choose an approval or denial notice.');
    if (!text(body.title, 3, 180) || !text(body.body, 10, 12000)) {
      invalid('Enter a title (3–180 characters) and notice text (10–12,000 characters).');
    }
    const appealDeadlineOn = body.appealDeadlineOn || null;
    const source = deadlineSource(body.deadlineSource ?? null, appealDeadlineOn);
    return { kind: body.kind, title: body.title.trim(), body: body.body.trim(),
      appealDeadlineOn, deadlineSource: source };
  }
  function caseSnapshot(row, decisionRecord) {
    const currentEvaluation = db.prepare(`SELECT id,input_hash,rule_hash,created_at
      FROM program_case_evaluations WHERE agency_id=? AND case_id=? AND status='completed'
      ORDER BY created_at DESC,rowid DESC LIMIT 1`).get(agencyId, row.id) ?? null;
    return {
      schemaVersion: 'program-notice-case-snapshot-v1',
      agencyId, caseId: row.id, caseReference: row.reference,
      programCode: row.program_code, jurisdictionCode: row.jurisdiction_code,
      policyDate: row.policy_date, caseVersion: row.version,
      input: store.input(row), inputHash: evidenceHash(store.input(row)),
      decisionId: decisionRecord.id, decision: decisionRecord.decision,
      decisionHash: evidenceHash(decisionRecord.decision),
      evaluation: currentEvaluation ? { id: currentEvaluation.id, inputHash: currentEvaluation.input_hash,
        ruleHash: currentEvaluation.rule_hash, createdAt: currentEvaluation.created_at } : null,
    };
  }
  function revisionRow(noticeId, revision) {
    const result = db.prepare(`SELECT r.*,n.current_revision AS currentRevision
      FROM program_case_notice_revisions r JOIN program_case_notices n ON n.id=r.notice_id
      WHERE r.agency_id=? AND r.notice_id=? AND r.revision=?`).get(agencyId, noticeId, revision);
    if (!result) throw new AppError(404, 'program_notice_not_found', 'That notice revision is unavailable.');
    store.find(result.case_id);
    return result;
  }
  function requireCurrentSnapshot(revision) {
    const row = store.find(revision.case_id);
    const active = currentDecision(row);
    if (active.id !== revision.decision_id) {
      throw new AppError(409, 'program_notice_decision_changed', 'The decision supporting this notice is no longer current. Create a new draft after staff review.');
    }
    const snapshot = parseJson(revision.case_snapshot_json);
    if (snapshot.decisionId !== active.id || evidenceHash(snapshot) !== revision.snapshot_hash) {
      throw new AppError(409, 'program_notice_snapshot_invalid', 'The notice evidence snapshot could not be reproduced.');
    }
    return { row, snapshot };
  }
  const noticeDelivery = createProgramNoticeDeliveryService({
    db, agencyId, now, noticeEvent, audit, store,
  });
  withTransaction(db, () => noticeDelivery.reconcileApprovedRevisions());
  function createRevision(noticeId, payload, actor, row, decisionRecord, revisionNumber) {
    const noticeRevisionId = randomUUID();
    const snapshot = caseSnapshot(row, decisionRecord);
    const snapshotHash = evidenceHash(snapshot);
    const at = now();
    db.prepare(`INSERT INTO program_case_notice_revisions
      (id,notice_id,case_id,agency_id,revision,status,kind,title,body,appeal_deadline_on,
       deadline_source_json,decision_id,case_snapshot_json,snapshot_hash,created_by,created_at)
      VALUES(?,?,?,?,?,'draft',?,?,?,?,?,?,?,?,?,?)`)
      .run(noticeRevisionId, noticeId, row.id, agencyId, revisionNumber, payload.kind, payload.title, payload.body,
        payload.appealDeadlineOn, payload.deadlineSource ? JSON.stringify(payload.deadlineSource) : null,
        decisionRecord.id, JSON.stringify(snapshot), snapshotHash, actor, at);
    db.prepare('UPDATE program_case_notices SET current_revision=? WHERE id=? AND agency_id=?')
      .run(revisionNumber, noticeId, agencyId);
    noticeEvent(noticeId, noticeRevisionId, actor, 'draft_created', { revision: revisionNumber, snapshotHash });
    audit(row, actor, 'program.notice_draft_created', { noticeId, noticeRevisionId, revision: revisionNumber, snapshotHash });
    return noticeRevisionId;
  }
  function noticeView(noticeId, applicant = false, staffUser = null, personId = null) {
    const revisions = db.prepare(`SELECT r.*,c.person_id AS casePersonId,c.program_code AS programCode
      FROM program_case_notice_revisions r
      JOIN program_cases c ON c.id=r.case_id AND c.agency_id=r.agency_id
      WHERE r.agency_id=? AND r.notice_id=? ${applicant
    ? `AND r.status='approved' AND EXISTS (
        SELECT 1 FROM program_case_notice_deliveries d
        WHERE d.agency_id=r.agency_id AND d.notice_revision_id=r.id
          AND d.person_id=? AND d.channel='resident_account')`
    : ''}
      ORDER BY r.revision DESC`).all(...(applicant ? [agencyId, noticeId, personId] : [agencyId, noticeId]));
    if (!revisions.length) return null;
    const events = applicant ? [] : db.prepare(`SELECT revision_id AS revisionId,event,actor,created_at AS createdAt,details_json AS details
      FROM program_case_notice_events WHERE agency_id=? AND notice_id=? ORDER BY created_at,rowid`)
      .all(agencyId, noticeId).map((event) => ({ ...event, details: parseJson(event.details) }));
    const viewRevision = (r) => ({
      revisionId: r.id, revision: r.revision, schemaVersion: r.schema_version,
      status: r.status, kind: r.kind,
      title: r.title, body: r.body, appealDeadlineOn: r.appeal_deadline_on,
      dueDateChanges: dueDateChanges(db, agencyId, 'review_request', r.id),
      deadlineSource: r.deadline_source_json ? parseJson(r.deadline_source_json) : null,
       delivery: noticeDelivery.delivery(r.id, personId ?? r.casePersonId),
      decisionId: r.decision_id, snapshotHash: r.snapshot_hash,
      snapshotReproducible: evidenceHash(parseJson(r.case_snapshot_json)) === r.snapshot_hash,
      ...caseInputMarks(parseJson(r.case_snapshot_json).input),
      createdAt: r.created_at, ...(applicant ? { approvedAt: r.reviewed_at } : {
        createdBy: r.created_by, reviewedBy: r.reviewed_by, reviewedAt: r.reviewed_at,
        reviewNote: r.review_note,
        ...(staffUser ? { canReview: r.status === 'in_review' && r.created_by !== `staff:${staffUser.id}` } : {}),
        ...(r.status === 'in_review' ? { checklist: checklistFor(r.programCode, r) } : {}),
        ...(r.status === 'approved' ? { checkedParts: events
          .find((item) => item.revisionId === r.id && item.event === 'approved')?.details.checkedParts ?? null } : {}),
      }),
    });
    const latest = revisions[0];
    const continuedBenefits = applicant && hadBenefitsBefore(latest.case_id, latest.decision_id)
      ? continuedBenefitsQuestion(latest.programCode, latest.kind) : null;
    return { id: noticeId, currentRevision: latest.revision, currentStatus: latest.status,
      revisions: revisions.map(viewRevision), events,
      ...(continuedBenefits ? { continuedBenefits } : {}) };
  }
  function appealView(id, applicant = false) {
    const item = db.prepare(`SELECT a.*,c.reference,c.program_code,c.jurisdiction_code,
      r.title AS notice_title,r.kind AS notice_kind,r.appeal_deadline_on,
      r.deadline_source_json,r.snapshot_hash AS notice_snapshot_hash,r.case_snapshot_json AS notice_case_json
      FROM program_case_appeals a
      JOIN program_cases c ON c.id=a.case_id AND c.agency_id=a.agency_id
      JOIN program_case_notice_revisions r ON r.id=a.notice_revision_id AND r.agency_id=a.agency_id
      WHERE a.id=? AND a.agency_id=?`).get(id, agencyId);
    if (!item) throw new AppError(404, 'program_appeal_not_found', 'That appeal request is unavailable.');
    const rawEvents = db.prepare(`SELECT event,actor,note,resident_visible AS residentVisible,created_at AS createdAt
      FROM program_case_appeal_events WHERE appeal_id=? AND agency_id=? ORDER BY created_at,rowid`).all(id, agencyId);
    const events = rawEvents.filter((event) => !applicant || event.residentVisible)
      .map(({ residentVisible, ...event }) => applicant
        ? { event: event.event, note: event.note, createdAt: event.createdAt }
        : event);
    const snapshot = parseJson(item.evidence_snapshot_json);
    const { question, answer } = snapshot.continuedBenefits ?? {};
    return {
      id: item.id, caseId: item.case_id, caseReference: item.reference,
      programCode: item.program_code, jurisdictionCode: item.jurisdiction_code,
      noticeId: item.notice_id, noticeRevisionId: item.notice_revision_id,
      noticeTitle: item.notice_title, noticeKind: item.notice_kind,
      appealDeadlineOn: item.appeal_deadline_on,
      dueDateChanges: dueDateChanges(db, agencyId, 'review_request', item.notice_revision_id),
      deadlineSource: item.deadline_source_json ? parseJson(item.deadline_source_json) : null,
      status: item.status, createdAt: item.created_at, updatedAt: item.updated_at,
      events, evidenceHash: item.evidence_hash,
      ...caseInputMarks(parseJson(item.notice_case_json).input),
      evidenceSnapshotReproducible: evidenceHash(snapshot) === item.evidence_hash,
      ...(snapshot.continuedBenefits
        ? { continuedBenefits: applicant ? { question, answer } : snapshot.continuedBenefits } : {}),
      ...(applicant ? {} : { personId: item.person_id, statement: item.statement,
        accessNeeds: item.access_needs, evidenceSnapshot: snapshot }),
      ...(applicant ? { statement: item.statement, accessNeeds: item.access_needs } : {}),
    };
  }
  function caseView(id, person = null, staffUser = null) {
    const row = person ? ownCase(id, person) : store.find(id);
    const notices = db.prepare(`SELECT id FROM program_case_notices
      WHERE agency_id=? AND case_id=? ORDER BY created_at DESC,rowid DESC`).all(agencyId, id)
      .map((item) => noticeView(item.id, Boolean(person), staffUser, person ? person.personId : row.person_id)).filter(Boolean);
    if (person) {
      for (const notice of notices) {
        const revisionId = notice.revisions[0].revisionId;
        notice.localReceiptAt = db.prepare(`SELECT viewed_at FROM program_case_notice_receipts
          WHERE agency_id=? AND case_id=? AND person_id=? AND notice_revision_id=?`)
          .get(agencyId, id, person.personId, revisionId)?.viewed_at ?? null;
      }
    }
    const appealRows = db.prepare(`SELECT id FROM program_case_appeals
      WHERE agency_id=? AND case_id=? ${person ? 'AND person_id=?' : ''}
      ORDER BY created_at DESC,rowid DESC`).all(...(person ? [agencyId, id, person.personId] : [agencyId, id]));
    const noticeSummary = person ? db.prepare(`SELECT
      COUNT(*) AS availableCount,
      SUM(CASE WHEN receipt.id IS NULL THEN 1 ELSE 0 END) AS unreadCount
      FROM program_case_notice_deliveries delivery
      LEFT JOIN program_case_notice_receipts receipt
        ON receipt.agency_id=delivery.agency_id
        AND receipt.person_id=delivery.person_id
        AND receipt.notice_revision_id=delivery.notice_revision_id
      WHERE delivery.agency_id=? AND delivery.case_id=? AND delivery.person_id=?
        AND delivery.channel='resident_account'`).get(agencyId, id, person.personId) : null;
    const decision = !person && row.decision_json ? parseJson(row.decision_json).decision : null;
    return {
      ...(['approve', 'deny'].includes(decision) ? { noticeChecklist:
        noticeChecklist(row.program_code, decision === 'approve' ? 'approval' : 'denial') } : {}),
      notices, appeals: appealRows.map((item) => appealView(item.id, Boolean(person))),
      ...(person ? { noticeSummary: { availableCount: noticeSummary.availableCount,
        unreadCount: noticeSummary.unreadCount ?? 0 } } : {}),
    };
  }
  function createNotice(id, body, user) {
    const actor = staff(user);
    const payload = noticePayload(body);
    const row = store.find(id);
    store.checkVersion(row, body.version);
    const decisionRecord = currentDecision(row);
    if (payload.kind !== (decisionRecord.decision.decision === 'approve' ? 'approval' : 'denial')) {
      invalid('Choose the notice type that matches the current human decision.');
    }
    let noticeId;
    withTransaction(db, () => {
      store.checkVersion(store.find(id), body.version);
      const active = currentDecision(store.find(id));
      noticeId = randomUUID();
      const at = now();
      db.prepare(`INSERT INTO program_case_notices(id,case_id,agency_id,current_revision,created_by,created_at)
        VALUES(?,?,?,1,?,?)`).run(noticeId, id, agencyId, actor, at);
      createRevision(noticeId, payload, actor, row, active, 1);
    });
    return noticeView(noticeId);
  }
  function reviseNotice(noticeId, body, user) {
    const actor = staff(user);
    const payload = noticePayload(body, true);
    const latest = revisionRow(noticeId, body.revision);
    if (latest.currentRevision !== latest.revision || latest.status !== 'rejected') {
      throw new AppError(409, 'program_notice_not_revisable', 'Only the latest rejected notice can be revised.');
    }
    const row = store.find(latest.case_id);
    store.checkVersion(row, body.version);
    const decisionRecord = currentDecision(row);
    if (payload.kind !== (decisionRecord.decision.decision === 'approve' ? 'approval' : 'denial')) {
      invalid('Choose the notice type that matches the current human decision.');
    }
    withTransaction(db, () => {
      const current = revisionRow(noticeId, body.revision);
      if (current.currentRevision !== current.revision || current.status !== 'rejected') {
        throw new AppError(409, 'program_notice_not_revisable', 'This notice changed. Reload it before revising.');
      }
      store.checkVersion(store.find(row.id), body.version);
      createRevision(noticeId, payload, actor, row, currentDecision(store.find(row.id)), current.revision + 1);
    });
    return noticeView(noticeId);
  }
  function submitNotice(noticeId, body, user) {
    const actor = staff(user);
    exactProgramInput(body, ['revision']);
    const revision = revisionRow(noticeId, body.revision);
    if (revision.currentRevision !== revision.revision || revision.status !== 'draft') {
      throw new AppError(409, 'program_notice_not_submittable', 'Only the current draft can be submitted for review.');
    }
    const { row } = requireCurrentSnapshot(revision);
    withTransaction(db, () => {
      const current = revisionRow(noticeId, body.revision);
      if (current.currentRevision !== current.revision || current.status !== 'draft') {
        throw new AppError(409, 'program_notice_not_submittable', 'This draft changed. Reload it before continuing.');
      }
      requireCurrentSnapshot(current);
      db.prepare(`UPDATE program_case_notice_revisions SET status='in_review'
        WHERE id=? AND agency_id=? AND status='draft'`).run(current.id, agencyId);
      noticeEvent(noticeId, current.id, actor, 'submitted_for_review', { revision: current.revision });
      audit(row, actor, 'program.notice_submitted_for_review', { noticeId, noticeRevisionId: current.id, revision: current.revision });
    });
    return noticeView(noticeId);
  }
  /** The parts the reviewer ticked, with the words they saw. A notice with an unticked part cannot be approved. */
  function checkedNoticeParts(row, revision, checkedParts) {
    const { parts } = checklistFor(row.program_code, revision);
    const ids = new Set(Array.isArray(checkedParts) ? checkedParts : []);
    const unchecked = parts.filter(({ id }) => !ids.has(id));
    if (unchecked.length) {
      throw new AppError(409, 'program_notice_parts_unchecked',
        `Check every required part before you approve this notice. Still to check: ${unchecked.map(({ label }) => label).join('; ')}.`);
    }
    if (ids.size !== parts.length) invalid('Tick only the parts listed for this notice.');
    return parts;
  }
  function reviewNotice(noticeId, body, user) {
    const actor = staff(user);
    exactProgramInput(body, ['revision', 'decision', 'note', 'checkedParts']);
    if (!['approve', 'reject'].includes(body.decision) || !text(body.note, 10, 1500)) {
      invalid('Choose approve or reject and provide a review note of 10–1,500 characters.');
    }
    const revision = revisionRow(noticeId, body.revision);
    if (revision.currentRevision !== revision.revision || revision.status !== 'in_review') {
      throw new AppError(409, 'program_notice_not_reviewable', 'Only the current submitted draft can be reviewed.');
    }
    if (revision.created_by === actor) {
      throw new AppError(403, 'program_notice_independent_review_required', 'A different authorized staff member must review this notice.');
    }
    const { row } = requireCurrentSnapshot(revision);
    const checked = body.decision === 'approve' ? checkedNoticeParts(row, revision, body.checkedParts) : null;
    const at = now();
    withTransaction(db, () => {
      const current = revisionRow(noticeId, body.revision);
      if (current.currentRevision !== current.revision || current.status !== 'in_review'
        || current.created_by === actor) {
        throw new AppError(409, 'program_notice_not_reviewable', 'This notice changed. Reload it before reviewing.');
      }
      requireCurrentSnapshot(current);
      db.prepare(`UPDATE program_case_notice_revisions
        SET status=?,reviewed_by=?,reviewed_at=?,review_note=?
        WHERE id=? AND agency_id=? AND status='in_review'`)
        .run(body.decision === 'approve' ? 'approved' : 'rejected', actor, at, body.note.trim(), current.id, agencyId);
      noticeEvent(noticeId, current.id, actor, body.decision === 'approve' ? 'approved' : 'rejected',
        { revision: current.revision, noteHash: evidenceHash(body.note.trim()), ...(checked ? { checkedParts: checked } : {}) });
      audit(row, actor, body.decision === 'approve' ? 'program.notice_approved' : 'program.notice_rejected',
        { noticeId, noticeRevisionId: current.id, revision: current.revision, snapshotHash: current.snapshot_hash,
          ...(checked ? { checkedParts: checked.map(({ id }) => id) } : {}),
          noteHash: evidenceHash(body.note.trim()) });
      if (body.decision === 'approve') {
        noticeDelivery.publishApprovedRevision(current, actor, row);
        emergencyOrders?.applyToCase(row.id);
      }
    });
    return noticeView(noticeId);
  }
  function recordLocalReceipt(caseId, noticeId, body, person) {
    exactProgramInput(body, ['revisionId']);
    const row = ownCase(caseId, person);
    const revision = db.prepare(`SELECT r.*,n.id AS noticeId FROM program_case_notice_revisions r
      JOIN program_case_notices n ON n.id=r.notice_id AND n.agency_id=r.agency_id
      WHERE r.agency_id=? AND r.case_id=? AND n.id=? AND r.id=? AND r.status='approved'`)
      .get(agencyId, caseId, noticeId, body.revisionId);
    if (!revision) throw new AppError(404, 'program_notice_not_found', 'That approved notice is unavailable.');
    if (!noticeDelivery.delivery(revision.id, person.personId)) {
      throw new AppError(404, 'program_notice_not_found', 'That notice is unavailable in this resident account.');
    }
    const at = now();
    withTransaction(db, () => {
      const inserted = db.prepare(`INSERT OR IGNORE INTO program_case_notice_receipts
        (id,notice_revision_id,notice_id,case_id,agency_id,person_id,viewed_at) VALUES(?,?,?,?,?,?,?)`)
        .run(randomUUID(), revision.id, noticeId, caseId, agencyId, person.personId, at);
      if (inserted.changes) {
        audit(row, `person:${person.personId}`, 'program.notice_viewed_in_workspace',
          { noticeId, noticeRevisionId: revision.id, deliveryEvidence: false });
      }
    });
    return { localReceipt: true, externalDeliveryEvidence: false, viewedAt: db.prepare(`SELECT viewed_at
      FROM program_case_notice_receipts WHERE agency_id=? AND person_id=? AND notice_revision_id=?`)
      .get(agencyId, person.personId, revision.id).viewed_at };
  }
  function createAppeal(caseId, noticeId, body, person) {
    exactProgramInput(body, ['revisionId', 'statement', 'accessNeeds', 'continueBenefits']);
    if (!text(body.revisionId, 36, 36) || !text(body.statement, 10, 5000)
      || (body.accessNeeds !== undefined && body.accessNeeds !== null && !text(body.accessNeeds, 0, 1500))) {
      invalid('Enter a statement of 10–5,000 characters and optional access needs of up to 1,500 characters.');
    }
    const row = ownCase(caseId, person);
    const notice = db.prepare(`SELECT r.* FROM program_case_notice_revisions r
      JOIN program_case_notices n ON n.id=r.notice_id AND n.agency_id=r.agency_id
      WHERE r.agency_id=? AND r.case_id=? AND n.id=? AND r.id=? AND r.status='approved'`)
      .get(agencyId, caseId, noticeId, body.revisionId);
    if (!notice) throw new AppError(404, 'program_notice_not_found', 'That approved notice is unavailable.');
    const continueBenefits = body.continueBenefits ?? null;
    const asked = hadBenefitsBefore(caseId, notice.decision_id)
      && continuedBenefitsQuestion(row.program_code, notice.kind) !== null;
    if (continueBenefits !== null && (!asked || !['yes', 'no'].includes(continueBenefits))) {
      invalid('Answer yes or no about continuing benefits, and only when this notice asks.');
    }
    const already = db.prepare(`SELECT id FROM program_case_appeals
      WHERE agency_id=? AND person_id=? AND notice_id=?`).get(agencyId, person.personId, noticeId);
    if (already) throw new AppError(409, 'program_appeal_already_filed', 'A request for review is already recorded for this notice.');
    const moved = dueDateChanges(db, agencyId, 'review_request', notice.id);
    const snapshot = {
      schemaVersion: 'program-appeal-evidence-snapshot-v1',
      agencyId, caseId, caseReference: row.reference,
      programCode: row.program_code, jurisdictionCode: row.jurisdiction_code,
      policyDate: row.policy_date, caseVersion: row.version,
      input: store.input(row), inputHash: evidenceHash(store.input(row)),
      noticeId, noticeRevisionId: notice.id, noticeSnapshotHash: notice.snapshot_hash,
      noticeCaseSnapshot: parseJson(notice.case_snapshot_json),
      deadline: notice.appeal_deadline_on ? {
        date: notice.appeal_deadline_on,
        source: notice.deadline_source_json ? parseJson(notice.deadline_source_json) : null,
        ...(moved.length ? { movedTo: moved.at(-1).newDueOn, movedBy: moved.map(({ order }) => order.id) } : {}),
      } : null,
      ...(asked ? { continuedBenefits: continuedBenefitsAnswer(row.program_code, notice.kind, continueBenefits) } : {}),
    };
    const snapshotHash = evidenceHash(snapshot);
    const id = randomUUID();
    const at = now();
    const actor = `person:${person.personId}`;
    withTransaction(db, () => {
      if (db.prepare(`SELECT id FROM program_case_appeals
        WHERE agency_id=? AND person_id=? AND notice_id=?`).get(agencyId, person.personId, noticeId)) {
        throw new AppError(409, 'program_appeal_already_filed', 'A request for review is already recorded for this notice.');
      }
      db.prepare(`INSERT INTO program_case_appeals
        (id,agency_id,case_id,notice_id,notice_revision_id,person_id,statement,access_needs,status,
         evidence_snapshot_json,evidence_hash,created_at,updated_at)
        VALUES(?,?,?,?,?,?,?,?, 'filed_in_workspace',?,?,?,?)`)
        .run(id, agencyId, caseId, noticeId, notice.id, person.personId, body.statement.trim(),
          body.accessNeeds?.trim() || null, JSON.stringify(snapshot), snapshotHash, at, at);
      appealEvent(id, actor, 'filed_in_workspace', { residentVisible: true,
        note: 'Your request was recorded for agency staff review. It has not been filed with a hearing authority.' });
      audit(row, actor, 'program.appeal_request_filed_in_workspace',
        { appealId: id, noticeId, noticeRevisionId: notice.id, evidenceHash: snapshotHash });
    });
    return appealView(id, true);
  }
  function reviewAppeal(id, body, user) {
    const actor = staff(user);
    exactProgramInput(body, ['action', 'note']);
    const appeal = db.prepare('SELECT * FROM program_case_appeals WHERE id=? AND agency_id=?').get(id, agencyId);
    if (!appeal) throw new AppError(404, 'program_appeal_not_found', 'That appeal request is unavailable.');
    const row = store.find(appeal.case_id);
    const actions = {
      start_review: { from: ['filed_in_workspace', 'information_received'], to: 'staff_review', visible: false },
      request_information: { from: ['staff_review'], to: 'information_requested', visible: true },
      prepare_handoff: { from: ['staff_review', 'information_received'], to: 'handoff_prepared', visible: false },
    };
    const action = actions[body.action];
    if (!action || !action.from.includes(appeal.status) || !text(body.note, 10, 2000)) {
      invalid('Choose an available review action and enter a note of 10–2,000 characters.');
    }
    const at = now();
    withTransaction(db, () => {
      const current = db.prepare('SELECT status FROM program_case_appeals WHERE id=? AND agency_id=?').get(id, agencyId);
      if (!current || !action.from.includes(current.status)) {
        throw new AppError(409, 'program_appeal_status_changed', 'This request changed. Reload the case before continuing.');
      }
      db.prepare('UPDATE program_case_appeals SET status=?,updated_at=? WHERE id=? AND agency_id=?')
        .run(action.to, at, id, agencyId);
      appealEvent(id, actor, body.action, { residentVisible: action.visible, note: body.note.trim() });
      audit(row, actor, `program.appeal_${body.action}`,
        { appealId: id, noticeId: appeal.notice_id, evidenceHash: appeal.evidence_hash,
          noteHash: evidenceHash(body.note.trim()) });
    });
    return appealView(id);
  }
  function respondToAppeal(id, body, person, caseId = null) {
    exactProgramInput(body, ['response']);
    if (!text(body.response, 10, 5000)) invalid('Enter a response of 10–5,000 characters.');
    const appeal = db.prepare(`SELECT * FROM program_case_appeals
      WHERE id=? AND agency_id=? AND person_id=?`).get(id, agencyId, person.personId);
    if (!appeal || (caseId !== null && appeal.case_id !== caseId)) {
      throw new AppError(404, 'program_appeal_not_found', 'That request is unavailable.');
    }
    if (appeal.status !== 'information_requested') {
      throw new AppError(409, 'program_appeal_response_not_requested', 'A response is not currently requested.');
    }
    const row = ownCase(appeal.case_id, person);
    const at = now();
    const actor = `person:${person.personId}`;
    withTransaction(db, () => {
      const current = db.prepare(`SELECT status FROM program_case_appeals
        WHERE id=? AND agency_id=? AND person_id=?`).get(id, agencyId, person.personId);
      if (current?.status !== 'information_requested') {
        throw new AppError(409, 'program_appeal_status_changed', 'This request changed. Reload before responding.');
      }
      db.prepare(`UPDATE program_case_appeals SET status='information_received',updated_at=?
        WHERE id=? AND agency_id=? AND person_id=?`).run(at, id, agencyId, person.personId);
      appealEvent(id, actor, 'information_received', { residentVisible: true, note: body.response.trim() });
      audit(row, actor, 'program.appeal_information_received',
        { appealId: id, noticeId: appeal.notice_id, responseHash: evidenceHash(body.response.trim()) });
    });
    return appealView(id, true);
  }
  function queue() {
    const scope = JSON.stringify(access?.currentCodes() ?? null);
    return { appeals: db.prepare(`SELECT a.id FROM program_case_appeals a
      JOIN program_cases c ON c.id=a.case_id AND c.agency_id=a.agency_id
      WHERE a.agency_id=? AND (?='null' OR UPPER(c.program_code) IN (SELECT value FROM json_each(?))) ORDER BY
      CASE a.status WHEN 'filed_in_workspace' THEN 0 WHEN 'information_received' THEN 1
        WHEN 'staff_review' THEN 2 WHEN 'information_requested' THEN 3 ELSE 4 END,
      a.created_at,a.rowid LIMIT 100`).all(agencyId, scope, scope).map((item) => appealView(item.id)) };
  }
  return {
    caseView, queue, createNotice, reviseNotice, submitNotice, reviewNotice,
    recordLocalReceipt, createAppeal, reviewAppeal, respondToAppeal,
  };
}
