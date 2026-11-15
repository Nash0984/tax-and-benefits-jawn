import { randomUUID } from 'node:crypto';
import { appendAudit } from '../audit/auditLog.js';
import { withTransaction } from '../database/openDatabase.js';
import { AppError } from '../errors.js';
import { SNAP_INCOME_CONSENT_VERSION } from '../income/incomeEvidence.js';

const CONSENT_MODES = new Set(['synthetic_payroll', 'uploaded_document']);

export function createApplicationConsentService({
  db, loadApplication, currentNotice, now, aiCallScope, restrictDocumentsOnWithdrawal = () => 0,
}) {
  function requireConsent(caseId, consentId, sourceMode, expectedProviderId = null, expectedModelId = null) {
    if (typeof consentId !== 'string' || !/^[0-9a-f-]{36}$/i.test(consentId)) {
      throw new AppError(409, 'income_consent_required', 'Agree to the SNAP income data notice before continuing.');
    }
    const consent = db.prepare(
      `SELECT id, source_mode, consent_version, consent_text, provider_id, provider_name, provider_model_id, accepted_at, revoked_at
       FROM income_consents WHERE id = ? AND case_id = ? AND program = 'SNAP'`,
    ).get(consentId, caseId);
    const caseRow = db.prepare('SELECT * FROM cases WHERE id=?').get(caseId);
    if (!consent || consent.revoked_at || consent.source_mode !== sourceMode
      || consent.consent_version !== SNAP_INCOME_CONSENT_VERSION
      || consent.provider_id !== expectedProviderId
      || consent.provider_model_id !== expectedModelId
      || !caseRow || consent.consent_text !== currentNotice(sourceMode, caseRow).text) {
      throw new AppError(409, 'income_consent_required', 'The SNAP income data notice is missing or no longer active. Review it again to continue.');
    }
    return consent;
  }

  function grantIncomeConsent(number, body) {
    if (!body || Object.keys(body).sort().join(',') !== 'accepted,noticeId,sourceMode'
      || body.accepted !== true || !CONSENT_MODES.has(body.sourceMode)
      || typeof body.noticeId !== 'string' || !/^[0-9a-f]{64}$/.test(body.noticeId)) {
      throw new AppError(400, 'invalid_income_consent', 'Accept the SNAP income notice and select the data source before continuing.');
    }
    return withTransaction(db, () => {
      const row = loadApplication(number);
      if (row.status !== 'awaiting_applicant') {
        const income = db.prepare('SELECT source FROM income_records WHERE case_id = ? ORDER BY id DESC LIMIT 1').get(row.id);
        const existingMode = income?.source === 'employer_record' ? 'synthetic_payroll' : 'uploaded_document';
        if (!income || body.sourceMode !== existingMode) throw new AppError(409, 'income_source_fixed', 'Renew consent for the income source already submitted.');
      }
      const acceptedAt = now();
      const consentId = randomUUID();
      const current = currentNotice(body.sourceMode, row);
      if (body.noticeId !== current.noticeId) {
        throw new AppError(409, 'income_notice_changed', 'The income processing notice changed. Review the updated provider notice before accepting.');
      }
      const { providerId, providerName, modelId, rulesProviderId, rulesModelId, text: notice } = current;
      db.prepare(
        `INSERT INTO income_consents
         (id, case_id, program, source_mode, consent_version, consent_text, provider_id, provider_name, provider_model_id, rules_provider_id, rules_model_id, accepted_at)
         VALUES (?, ?, 'SNAP', ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(consentId, row.id, body.sourceMode, SNAP_INCOME_CONSENT_VERSION, notice, providerId, providerName, modelId, rulesProviderId, rulesModelId, acceptedAt);
      appendAudit(db, {
        actor: 'applicant',
        event: 'income.consent_granted',
        caseId: row.id,
        at: acceptedAt,
        details: {
          summary: `Applicant accepted the SNAP income notice for ${body.sourceMode.replaceAll('_', ' ')}.`,
          program: 'SNAP',
          sourceMode: body.sourceMode,
          consentVersion: SNAP_INCOME_CONSENT_VERSION,
          providerId,
        },
      });
      return {
        consentId,
        program: 'SNAP',
        sourceMode: body.sourceMode,
        consentVersion: SNAP_INCOME_CONSENT_VERSION,
        consentText: notice,
        providerName,
        acceptedAt,
      };
    });
  }

  function revokeIncomeConsent(number, body) {
    if (!body || Object.keys(body).sort().join(',') !== 'consentId') {
      throw new AppError(400, 'invalid_income_consent', 'A valid consent record is required.');
    }
    return withTransaction(db, () => {
      const row = loadApplication(number);
      const revokedAt = now();
      const consent = db.prepare(
        `SELECT id, consent_version, source_mode FROM income_consents
         WHERE id = ? AND case_id = ? AND program = 'SNAP' AND revoked_at IS NULL`,
      ).get(body.consentId, row.id);
      if (!consent) throw new AppError(404, 'income_consent_not_found', 'That active SNAP consent record was not found.');
      db.prepare('UPDATE income_consents SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL').run(revokedAt, consent.id);
      const cancelledCalls = aiCallScope?.cancelCase(row.id) ?? 0;
      const restrictedDocuments = consent.source_mode === 'uploaded_document'
        ? restrictDocumentsOnWithdrawal(row.id, consent.id, revokedAt)
        : 0;
      appendAudit(db, {
        actor: 'applicant',
        event: 'income.consent_revoked',
        caseId: row.id,
        at: revokedAt,
        details: {
          summary: 'Applicant withdrew SNAP income-processing consent; later model calls must be blocked.',
          program: 'SNAP',
          consentVersion: consent.consent_version,
          cancelledCalls,
          restrictedDocuments,
        },
      });
      return { revoked: true, revokedAt, restrictedDocuments };
    });
  }

  return { requireConsent, grantIncomeConsent, revokeIncomeConsent };
}
