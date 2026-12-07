import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { AppError } from '../errors.js';
import { appendAudit } from '../audit/auditLog.js';
import { withTransaction } from '../database/openDatabase.js';
import { applicationSteps } from './applicationFormCatalog.js';
import { INTERVIEW_PROGRAM_STEP } from '../resident/benefitInterviewFields.js';
import { caseAnswers, interviewView } from '../resident/benefitInterviewRecords.js';
import {
  invalidInterview,
  normalizeDraft,
  requireInterviewKeys,
  validateFiling,
  validInterviewVersion,
} from '../resident/benefitInterviewValidation.js';

const PUBLIC_SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const hashPublicToken = (token) => createHash('sha256').update(token).digest('hex');
const publicConflict = () => new AppError(409, 'benefit_interview_changed',
  'This application changed. Reopen the saved version before continuing.');
const unavailable = () => new AppError(404, 'public_application_unavailable',
  'This application could not be found or may have expired.');

export function createPublicBenefitApplicationService({
  db,
  agencyId,
  stateCode,
  clock,
  programCases,
  publicPrograms,
  filingDate,
  formFields,
  unavailablePrograms,
}) {
  const now = () => clock().toISOString();
  const availablePrograms = (policyDate) => {
    const result = publicPrograms(policyDate);
    if (!result.length) {
      throw new AppError(409, 'public_application_not_configured',
        'A public application form is not configured for this agency.');
    }
    return result;
  };
  const find = (id, tokenHash) => db.prepare(`SELECT * FROM public_benefit_interviews
    WHERE id=? AND agency_id=? AND token_hash=? AND expires_at>?`)
    .get(id, agencyId, tokenHash, now());
  const view = (row) => interviewView(row);

  function read(token) {
    const policyDate = filingDate(now());
    const configuredPrograms = publicPrograms(policyDate);
    const tokenHash = typeof token === 'string' && /^[A-Za-z0-9_-]{43}$/.test(token)
      ? hashPublicToken(token) : null;
    const row = tokenHash
      ? db.prepare(`SELECT * FROM public_benefit_interviews
        WHERE agency_id=? AND token_hash=? AND expires_at>?`).get(agencyId, tokenHash, now())
      : null;
    return {
      stateCode,
      availablePrograms: configuredPrograms.map(({ packageId, ...program }) => program),
      steps: applicationSteps,
      programSelectionStep: INTERVIEW_PROGRAM_STEP,
      fields: formFields(configuredPrograms),
      unavailablePrograms: unavailablePrograms(policyDate),
      interview: view(row),
    };
  }

  function publicStatus(token) {
    const tokenHash = typeof token === 'string' && /^[A-Za-z0-9_-]{43}$/.test(token)
      ? hashPublicToken(token) : null;
    const row = tokenHash
      ? db.prepare(`SELECT receipt_json FROM public_benefit_interviews
        WHERE agency_id=? AND token_hash=? AND expires_at>?`).get(agencyId, tokenHash, now())
      : null;
    return {
      hasSavedDraft: Boolean(row && row.receipt_json === null),
      hasReceipt: Boolean(row && row.receipt_json !== null),
    };
  }

  function begin(existingToken) {
    availablePrograms();
    const existingHash = typeof existingToken === 'string' && /^[A-Za-z0-9_-]{43}$/.test(existingToken)
      ? hashPublicToken(existingToken) : null;
    if (existingHash) {
      const active = db.prepare(`SELECT * FROM public_benefit_interviews
        WHERE agency_id=? AND token_hash=? AND expires_at>? AND receipt_json IS NULL`)
        .get(agencyId, existingHash, now());
      if (active) return { token: existingToken, interview: view(active) };
    }
    db.prepare('DELETE FROM public_benefit_interviews WHERE agency_id=? AND expires_at<=?')
      .run(agencyId, now());
    const token = randomBytes(32).toString('base64url');
    const tokenHash = hashPublicToken(token);
    const id = randomUUID();
    const updatedAt = now();
    const expiresAt = new Date(clock().valueOf() + PUBLIC_SESSION_TTL_MS).toISOString();
    db.prepare(`INSERT INTO public_benefit_interviews
      (id,agency_id,token_hash,updated_at,expires_at) VALUES(?,?,?,?,?)`)
      .run(id, agencyId, tokenHash, updatedAt, expiresAt);
    return { token, interview: view(find(id, tokenHash)) };
  }

  function save(token, id, body) {
    const programs = availablePrograms();
    if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(token)) {
      throw new AppError(401, 'public_application_session_required', 'Start a new application to continue.');
    }
    const draft = normalizeDraft(body, programs, formFields(programs));
    if (draft.identityProofCaseId !== null) {
      throw invalidInterview('A public application cannot reuse another person identity without proof.');
    }
    const tokenHash = hashPublicToken(token);
    return withTransaction(db, () => {
      const existing = find(id, tokenHash);
      if (!existing) throw unavailable();
      if (existing.receipt_json || existing.version !== draft.version) throw publicConflict();
      const updated = db.prepare(`UPDATE public_benefit_interviews
        SET answers_json=?,programs_json=?,step=?,updated_at=?,version=version+1
        WHERE id=? AND agency_id=? AND token_hash=? AND version=? AND receipt_json IS NULL AND expires_at>?`)
        .run(JSON.stringify(draft.answers), JSON.stringify(draft.programs), draft.step, now(),
          id, agencyId, tokenHash, draft.version, now());
      if (!updated.changes) throw publicConflict();
      return { interview: view(find(id, tokenHash)) };
    });
  }

  function submit(token, id, body) {
    requireInterviewKeys(body, ['version', 'typedSignature', 'confirmed']);
    validInterviewVersion(body.version);
    if (body.confirmed !== true || typeof body.typedSignature !== 'string' || body.typedSignature.length > 161) {
      throw invalidInterview('Confirm that you used fictional information and sign before filing.');
    }
    if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(token)) {
      throw new AppError(401, 'public_application_session_required', 'Start a new application to continue.');
    }
    const tokenHash = hashPublicToken(token);
    return withTransaction(db, () => {
      const row = find(id, tokenHash);
      if (!row) throw unavailable();
      if (row.receipt_json && row.submitted_version === body.version) return { interview: view(row) };
      if (row.receipt_json || row.version !== body.version) throw publicConflict();
      const draft = view(row);
      const signedName = validateFiling(body, draft);
      const submittedAt = now();
      const policyDate = filingDate(submittedAt);
      const programs = publicPrograms(policyDate);
      if (draft.programs.some((code) => !programs.some((program) => program.code === code))) {
        throw new AppError(409, 'benefit_interview_policy_unavailable',
          'Your draft is saved. The dated policy records required for this application are unavailable.');
      }
      const personId = `pc-${randomUUID()}`;
      const cases = draft.programs.map((code) => {
        const program = programs.find((option) => option.code === code);
        if (!program) throw publicConflict();
        const filed = programCases.fileResidentInterview({
          program,
          actor: 'public-applicant',
          policyDate,
          personId,
          residentInterview: {
            answers: caseAnswers(draft.answers, code, formFields(programs)),
            signedName,
            signedAt: submittedAt,
          },
        });
        return {
          id: filed.id,
          program: program.name,
          reference: filed.reference,
          receiptId: filed.filings[0].receiptId,
          reused: filed.reused,
        };
      });
      const receipt = { kind: 'local-test-application', authorityReceipt: false, submittedAt, cases };
      db.prepare(`UPDATE public_benefit_interviews SET receipt_json=?,answers_json='{}',programs_json='[]',
        submitted_version=version,version=version+1,updated_at=?
        WHERE id=? AND agency_id=? AND token_hash=? AND expires_at>?`)
        .run(JSON.stringify(receipt), submittedAt, id, agencyId, tokenHash, now());
      appendAudit(db, {
        actor: 'public-applicant',
        event: 'public.benefit_application_submitted',
        at: submittedAt,
        details: {
          interviewId: id,
          caseIds: cases.map(({ id: caseId }) => caseId),
          authorityReceipt: false,
          accountCreated: false,
        },
      });
      return { interview: view(find(id, tokenHash)) };
    });
  }

  return {
    readPublic: read,
    publicStatus,
    beginPublic: begin,
    savePublic: save,
    submitPublic: submit,
  };
}
