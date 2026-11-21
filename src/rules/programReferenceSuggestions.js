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
  function reportCoverageGap({ coverageGap, actor }) {
    const id = randomUUID();
    const submittedAt = clock().toISOString();
    const { program, key, layer, jurisdiction, basis, policyDate } = coverageGap;
    withTransaction(db, () => {
      db.prepare(`INSERT INTO program_reference_coverage_gap_reports
        (id,agency_id,program,parameter,layer,jurisdiction,basis,policy_date,staff_id,submitted_at)
        VALUES (?,?,?,?,?,?,?,?,?,?)`).run(id, agencyId, program, key, layer, jurisdiction, basis, policyDate, actor, submittedAt);
      appendAudit(db, { actor, event: 'program.reference_coverage_gap_reported', at: submittedAt,
        details: { suggestionId: id, coverageGap } });
    });
    return { id, submittedAt };
  }
  function listCoverageGapsForSubmitter(actor) {
    return db.prepare(`SELECT id, submitted_at AS submittedAt, reviewed_at AS reviewedAt,
      program, parameter, layer, jurisdiction, basis, policy_date AS policyDate
      FROM program_reference_coverage_gap_reports
      WHERE agency_id=? AND staff_id=?
      ORDER BY submitted_at DESC, id`).all(agencyId, actor)
      .map(({ id, submittedAt, reviewedAt, program, parameter, layer, jurisdiction, basis, policyDate }) =>
        ({ id, submittedAt, reviewedAt, coverageGap: { program, key: parameter, layer, jurisdiction, basis, policyDate } }));
  }
  function list() {
    return db.prepare(`SELECT id, submitted_at AS submittedAt, reference_id AS referenceId,
      source_citation AS sourceCitation, suggestion, NULL AS program, NULL AS parameter,
      NULL AS layer, NULL AS jurisdiction, NULL AS basis, NULL AS policyDate
      FROM program_reference_suggestions WHERE agency_id=? AND reviewed_at IS NULL
      UNION ALL
      SELECT id, submitted_at, NULL, NULL, NULL, program, parameter, layer, jurisdiction, basis, policy_date
      FROM program_reference_coverage_gap_reports WHERE agency_id=? AND reviewed_at IS NULL
      ORDER BY submittedAt DESC, id LIMIT 50`).all(agencyId, agencyId)
      .map(({ id, submittedAt, referenceId, sourceCitation, suggestion, program, parameter, layer, jurisdiction, basis, policyDate }) =>
        program === null ? { id, submittedAt, referenceId, sourceCitation, suggestion }
          : { id, submittedAt, coverageGap: { program, key: parameter, layer, jurisdiction, basis, policyDate } });
  }
  function review(id, actor) {
    const reviewedAt = clock().toISOString();
    return withTransaction(db, () => {
      const updated = db.prepare(`UPDATE program_reference_suggestions SET reviewed_at=?, reviewer_id=?
        WHERE agency_id=? AND id=? AND reviewed_at IS NULL`).run(reviewedAt, actor, agencyId, id);
      const gap = !updated.changes && db.prepare(`UPDATE program_reference_coverage_gap_reports SET reviewed_at=?, reviewer_id=?
        WHERE agency_id=? AND id=? AND reviewed_at IS NULL`).run(reviewedAt, actor, agencyId, id).changes;
      if (!updated.changes && !gap) throw new AppError(409, 'reference_suggestion_unavailable', 'That report is no longer awaiting review. Refresh the list.');
      appendAudit(db, { actor, event: gap ? 'program.reference_coverage_gap_reviewed' : 'program.reference_correction_reviewed', at: reviewedAt,
        details: { suggestionId: id } });
      return { id, reviewedAt };
    });
  }
  return { submit, reportCoverageGap, listCoverageGapsForSubmitter, list, review };
}
