import { createHash, randomUUID } from 'node:crypto';
import { appendAudit } from '../audit/auditLog.js';
import { withTransaction } from '../database/openDatabase.js';
import { detectDocumentType, MAXIMUM_DOCUMENT_BYTES } from '../documents/documentStore.js';
import { AppError } from '../errors.js';
import { EXTRACTION_INSTRUCTIONS, INCOME_EXTRACTION_PROMPT_VERSION } from '../ai/incomeExtraction.js';
import {
  snapIncomeConsentText,
  SNAP_INCOME_CONSENT_VERSION,
} from '../income/incomeEvidence.js';

const APPLICANT = 'applicant';
const MAXIMUM_DOCUMENTS = 10;
const CONSENT_MODES = new Set(['synthetic_payroll', 'uploaded_document']);

function cleanFileName(name) {
  const text = String(name ?? '')
    // Removes control characters, backslashes, slashes and quotes. Accepts "pay stub.png", turns "../a\\b.pdf" into "..ab.pdf".
    // eslint-disable-next-line no-control-regex -- the control characters are the point
    .replace(/[\u0000-\u001f\u007f\\/"]/g, '')
    .trim()
    .slice(0, 120);
  return text === '' ? 'pay-stub' : text;
}

export function createApplicationService({ db, agencyId, incomeSourceRegistry, incomeExtractionService, rulesEngine, aiCallScope, documentStore, clock = () => new Date() }) {
  const now = () => clock().toISOString();
  const extractionDisclosure = () => incomeExtractionService?.getDisclosure()
    ?? { active: false, providerId: null, providerName: null, modelId: null };
  const currentNotice = (sourceMode) => {
    const disclosure = sourceMode === 'uploaded_document' ? extractionDisclosure() : null;
    const providerId = disclosure?.active ? disclosure.providerId : null;
    const providerName = disclosure?.active ? disclosure.providerName : null;
    const modelId = disclosure?.active ? disclosure.modelId : null;
    const rulesDisclosure = rulesEngine.getLlmDisclosure();
    const text = `${snapIncomeConsentText(sourceMode, providerName)} ${rulesDisclosure.enabled
      ? `Rules assistance uses ${rulesDisclosure.providerName ?? rulesDisclosure.providerId} (model ${rulesDisclosure.modelId}) to review minimized synthetic financial facts and rule traces. AI cannot change rules or make final decisions.`
      : 'LLM rules assistance is off for this agency. Z3 rules checks still run.'}`;
    const noticeId = createHash('sha256').update(JSON.stringify({
      version: SNAP_INCOME_CONSENT_VERSION, sourceMode, providerId, modelId, text,
    })).digest('hex');
    return { text, noticeId, providerId, providerName, modelId,
      rulesProviderId: rulesDisclosure.providerId, rulesModelId: rulesDisclosure.modelId };
  };

  function loadApplication(number) {
    if (!/^[0-9]{3,12}$/.test(String(number))) throw new AppError(400, 'invalid_value', 'An application number is 3 to 12 digits.');
    const row = db.prepare('SELECT * FROM cases WHERE application_number = ?').get(String(number));
    if (!row) throw new AppError(404, 'application_not_found', 'We could not find that application number.');
    return row;
  }

  function getApplication(number) {
    const row = loadApplication(number);
    const payrollNotice = currentNotice('synthetic_payroll');
    const documentNotice = currentNotice('uploaded_document');
    const latestConsent = db.prepare('SELECT id, source_mode, revoked_at, consent_text FROM income_consents WHERE case_id = ? ORDER BY accepted_at DESC, rowid DESC LIMIT 1').get(row.id);
    const income = db.prepare('SELECT source FROM income_records WHERE case_id = ? ORDER BY id DESC LIMIT 1').get(row.id);
    return {
      applicationNumber: row.application_number,
      program: 'SNAP',
      awaitingIncome: row.status === 'awaiting_applicant',
      incomeConsentVersion: SNAP_INCOME_CONSENT_VERSION,
      incomeConsentNotices: {
        synthetic_payroll: payrollNotice.text,
        uploaded_document: documentNotice.text,
      },
      incomeSourceMode: income ? income.source === 'employer_record' ? 'synthetic_payroll' : 'uploaded_document' : null,
      latestIncomeConsent: latestConsent ? { id: latestConsent.id, sourceMode: latestConsent.source_mode,
        revoked: latestConsent.revoked_at !== null,
        current: latestConsent.consent_text === currentNotice(latestConsent.source_mode).text } : null,
      incomeConsentNoticeIds: {
        synthetic_payroll: payrollNotice.noticeId,
        uploaded_document: documentNotice.noticeId,
      },
    };
  }

  function requireAwaiting(row) {
    if (row.status !== 'awaiting_applicant') {
      throw new AppError(409, 'already_sent', 'Your income was already sent for this application.');
    }
  }

  function requireConsent(caseId, consentId, sourceMode, expectedProviderId = null, expectedModelId = null) {
    if (typeof consentId !== 'string' || !/^[0-9a-f-]{36}$/i.test(consentId)) {
      throw new AppError(409, 'income_consent_required', 'Agree to the SNAP income data notice before continuing.');
    }
    const consent = db.prepare(
      `SELECT id, source_mode, consent_version, consent_text, provider_id, provider_name, provider_model_id, accepted_at, revoked_at
       FROM income_consents WHERE id = ? AND case_id = ? AND program = 'SNAP'`,
    ).get(consentId, caseId);
    if (!consent || consent.revoked_at || consent.source_mode !== sourceMode
      || consent.consent_version !== SNAP_INCOME_CONSENT_VERSION
      || consent.provider_id !== expectedProviderId
      || consent.provider_model_id !== expectedModelId
      || consent.consent_text !== currentNotice(sourceMode).text) {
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
      const current = currentNotice(body.sourceMode);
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
        actor: APPLICANT,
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
        `SELECT id, consent_version FROM income_consents
         WHERE id = ? AND case_id = ? AND program = 'SNAP' AND revoked_at IS NULL`,
      ).get(body.consentId, row.id);
      if (!consent) throw new AppError(404, 'income_consent_not_found', 'That active SNAP consent record was not found.');
      db.prepare('UPDATE income_consents SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL').run(revokedAt, consent.id);
      const cancelledCalls = aiCallScope?.cancelCase(row.id) ?? 0;
      appendAudit(db, {
        actor: APPLICANT,
        event: 'income.consent_revoked',
        caseId: row.id,
        at: revokedAt,
        details: { summary: 'Applicant withdrew SNAP income-processing consent; later model calls must be blocked.', program: 'SNAP', consentVersion: consent.consent_version, cancelledCalls },
      });
      return { revoked: true, revokedAt };
    });
  }

  async function lookupEmployerRecord(number, body) {
    if (!body || Object.keys(body).join(',') !== 'consentId') {
      throw new AppError(400, 'invalid_value', 'The SNAP income consent record is required.');
    }
    const row = loadApplication(number);
    requireAwaiting(row);
    requireConsent(row.id, body.consentId, 'synthetic_payroll');
    const evidence = await incomeSourceRegistry.lookup({
      agencyId,
      program: 'SNAP',
      applicationNumber: row.application_number,
    });
    if (!evidence) return { found: false, program: 'SNAP' };
    const verification = await rulesEngine.evaluateIncome({
      caseId: row.id, actor: APPLICANT, facts: { reportedMonthlyIncome: row.reported_monthly_income, evidence },
      policyDate: row.applied_on,
      authorizeLlm: () => requireConsent(row.id, body.consentId, 'synthetic_payroll'),
    });
    return {
      found: true,
      program: 'SNAP',
      employerName: evidence.employerName,
      monthlyPay: evidence.monthlyPay,
      source: {
        adapterId: evidence.sourceAdapterId,
        name: evidence.sourceName,
        environment: evidence.sourceEnvironment,
        recordId: evidence.sourceRecordId,
        payFrequency: evidence.payFrequency,
        periodStart: evidence.periodStart,
        periodEnd: evidence.periodEnd,
        normalizationMethod: evidence.normalizationMethod,
        normalizationCitation: evidence.normalizationCitation,
      },
      verification,
    };
  }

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

  async function submitIncome(number, body, options) {
    const row = loadApplication(number);
    requireAwaiting(row);
    const token = randomUUID();
    withTransaction(db, () => {
      const lock = db.prepare('SELECT expires_at FROM income_processing_locks WHERE case_id = ?').get(row.id);
      if (lock && lock.expires_at > now()) throw new AppError(409, 'income_processing', 'This application is already being processed. Wait before retrying.');
      db.prepare('DELETE FROM income_processing_locks WHERE case_id = ?').run(row.id);
      db.prepare('INSERT INTO income_processing_locks (case_id, token, expires_at) VALUES (?, ?, ?)')
        .run(row.id, token, new Date(clock().valueOf() + 120000).toISOString());
    });
    try {
      return await submitIncomeUnlocked(number, body, options);
    } finally {
      db.prepare('DELETE FROM income_processing_locks WHERE case_id = ? AND token = ?').run(row.id, token);
    }
  }

  async function submitIncomeUnlocked(number, body, { requestId } = {}) {
    if (!body || Object.keys(body).sort().join(',') !== 'consentId,method'
      || !['employer_record', 'pay_statement'].includes(body.method)) {
      throw new AppError(400, 'invalid_value', 'Choose an income source and provide its active SNAP consent record.');
    }
    const initial = loadApplication(number);
    requireAwaiting(initial);
    const sourceMode = body.method === 'employer_record' ? 'synthetic_payroll' : 'uploaded_document';
    const disclosure = sourceMode === 'uploaded_document' ? extractionDisclosure() : null;
    const providerId = disclosure?.active ? disclosure.providerId : null;
    requireConsent(initial.id, body.consentId, sourceMode, providerId, disclosure?.modelId ?? null);
    const sourceEvidence = body.method === 'employer_record'
      ? await incomeSourceRegistry.lookup({
        agencyId,
        program: 'SNAP',
        applicationNumber: initial.application_number,
      })
      : null;
    let extraction = { status: 'not_configured', providerId: null, modelId: null, candidate: null };
    let aiActionId = null;
    if (body.method === 'pay_statement' && disclosure?.active) {
      if (initial.is_synthetic !== 1) throw new AppError(409, 'real_data_ai_not_authorized', 'Model extraction is restricted to explicitly marked synthetic development records.');
      const documents = db.prepare(
        'SELECT id, content_type, size_bytes, sha256, stored_name FROM documents WHERE case_id = ? ORDER BY id',
      ).all(initial.id);
      if (documents.length === 0) throw new AppError(409, 'no_documents', 'Add at least one pay stub to continue.');
      aiActionId = randomUUID();
      const startedAt = now();
      const manifest = JSON.stringify(documents.map((document) => ({
        documentId: document.id, sha256: document.sha256, contentType: document.content_type, sizeBytes: document.size_bytes,
      })));
      const promptHash = createHash('sha256').update(EXTRACTION_INSTRUCTIONS).digest('hex');
      withTransaction(db, () => {
        const inflight = db.prepare("SELECT id, started_at FROM ai_income_actions WHERE case_id = ? AND status = 'started'").get(initial.id);
        if (inflight) {
          if (clock().valueOf() - new Date(inflight.started_at).valueOf() < 120000) {
            throw new AppError(409, 'income_processing', 'Income extraction is already running for this application. Wait before retrying.');
          }
          db.prepare("UPDATE ai_income_actions SET status = 'failed', error_code = 'interrupted', completed_at = ? WHERE id = ?")
            .run(startedAt, inflight.id);
          appendAudit(db, {
            actor: 'income-extraction-service', event: 'ai.income_extraction_interrupted', caseId: initial.id, at: startedAt,
            details: { summary: 'An unfinished extraction was marked interrupted before retry.', actionId: inflight.id },
          });
        }
        db.prepare(`INSERT INTO ai_income_actions
          (id, case_id, consent_id, program, provider_id, model_id, policy_revision, prompt_version, prompt_hash, instructions_text, schema_version, input_manifest_json, status, started_at)
          VALUES (?, ?, ?, 'SNAP', ?, ?, ?, ?, ?, ?, 'income-extraction-v1', ?, 'started', ?)`)
          .run(aiActionId, initial.id, body.consentId, providerId, disclosure.modelId, disclosure.policyRevision,
            INCOME_EXTRACTION_PROMPT_VERSION, promptHash, EXTRACTION_INSTRUCTIONS, manifest, startedAt);
        appendAudit(db, {
          actor: 'income-extraction-service', event: 'ai.income_extraction_started', caseId: initial.id, at: startedAt,
          details: {
            summary: 'Consent-bound SNAP income extraction started; no eligibility decision is delegated to AI.',
            actionId: aiActionId, program: 'SNAP', providerId, modelId: disclosure.modelId,
            promptVersion: INCOME_EXTRACTION_PROMPT_VERSION, promptHash,
            inputManifestHash: createHash('sha256').update(manifest).digest('hex'),
          },
        });
      });
      try {
        extraction = documents.reduce((sum, document) => sum + document.size_bytes, 0) > 20 * 1024 * 1024
          ? { status: 'failed', providerId, modelId: disclosure.modelId, reasonCode: 'extraction_size_limit', candidate: null }
          : await incomeExtractionService.extractDocuments(documents.map((document) => {
            const bytes = documentStore.read(document.stored_name);
            if (createHash('sha256').update(bytes).digest('hex') !== document.sha256) throw new Error('Evidence integrity check failed.');
            return { contentType: document.content_type, bytes };
          }), { providerId, modelId: disclosure.modelId, caseId: initial.id });
      } catch {
        extraction = { status: 'failed', providerId, modelId: disclosure.modelId, reasonCode: 'document_read_unavailable', candidate: null };
      }
      const completedAt = now();
      withTransaction(db, () => {
        db.prepare(`UPDATE ai_income_actions SET status = ?, output_json = ?, output_hash = ?, error_code = ?, completed_at = ? WHERE id = ?`)
          .run(extraction.status === 'candidate' ? 'succeeded' : 'failed',
            extraction.audit?.rawOutputJson ?? null, extraction.audit?.outputHash ?? null,
            extraction.reasonCode ?? null, completedAt, aiActionId);
        appendAudit(db, {
          actor: 'income-extraction-service',
          event: extraction.status === 'candidate' ? 'ai.income_extraction_completed' : 'ai.income_extraction_failed',
          caseId: initial.id, at: completedAt,
          details: {
            summary: extraction.status === 'candidate'
              ? 'AI income facts were stored as unverified candidates for symbolic checks and staff review.'
              : 'AI extraction did not produce usable evidence; the case remains available for manual review.',
            actionId: aiActionId, program: 'SNAP', providerId, modelId: disclosure.modelId,
            status: extraction.status, errorCode: extraction.reasonCode ?? null,
            outputHash: extraction.audit?.outputHash ?? null,
          },
        });
      });
      if (extraction.status === 'failed') {
        console.error(JSON.stringify({
          level: 'error', event: 'ai.income_extraction.failed', requestId,
          actionId: aiActionId, providerId, errorCode: extraction.reasonCode,
        }));
      }
    }

    const authorizeLlm = () => requireConsent(initial.id, body.consentId, sourceMode, providerId, disclosure?.modelId ?? null);
    const evaluation = body.method === 'employer_record'
      ? await rulesEngine.evaluateIncome({ caseId: initial.id, actor: APPLICANT,
        facts: { reportedMonthlyIncome: initial.reported_monthly_income, evidence: sourceEvidence },
        policyDate: initial.applied_on, authorizeLlm })
      : extraction.status === 'candidate'
        ? await rulesEngine.evaluateCandidate({ caseId: initial.id, actor: APPLICANT,
          facts: { reportedMonthlyIncome: initial.reported_monthly_income, candidate: extraction.candidate },
          policyDate: initial.applied_on, authorizeLlm })
        : await rulesEngine.evaluateIncome({ caseId: initial.id, actor: APPLICANT,
          facts: { reportedMonthlyIncome: initial.reported_monthly_income, evidence: null },
          policyDate: initial.applied_on, authorizeLlm });

    return withTransaction(db, () => {
      const row = loadApplication(number);
      requireAwaiting(row);
      if (row.reported_monthly_income !== initial.reported_monthly_income) {
        throw new AppError(409, 'income_changed', 'The reported income changed during evaluation. Review and try again.');
      }
      const activeDisclosure = sourceMode === 'uploaded_document' ? extractionDisclosure() : null;
      const activeProviderId = activeDisclosure?.active ? activeDisclosure.providerId : null;
      const consent = requireConsent(row.id, body.consentId, sourceMode, activeProviderId, activeDisclosure?.modelId ?? null);
      const submittedAt = now();
      if (body.method === 'employer_record') {
        if (!sourceEvidence) throw new AppError(409, 'no_employer_record', 'We could not find a synthetic source record. Upload a synthetic test file instead.');
        const verification = evaluation;
        const evidenceJson = JSON.stringify({ ...sourceEvidence, rulesEvaluation: evaluation.rulesEvaluation });
        const verificationId = randomUUID();
        db.prepare(
          `INSERT INTO income_verification_runs
           (id, case_id, program, source_adapter_id, source_record_id, outcome, reason_code, rule_version, consent_id, extraction_status, evidence_json, checks_json, created_at)
           VALUES (?, ?, 'SNAP', ?, ?, ?, ?, ?, ?, 'not_used', ?, ?, ?)`,
        ).run(
          verificationId,
          row.id,
          sourceEvidence.sourceAdapterId,
          sourceEvidence.sourceRecordId,
          verification.status,
          verification.reasonCode,
          verification.ruleVersion,
          consent.id,
          evidenceJson,
          JSON.stringify(verification.checks),
          submittedAt,
        );
        db.prepare(
          `INSERT INTO income_records (case_id, source, employer_name, found_monthly, submitted_at, confirmed_by, confirmed_at)
           VALUES (?, 'employer_record', ?, ?, ?, NULL, NULL)`,
        ).run(row.id, sourceEvidence.employerName, sourceEvidence.monthlyPay, submittedAt);
        const nextStatus = verification.status === 'verified' ? 'ready' : 'needs_confirmation';
        db.prepare('UPDATE cases SET status = ? WHERE id = ?').run(nextStatus, row.id);
        appendAudit(db, {
          actor: APPLICANT,
          event: 'income.evidence_checked',
          caseId: row.id,
          at: submittedAt,
          details: {
            summary: verification.status === 'verified'
              ? 'Synthetic SNAP source evidence matched the applicant report; case remains subject to staff eligibility decision.'
              : 'Synthetic SNAP source evidence was routed to a caseworker for review.',
            source: 'employer_record',
            program: 'SNAP',
            verificationId,
            status: verification.status,
            reasonCode: verification.reasonCode,
            sourceAdapterId: sourceEvidence.sourceAdapterId,
            ruleVersion: verification.ruleVersion,
            evidenceHash: createHash('sha256').update(evidenceJson).digest('hex'),
            checksHash: createHash('sha256').update(JSON.stringify(verification.checks)).digest('hex'),
          },
        });
      } else if (body.method === 'pay_statement') {
        const count = db.prepare('SELECT COUNT(*) AS n FROM documents WHERE case_id = ?').get(row.id).n;
        if (count === 0) throw new AppError(409, 'no_documents', 'Add at least one pay stub to continue.');
        const documents = db.prepare('SELECT id FROM documents WHERE case_id = ? ORDER BY id').all(row.id);
        const verificationId = randomUUID();
        const extractionStatus = extraction.status;
        const candidateEvaluation = extraction.status === 'candidate' ? evaluation : null;
        const outcome = candidateEvaluation?.status ?? 'unknown';
        const reasonCode = extraction.status === 'candidate'
          ? candidateEvaluation.reasonCode
          : extraction.status === 'failed'
            ? `document_${extraction.reasonCode}`
            : 'document_extraction_not_configured';
        const checks = [
          { id: 'program_scope', passed: true },
          { id: 'document_present', passed: true },
          { id: 'income_extractor', passed: extraction.status === 'candidate' },
          ...(candidateEvaluation?.checks ?? [{ id: 'human_confirmation', passed: false }]),
        ];
        const evidenceJson = JSON.stringify({
          program: 'SNAP', sourceMode: 'uploaded_document', documentIds: documents.map((document) => document.id),
          aiActionId, rulesEvaluation: evaluation.rulesEvaluation,
          extraction: extraction.status === 'candidate'
            ? { providerId: extraction.providerId, modelId: extraction.modelId, candidate: extraction.candidate } : null,
        });
        db.prepare(
          `INSERT INTO income_records (case_id, source, submitted_at) VALUES (?, 'pay_statement', ?)`,
        ).run(row.id, submittedAt);
        db.prepare(
          `INSERT INTO income_verification_runs
           (id, case_id, program, source_adapter_id, source_record_id, outcome, reason_code, rule_version, consent_id, extraction_status, evidence_json, checks_json, created_at)
           VALUES (?, ?, 'SNAP', ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ).run(
          verificationId,
          row.id,
          extraction.providerId ? `ai-provider:${extraction.providerId}` : null,
          outcome,
          reasonCode,
          evaluation.ruleVersion,
          consent.id,
          extractionStatus,
          evidenceJson,
          JSON.stringify(checks),
          submittedAt,
        );
        db.prepare("UPDATE cases SET status = 'needs_confirmation' WHERE id = ?").run(row.id);
        appendAudit(db, {
          actor: APPLICANT,
          event: 'income.evidence_checked',
          caseId: row.id,
          at: submittedAt,
          details: {
            summary: extraction.status === 'candidate'
              ? 'A configured provider returned candidate SNAP income facts; a caseworker must review them.'
              : extraction.status === 'failed'
                ? 'The SNAP document extractor was unavailable; a caseworker must review the submitted documents.'
                : 'Applicant submitted synthetic SNAP documents; extraction is not connected and a caseworker must review them.',
            source: 'pay_statement',
            program: 'SNAP',
            verificationId,
            status: outcome,
            evidenceHash: createHash('sha256').update(evidenceJson).digest('hex'),
            checksHash: createHash('sha256').update(JSON.stringify(checks)).digest('hex'),
            reasonCode,
            documentCount: count,
            providerId: extraction.providerId,
            modelId: extraction.modelId,
          },
        });
      }
      return { applicationNumber: row.application_number, sent: true };
    });
  }

  return {
    getApplication,
    grantIncomeConsent,
    revokeIncomeConsent,
    lookupEmployerRecord,
    saveDocument,
    listDocuments,
    submitIncome,
  };
}
