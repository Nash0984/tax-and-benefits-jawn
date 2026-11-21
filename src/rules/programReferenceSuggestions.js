import { randomUUID } from 'node:crypto';
import { appendAudit } from '../audit/auditLog.js';
import { withTransaction } from '../database/openDatabase.js';
import { AppError } from '../errors.js';

const validText = (value, min, max) => typeof value === 'string' && value.trim().length >= min
  && value.length <= max && !/[\u0000-\u0008\u000b-\u001f\u007f]/.test(value);

export function programReferenceSuggestions({ db, agencyId, clock }) {
  function submit({ reference, sourceCitation, suggestion, actor }) {
    if (!validText(sourceCitation, 5, 500) || !validText(suggestion, 10, 1500)) {
      throw new AppError(400, 'invalid_reference_suggestion', 'Enter the source citation and describe the proposed correction without including case or household details.');
    }
    const id = randomUUID();
    const submittedAt = clock().toISOString();
    withTransaction(db, () => {
      db.prepare(`INSERT INTO program_reference_suggestions
        (id,agency_id,reference_id,reference_hash,source_citation,suggestion,staff_id,submitted_at)
        VALUES (?,?,?,?,?,?,?,?)`)
        .run(id, agencyId, reference.id, reference.contentHash, sourceCitation.trim(), suggestion.trim(), actor, submittedAt);
      appendAudit(db, { actor, event: 'program.reference_correction_suggested', at: submittedAt,
        details: { suggestionId: id, referenceId: reference.id, referenceHash: reference.contentHash } });
    });
    return { id, submittedAt };
  }
  function list() {
    return db.prepare(`SELECT id, reference_id AS referenceId, source_citation AS sourceCitation,
      suggestion, submitted_at AS submittedAt FROM program_reference_suggestions
      WHERE agency_id=? AND reviewed_at IS NULL ORDER BY submitted_at DESC, id LIMIT 50`).all(agencyId);
  }
  function review(id, actor) {
    const reviewedAt = clock().toISOString();
    return withTransaction(db, () => {
      const updated = db.prepare(`UPDATE program_reference_suggestions SET reviewed_at=?, reviewer_id=?
        WHERE agency_id=? AND id=? AND reviewed_at IS NULL`).run(reviewedAt, actor, agencyId, id);
      if (!updated.changes) throw new AppError(409, 'reference_suggestion_unavailable', 'That suggestion is no longer awaiting review. Refresh the list.');
      appendAudit(db, { actor, event: 'program.reference_correction_reviewed', at: reviewedAt,
        details: { suggestionId: id } });
      return { id, reviewedAt };
    });
  }
  return { submit, list, review };
}
