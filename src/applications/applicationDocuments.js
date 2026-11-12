import { appendAudit } from '../audit/auditLog.js';
import { withTransaction } from '../database/openDatabase.js';
import { detectDocumentType, MAXIMUM_DOCUMENT_BYTES } from '../documents/documentStore.js';
import { AppError } from '../errors.js';

const MAXIMUM_DOCUMENTS = 10;

function cleanFileName(name) {
  const text = String(name ?? '')
    // Removes control characters, backslashes, slashes and quotes. Accepts "pay stub.png", turns "../a\\b.pdf" into "..ab.pdf".
    // eslint-disable-next-line no-control-regex -- the control characters are the point
    .replace(/[\u0000-\u001f\u007f\\/"]/g, '')
    .trim()
    .slice(0, 120);
  return text === '' ? 'pay-stub' : text;
}

export function createApplicationDocumentService({
  db, loadApplication, requireAwaiting, requireConsent, extractionDisclosure, documentStore, now,
}) {
  function saveDocument(number, buffer, originalName, consentId) {
    const row = loadApplication(number);
    requireAwaiting(row);
    const disclosure = extractionDisclosure();
    requireConsent(row.id, consentId, 'uploaded_document', disclosure.providerId, disclosure.modelId);
    if (buffer.length === 0) throw new AppError(400, 'empty_file', 'That file is empty.');
    if (buffer.length > MAXIMUM_DOCUMENT_BYTES) throw new AppError(413, 'file_too_large', 'Files can be up to 10 MB.');
    const type = detectDocumentType(buffer);
    if (!type) throw new AppError(415, 'file_type_not_allowed', 'Add a photo (JPG or PNG) or a PDF.');
    const count = db.prepare('SELECT COUNT(*) AS n FROM documents WHERE case_id = ?').get(row.id).n;
    if (count >= MAXIMUM_DOCUMENTS) throw new AppError(409, 'too_many_files', 'You can add up to 10 files.');
    const stored = documentStore.save(buffer, type.extension);
    return withTransaction(db, () => {
      const name = cleanFileName(originalName);
      const uploadedAt = now();
      db.prepare(
        `INSERT INTO documents (case_id, original_name, content_type, size_bytes, sha256, stored_name, uploaded_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      ).run(row.id, name, type.contentType, buffer.length, stored.sha256, stored.storedName, uploadedAt);
      appendAudit(db, {
        actor: 'applicant',
        event: 'document.added',
        caseId: row.id,
        at: uploadedAt,
        details: { summary: `Added ${name} (${type.contentType}, ${buffer.length} bytes).`, sha256: stored.sha256 },
      });
      return { name, contentType: type.contentType, sizeBytes: buffer.length };
    });
  }

  function listDocuments(number) {
    const row = loadApplication(number);
    return db
      .prepare('SELECT original_name, content_type, size_bytes FROM documents WHERE case_id = ? ORDER BY id')
      .all(row.id)
      .map((document) => ({ name: document.original_name, contentType: document.content_type, sizeBytes: document.size_bytes }));
  }

  return { saveDocument, listDocuments };
}
