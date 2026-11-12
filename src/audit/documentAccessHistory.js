import { AppError } from '../errors.js';

const LEGACY_STAFF = 'Agency operator (legacy record)';
const UNAVAILABLE_STAFF = 'Unavailable staff account';

// Return a deliberately small projection. Audit details and document metadata,
// including filenames, remain private to the audit store.
export function readDocumentAccessHistory(db, caseId) {
  if (!db.prepare('SELECT 1 FROM cases WHERE id = ?').get(caseId)) {
    throw new AppError(404, 'case_not_found', 'That case does not exist.');
  }

  const rows = db.prepare(`SELECT at, actor, details_json FROM audit_log
    WHERE case_id = ? AND event = 'document.read'
    ORDER BY seq DESC`).all(caseId);
  const accountById = db.prepare('SELECT display_name FROM staff_users WHERE id = ?');
  const documentForCase = db.prepare('SELECT 1 FROM documents WHERE id = ? AND case_id = ?');

  return {
    history: rows.flatMap((row) => {
      let details;
      try {
        details = JSON.parse(row.details_json);
      } catch {
        return [];
      }
      const documentId = details?.documentId;
      if (!Number.isSafeInteger(documentId) || documentId < 1 || !documentForCase.get(documentId, caseId)) {
        return [];
      }

      const actorMatch = /^staff:([1-9][0-9]*)$/.exec(row.actor);
      const staff = actorMatch
        ? accountById.get(Number(actorMatch[1]))?.display_name ?? UNAVAILABLE_STAFF
        : LEGACY_STAFF;
      return [{ at: row.at, documentId, staff }];
    }),
  };
}
