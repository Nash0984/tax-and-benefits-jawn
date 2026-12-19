import { randomUUID } from 'node:crypto';
import { AppError } from '../errors.js';
import { appendAudit } from '../audit/auditLog.js';
import { withTransaction } from '../database/openDatabase.js';

const GUIDANCE_KINDS = ['script', 'reference_article'];
const GUIDANCE_FIELDS = ['kind', 'title', 'jurisdiction', 'sourceTitle', 'sourceUrl', 'reviewedOn', 'content'];
const NEW_GUIDANCE_FIELDS = [...GUIDANCE_FIELDS, 'replacesGuidanceId'];
const GUIDANCE_PRIVACY_PATTERNS = [
  /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i,
  /(?:\+?1[\s.-]?)?(?:\(?\d{3}\)?[\s.-]?)\d{3}[\s.-]?\d{4}/,
  /\b\d{3}-\d{2}-\d{4}\b/,
  /\b(?:case|application|client|account)\s*(?:number|no\.?|#|id)\s*(?:[:#-]\s*)?[A-Z0-9-]{3,}\b/i,
  /\b(?:date of birth|social security number|ssn|dob)\b/i,
  /\b(?:caller|client|applicant|customer)\s*:\s/i,
  /\b(?:caller|client|applicant|customer)\b.{0,60}\b(?:said|reported|stated|told|shared|disclosed)\b/i,
  /\b(?:transcript|call recording|recorded call)\b/i,
];

const fail = (status, code, message) => { throw new AppError(status, code, message); };

function fields(input, allowed) {
  if (!input || typeof input !== 'object' || Array.isArray(input)
    || Object.keys(input).some((key) => !allowed.includes(key))) {
    fail(400, 'invalid_support_input', 'Use only supported practice fields. Never enter contact details, case information, or credentials.');
  }
}

function choice(value, values) {
  if (!values.includes(value)) fail(400, 'invalid_support_choice', 'Choose a supported option.');
  return value;
}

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
  if ([title, jurisdiction, sourceTitle, content]
    .some((value) => GUIDANCE_PRIVACY_PATTERNS.some((pattern) => pattern.test(value)))) {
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

function reviewDueDate(reviewedOn, intervalDays) {
  const due = new Date(`${reviewedOn}T00:00:00.000Z`);
  due.setUTCDate(due.getUTCDate() + intervalDays);
  return due.toISOString().slice(0, 10);
}

export function createSupportGuidanceService({ db, agencyId, clock, now, policy, permitted, admin }) {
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

  return { listGuidance, createGuidance, reviseGuidance, reviewGuidance, withdrawGuidance };
}
