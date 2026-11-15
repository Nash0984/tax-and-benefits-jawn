import { appendAudit } from '../audit/auditLog.js';
import { withTransaction } from '../database/openDatabase.js';
import { detectDocumentType, MAXIMUM_DOCUMENT_BYTES } from '../documents/documentStore.js';
import { AppError } from '../errors.js';
import {
  isRegisteredSyntheticApplicantCase,
  syntheticFixtureCleanupAllowed,
  syntheticFixtureExpiry,
  validateSyntheticUploadCleanupLifetime,
} from './syntheticUploadCleanup.js';

const MAXIMUM_DOCUMENTS = 10;
const SNAP = 'SNAP';

export function documentExpiry(uploadedAt, retentionMonths) {
  const [year, month] = uploadedAt.slice(0, 7).split('-').map(Number);
  return new Date(Date.UTC(year, month - 1 + retentionMonths + 1, 1)).toISOString();
}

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
  incomePolicyForDate, documentRetentionPolicyForDate, jurisdictionCode, agencyId,
  environment = null, syntheticUploadCleanupMs,
}) {
  function policyForRetention(at = now(), program = SNAP, caseRow = null) {
    const date = at.slice(0, 10);
    const explicitPolicy = documentRetentionPolicyForDate?.(program, date, jurisdictionCode) ?? null;
    let policy = explicitPolicy?.documentRetention ? explicitPolicy : null;
    if (policy === null && program === SNAP) {
      const incomePolicy = incomePolicyForDate(date);
      policy = incomePolicy?.documentRetention ? incomePolicy : null;
    }
    if (policy !== null) {
      const retention = policy.documentRetention;
      if (!retention || policy.program !== program || policy.jurisdictionCode !== jurisdictionCode) {
        throw new AppError(409, 'document_retention_policy_required',
          `The agency must activate a reviewed ${program} retention rule for this jurisdiction before documents can be uploaded.`);
      }
      if (retention.retentionStart && retention.retentionStart !== 'upload_month') {
        throw new AppError(409, 'document_retention_trigger_unsupported',
          `This upload flow cannot apply the ${program} retention rule’s start event. Uploads remain disabled.`);
      }
      return { policy, retention, kind: 'legal_policy' };
    }
    const fixtureAllowed = program === SNAP && syntheticUploadCleanupMs !== undefined
      && syntheticFixtureCleanupAllowed({ db, agencyId, caseRow, environment });
    if (fixtureAllowed) {
      return { policy: null, retention: null, kind: 'synthetic_fixture_cleanup',
        lifetimeMs: validateSyntheticUploadCleanupLifetime(syntheticUploadCleanupMs) };
    }
    throw new AppError(409, 'document_retention_policy_required',
      `The agency must activate a reviewed ${program} retention rule for this jurisdiction before documents can be uploaded.`);
  }

  function retentionDescription(caseRow, at = now()) {
    try {
      const resolved = policyForRetention(at, SNAP, caseRow);
      return resolved.kind === 'synthetic_fixture_cleanup'
        ? { kind: resolved.kind, lifetimeMs: resolved.lifetimeMs }
        : { kind: resolved.kind, policyId: resolved.policy.id, jurisdictionCode: resolved.policy.jurisdictionCode,
          retentionMonths: resolved.retention.retentionMonths, retentionStart: resolved.retention.retentionStart ?? 'upload_month' };
    } catch (error) {
      if (['document_retention_policy_required', 'document_retention_trigger_unsupported'].includes(error.code)) {
        return { kind: 'unavailable' };
      }
      throw error;
    }
  }

  function backfillUnscheduledDocuments() {
    const rows = db.prepare(`SELECT id, case_id, uploaded_at FROM documents
      WHERE program=? AND retention_expires_at IS NULL ORDER BY id`).all(SNAP);
    if (rows.length === 0) return;
    for (const row of rows) {
      let active;
      try {
        active = policyForRetention(row.uploaded_at, SNAP);
      } catch (error) {
        if (error.code === 'document_retention_policy_required') continue;
        throw error;
      }
      const expiresAt = documentExpiry(row.uploaded_at, active.retention.retentionMonths);
      withTransaction(db, () => {
        const result = db.prepare(`UPDATE documents SET program=?, jurisdiction_code=?, retention_policy_id=?,
          retention_expires_at=? WHERE id=? AND retention_expires_at IS NULL`)
          .run(SNAP, jurisdictionCode, active.policy.id, expiresAt, row.id);
        if (result.changes > 0) {
          appendAudit(db, {
            actor: 'document-retention-service',
            event: 'document.retention_policy_applied',
            caseId: row.case_id,
            at: now(),
            details: { documentId: row.id, policyId: active.policy.id, jurisdictionCode, expiresAt, migrated: true },
          });
        }
      });
    }
  }

  function restrictPreviouslyRevokedDocuments() {
    const rows = db.prepare(`SELECT d.id, d.case_id, d.retention_policy_id, c.revoked_at
      FROM documents d JOIN income_consents c ON c.id=d.consent_id
      WHERE c.revoked_at IS NOT NULL AND d.access_blocked_at IS NULL ORDER BY d.id`).all();
    for (const row of rows) {
      withTransaction(db, () => {
        const result = db.prepare('UPDATE documents SET access_blocked_at=? WHERE id=? AND access_blocked_at IS NULL')
          .run(row.revoked_at, row.id);
        if (result.changes > 0) {
          appendAudit(db, {
            actor: 'document-retention-service',
            event: 'document.access_restricted_after_withdrawal',
            caseId: row.case_id,
            at: row.revoked_at,
            details: { documentId: row.id, policyId: row.retention_policy_id, migrated: true },
          });
        }
      });
    }
  }

  function expireDocuments() {
    restrictPreviouslyRevokedDocuments();
    backfillUnscheduledDocuments();
    const at = now();
    const expired = db.prepare(`SELECT id, case_id, stored_name, retention_policy_id, retention_expires_at
      FROM documents WHERE retention_expires_at IS NOT NULL AND retention_expires_at <= ? ORDER BY id`).all(at);
    let deleted = 0;
    for (const row of expired) {
      try {
        documentStore.delete(row.stored_name);
      } catch {
        const fixtureCleanup = row.retention_policy_id === null
          && isRegisteredSyntheticApplicantCase(db, agencyId, db.prepare('SELECT * FROM cases WHERE id=?').get(row.case_id));
        withTransaction(db, () => {
          appendAudit(db, {
            actor: 'document-retention-service',
            event: fixtureCleanup ? 'document.synthetic_fixture_cleanup_failed' : 'document.retention_deletion_failed',
            caseId: row.case_id,
            at,
            details: { documentId: row.id, policyId: row.retention_policy_id,
              ...(fixtureCleanup ? { cleanupType: 'synthetic_fixture_operational', cleanupExpiresAt: row.retention_expires_at } : {}),
              reason: 'file_storage_unavailable' },
          });
        });
        continue;
      }
      withTransaction(db, () => {
        const result = db.prepare(`DELETE FROM documents
          WHERE id=? AND retention_expires_at IS NOT NULL AND retention_expires_at <= ?`).run(row.id, at);
        if (result.changes > 0) {
          const fixtureCleanup = row.retention_policy_id === null
            && isRegisteredSyntheticApplicantCase(db, agencyId, db.prepare('SELECT * FROM cases WHERE id=?').get(row.case_id));
          appendAudit(db, {
            actor: 'document-retention-service',
            event: fixtureCleanup ? 'document.synthetic_fixture_cleanup_completed' : 'document.retention_deleted',
            caseId: row.case_id,
            at,
            details: { documentId: row.id, policyId: row.retention_policy_id,
              ...(fixtureCleanup ? { cleanupType: 'synthetic_fixture_operational', cleanupExpiresAt: row.retention_expires_at } : {}),
              reason: fixtureCleanup ? 'synthetic_fixture_cleanup_expired' : 'retention_expired' },
          });
          deleted += 1;
        }
      });
    }
    return { examined: expired.length, deleted };
  }

  function restrictDocumentsOnWithdrawal(caseId, consentId, revokedAt) {
    const documents = db.prepare(`SELECT id, retention_policy_id FROM documents
      WHERE case_id=? AND consent_id=? AND access_blocked_at IS NULL`).all(caseId, consentId);
    for (const document of documents) {
      db.prepare('UPDATE documents SET access_blocked_at=? WHERE id=? AND access_blocked_at IS NULL')
        .run(revokedAt, document.id);
      appendAudit(db, {
        actor: 'document-retention-service',
        event: 'document.access_restricted_after_withdrawal',
        caseId,
        at: revokedAt,
        details: { documentId: document.id, policyId: document.retention_policy_id },
      });
    }
    return documents.length;
  }

  function saveDocument(number, buffer, originalName, consentId) {
    expireDocuments();
    const row = loadApplication(number);
    requireAwaiting(row);
    const disclosure = extractionDisclosure();
    requireConsent(row.id, consentId, 'uploaded_document', disclosure.providerId, disclosure.modelId);
    const retentionPlan = policyForRetention(now(), SNAP, row);
    if (buffer.length === 0) throw new AppError(400, 'empty_file', 'That file is empty.');
    if (buffer.length > MAXIMUM_DOCUMENT_BYTES) throw new AppError(413, 'file_too_large', 'Files can be up to 10 MB.');
    const type = detectDocumentType(buffer);
    if (!type) throw new AppError(415, 'file_type_not_allowed', 'Add a photo (JPG or PNG) or a PDF.');
    const count = db.prepare('SELECT COUNT(*) AS n FROM documents WHERE case_id = ? AND program=?')
      .get(row.id, SNAP).n;
    if (count >= MAXIMUM_DOCUMENTS) throw new AppError(409, 'too_many_files', 'You can add up to 10 files.');
    const stored = documentStore.save(buffer, type.extension);
    return withTransaction(db, () => {
      const name = cleanFileName(originalName);
      const uploadedAt = now();
      const retentionExpiresAt = retentionPlan.kind === 'synthetic_fixture_cleanup'
        ? syntheticFixtureExpiry(uploadedAt, retentionPlan.lifetimeMs)
        : documentExpiry(uploadedAt, retentionPlan.retention.retentionMonths);
      db.prepare(
        `INSERT INTO documents
          (case_id, original_name, content_type, size_bytes, sha256, stored_name, uploaded_at,
           program, jurisdiction_code, consent_id, retention_policy_id, retention_expires_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(row.id, name, type.contentType, buffer.length, stored.sha256, stored.storedName, uploadedAt,
        SNAP, jurisdictionCode, consentId, retentionPlan.policy?.id ?? null, retentionExpiresAt);
      appendAudit(db, {
        actor: 'applicant',
        event: retentionPlan.kind === 'synthetic_fixture_cleanup' ? 'document.synthetic_fixture_cleanup_scheduled' : 'document.added',
        caseId: row.id,
        at: uploadedAt,
        details: {
          summary: retentionPlan.kind === 'synthetic_fixture_cleanup'
            ? 'Applicant uploaded a SNAP document for a registered synthetic development case; operational fixture cleanup is scheduled, not legal retention.'
            : 'Applicant uploaded a SNAP income document.',
          documentId: db.prepare('SELECT last_insert_rowid() AS id').get().id,
          retentionPolicyId: retentionPlan.policy?.id ?? null,
          retentionExpiresAt,
          ...(retentionPlan.kind === 'synthetic_fixture_cleanup'
            ? { cleanupType: 'synthetic_fixture_operational', cleanupLifetimeMs: retentionPlan.lifetimeMs, legalRetentionPolicy: false }
            : {}),
        },
      });
      return {
        name,
        contentType: type.contentType,
        sizeBytes: buffer.length,
        retentionExpiresAt,
        retentionKind: retentionPlan.kind,
      };
    });
  }

  function listDocuments(number) {
    expireDocuments();
    const row = loadApplication(number);
    return db
      .prepare(`SELECT original_name, content_type, size_bytes, retention_expires_at FROM documents
        WHERE case_id=? AND program=? AND access_blocked_at IS NULL AND retention_expires_at > ?
          AND NOT EXISTS (SELECT 1 FROM income_consents c WHERE c.id=documents.consent_id AND c.revoked_at IS NOT NULL)
        ORDER BY id`)
      .all(row.id, SNAP, now())
      .map((document) => ({
        name: document.original_name,
        contentType: document.content_type,
        sizeBytes: document.size_bytes,
        retentionExpiresAt: document.retention_expires_at,
      }));
  }

  function readDocument(id, user) {
    expireDocuments();
    const document = db.prepare(`SELECT id, case_id, original_name, content_type, stored_name
      FROM documents WHERE id=? AND access_blocked_at IS NULL AND retention_expires_at > ?
        AND program=?
        AND NOT EXISTS (SELECT 1 FROM income_consents c WHERE c.id=documents.consent_id AND c.revoked_at IS NOT NULL)`)
      .get(id, now(), SNAP);
    if (!document) throw new AppError(404, 'document_not_found', 'That document does not exist.');
    const raw = documentStore.read(document.stored_name);
    appendAudit(db, {
      actor: `staff:${user.id}`,
      event: 'document.read',
      caseId: document.case_id,
      details: { documentId: document.id },
    });
    return { ...document, raw };
  }

  return { saveDocument, listDocuments, expireDocuments, restrictDocumentsOnWithdrawal, readDocument, retentionDescription };
}
