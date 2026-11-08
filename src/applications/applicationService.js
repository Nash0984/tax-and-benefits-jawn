import { appendAudit } from '../audit/auditLog.js';
import { withTransaction } from '../database/openDatabase.js';
import { detectDocumentType, MAXIMUM_DOCUMENT_BYTES } from '../documents/documentStore.js';
import { AppError } from '../errors.js';

const APPLICANT = 'applicant';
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

export function createApplicationService({ db, employerRecords, documentStore, clock = () => new Date() }) {
  const now = () => clock().toISOString();

  function loadApplication(number) {
    if (!/^[0-9]{3,12}$/.test(String(number))) throw new AppError(400, 'invalid_value', 'An application number is 3 to 12 digits.');
    const row = db.prepare('SELECT * FROM cases WHERE application_number = ?').get(String(number));
    if (!row) throw new AppError(404, 'application_not_found', 'We could not find that application number.');
    return row;
  }

  function getApplication(number) {
    const row = loadApplication(number);
    return { applicationNumber: row.application_number, awaitingIncome: row.status === 'awaiting_applicant' };
  }

  function requireAwaiting(row) {
    if (row.status !== 'awaiting_applicant') {
      throw new AppError(409, 'already_sent', 'Your income was already sent for this application.');
    }
  }

  function lookupEmployerRecord(number) {
    const row = loadApplication(number);
    requireAwaiting(row);
    const record = employerRecords.find(row.application_number);
    return record ? { found: true, employerName: record.employerName, monthlyPay: record.monthlyPay } : { found: false };
  }

  function saveDocument(number, buffer, originalName) {
    const row = loadApplication(number);
    requireAwaiting(row);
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
        actor: APPLICANT,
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

  function submitIncome(number, body) {
    return withTransaction(db, () => {
      const row = loadApplication(number);
      requireAwaiting(row);
      const submittedAt = now();
      if (body.method === 'employer_record') {
        const record = employerRecords.find(row.application_number);
        if (!record) throw new AppError(409, 'no_employer_record', 'We could not find a pay record. Upload your pay stubs instead.');
        db.prepare(
          `INSERT INTO income_records (case_id, source, employer_name, found_monthly, submitted_at, confirmed_by, confirmed_at)
           VALUES (?, 'employer_record', ?, ?, ?, 'employer record', ?)`,
        ).run(row.id, record.employerName, record.monthlyPay, submittedAt, submittedAt);
        db.prepare("UPDATE cases SET status = 'ready' WHERE id = ?").run(row.id);
        appendAudit(db, {
          actor: APPLICANT,
          event: 'income.submitted',
          caseId: row.id,
          at: submittedAt,
          details: { summary: `Applicant sent income from an employer record: $${record.monthlyPay.toLocaleString('en-US')} per month.`, source: 'employer_record' },
        });
      } else if (body.method === 'pay_statement') {
        const count = db.prepare('SELECT COUNT(*) AS n FROM documents WHERE case_id = ?').get(row.id).n;
        if (count === 0) throw new AppError(409, 'no_documents', 'Add at least one pay stub to continue.');
        db.prepare(
          `INSERT INTO income_records (case_id, source, submitted_at) VALUES (?, 'pay_statement', ?)`,
        ).run(row.id, submittedAt);
        db.prepare("UPDATE cases SET status = 'needs_confirmation' WHERE id = ?").run(row.id);
        appendAudit(db, {
          actor: APPLICANT,
          event: 'income.submitted',
          caseId: row.id,
          at: submittedAt,
          details: { summary: `Applicant sent ${count} pay stub${count === 1 ? '' : 's'} for a caseworker to read.`, source: 'pay_statement' },
        });
      } else {
        throw new AppError(400, 'invalid_value', 'Choose employer_record or pay_statement.');
      }
      return { applicationNumber: row.application_number, sent: true };
    });
  }

  return { getApplication, lookupEmployerRecord, saveDocument, listDocuments, submitIncome };
}
