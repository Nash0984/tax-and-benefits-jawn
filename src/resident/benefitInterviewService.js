import { randomUUID } from 'node:crypto';
import { AppError } from '../errors.js';
import { appendAudit } from '../audit/auditLog.js';
import { withTransaction } from '../database/openDatabase.js';
import { sameCode } from '../identifiers/codeIdentity.js';
import { loadPortfolioCatalog } from '../rules/portfolioCatalog.js';
import { createPublicBenefitApplicationService } from '../applications/publicBenefitApplicationService.js';
import { applicationProgramCatalog } from '../applications/applicationProgramCatalog.js';
import { applicationFormFields, applicationSteps } from '../applications/applicationFormCatalog.js';
import { INTERVIEW_PROGRAM_STEP } from './benefitInterviewFields.js';
import { caseAnswers, interviewView } from './benefitInterviewRecords.js';
import {
  invalidInterview,
  normalizeDraft,
  requireInterviewKeys,
  validateFiling,
  validInterviewVersion,
} from './benefitInterviewValidation.js';

const conflict = () => new AppError(409, 'benefit_interview_changed',
  'This application changed. Reopen the saved version before continuing.');
const unavailable = () => new AppError(404, 'benefit_interview_unavailable',
  'This application is not available in your account.');
const unverifiedIdentity = () => new AppError(409, 'benefit_interview_identity_unverified',
  'That person identity is no longer linked through a verified person access code. Choose another verified case or start a new applicant identity.');

export function createBenefitInterviewService({ db, agencyId, stateCode, environment, programCases, clock, snapInterviewPolicy }) {
  const catalog = loadPortfolioCatalog();
  const now = () => clock().toISOString();
  const filingDate = (instant) => snapInterviewPolicy?.policyDate(new Date(instant)) ?? instant.slice(0, 10);
  const programs = (policyDate = filingDate(now())) => environment === 'synthetic'
    ? applicationProgramCatalog({ stateCode, catalog, policyDate, snapInterviewPolicy }).availablePrograms : [];
  const publicPrograms = programs;
  const formFields = (availablePrograms) => applicationFormFields(availablePrograms, {
    get: (id) => snapInterviewPolicy?.packageValue.id === id ? snapInterviewPolicy.packageValue : catalog.get(id),
  });
  const unavailablePrograms = (policyDate = filingDate(now())) => environment === 'synthetic'
    ? applicationProgramCatalog({ stateCode, catalog, policyDate, snapInterviewPolicy }).unavailablePrograms : [];
  const publicApplication = createPublicBenefitApplicationService({
    db, agencyId, stateCode, clock, programCases, publicPrograms, filingDate, formFields, unavailablePrograms,
  });
  const requireAvailable = () => {
    const result = programs();
    if (!result.length) throw new AppError(409, 'benefit_interview_not_configured',
      'A public application is not configured for this agency.');
    return result;
  };
  const member = (identity) => {
    const row = db.prepare(`SELECT id FROM resident_memberships
      WHERE agency_id=? AND clerk_user_id=? AND disabled_at IS NULL`).get(agencyId, identity);
    if (!row) throw new AppError(403, 'resident_account_required', 'Open a resident account for this agency first.');
    return row.id;
  };
  const find = (id, owner) => db.prepare(`SELECT * FROM resident_benefit_interviews
    WHERE id=? AND agency_id=? AND membership_id=?`).get(id, agencyId, owner);
  const current = (owner) => db.prepare(`SELECT * FROM resident_benefit_interviews
    WHERE agency_id=? AND membership_id=? ORDER BY receipt_json IS NOT NULL, updated_at DESC, rowid DESC LIMIT 1`)
    .get(agencyId, owner);
  const verifiedIdentities = (owner) => {
    const rows = db.prepare(`SELECT c.id AS proofCaseId,c.person_id AS personId,c.reference,
        c.program_code AS programCode,c.jurisdiction_code AS jurisdictionCode
      FROM resident_case_links l JOIN program_cases c ON c.id=l.case_key AND c.agency_id=?
      WHERE l.membership_id=? AND l.case_kind='program-case' AND l.disabled_at IS NULL
        AND l.proof_method='person_access_code'
      ORDER BY l.created_at,l.id`).all(agencyId, owner);
    const identities = new Map();
    for (const row of rows) {
      let identity = identities.get(row.personId);
      if (!identity) {
        identity = { identityProofCaseId: row.proofCaseId, cases: [] };
        identities.set(row.personId, identity);
      }
      identity.cases.push({
        reference: row.reference,
        programCode: row.programCode,
        jurisdictionCode: row.jurisdictionCode,
      });
    }
    return [...identities.values()];
  };
  const resolveVerifiedIdentity = (owner, proofCaseId, allowRemovedSource = false) => {
    if (proofCaseId === null) return null;
    const row = db.prepare(`SELECT c.person_id AS personId FROM resident_case_links l
      JOIN program_cases c ON c.id=l.case_key AND c.agency_id=?
      WHERE l.membership_id=? AND l.case_kind='program-case' AND l.case_key=?
        AND (? OR l.disabled_at IS NULL) AND l.proof_method='person_access_code'`)
      .get(agencyId, owner, proofCaseId, Number(allowRemovedSource));
    const stillVerified = row && db.prepare(`SELECT 1 FROM resident_case_links l
      JOIN program_cases c ON c.id=l.case_key AND c.agency_id=?
      WHERE l.membership_id=? AND l.case_kind='program-case' AND l.disabled_at IS NULL
        AND l.proof_method='person_access_code' AND c.person_id=? LIMIT 1`)
      .get(agencyId, owner, row.personId);
    if (!stillVerified) throw unverifiedIdentity();
    return row.personId;
  };
  const ensureResidentCaseLink = (owner, caseId, at) => {
    const active = db.prepare(`SELECT membership_id AS membershipId FROM resident_case_links
      WHERE case_kind='program-case' AND case_key=? AND disabled_at IS NULL`).get(caseId);
    if (active) {
      if (active.membershipId !== owner) {
        throw new AppError(409, 'resident_case_link_conflict',
          'This case is linked to another resident account. Contact the agency for help before submitting.');
      }
      return;
    }
    db.prepare(`INSERT INTO resident_case_links
      (membership_id,case_kind,case_key,proofed_at,proof_method,created_at)
      VALUES(?,'program-case',?,?,'signed_filing',?)`).run(owner, caseId, at, at);
  };
  const view = interviewView;

  function read(identity) {
    const policyDate = filingDate(now());
    const availablePrograms = programs(policyDate);
    const owner = member(identity);
    return {
      stateCode, availablePrograms: availablePrograms.map(({ packageId, ...program }) => program),
      steps: applicationSteps, programSelectionStep: INTERVIEW_PROGRAM_STEP,
      fields: formFields(availablePrograms), unavailablePrograms: unavailablePrograms(policyDate),
      verifiedIdentities: verifiedIdentities(owner),
      interview: view(current(owner)),
    };
  }
  function begin(identity, body) {
    requireInterviewKeys(body, []);
    requireAvailable();
    const owner = member(identity);
    return withTransaction(db, () => {
      const active = current(owner);
      if (active && !active.receipt_json) return { interview: view(active) };
      const id = randomUUID();
      db.prepare(`INSERT INTO resident_benefit_interviews (id,agency_id,membership_id,updated_at)
        VALUES(?,?,?,?)`).run(id, agencyId, owner, now());
      return { interview: view(find(id, owner)) };
    });
  }
  function save(identity, id, body) {
    const availablePrograms = requireAvailable();
    const draft = normalizeDraft(body, availablePrograms, formFields(availablePrograms));
    const owner = member(identity);
    return withTransaction(db, () => {
      const existing = find(id, owner);
      if (!existing) throw unavailable();
      if (existing.receipt_json || existing.version !== draft.version) throw conflict();
      resolveVerifiedIdentity(owner, draft.identityProofCaseId);
      const updated = db.prepare(`UPDATE resident_benefit_interviews
        SET answers_json=?,programs_json=?,identity_proof_case_id=?,step=?,updated_at=?,version=version+1
        WHERE id=? AND agency_id=? AND membership_id=? AND version=? AND receipt_json IS NULL`)
        .run(JSON.stringify(draft.answers), JSON.stringify(draft.programs), draft.identityProofCaseId,
          draft.step, now(), id, agencyId, owner, draft.version);
      if (!updated.changes) throw conflict();
      return { interview: view(find(id, owner)) };
    });
  }
  function submit(identity, id, body) {
    requireInterviewKeys(body, ['version', 'typedSignature', 'confirmed']);
    validInterviewVersion(body.version);
    if (body.confirmed !== true || typeof body.typedSignature !== 'string' || body.typedSignature.length > 161) {
      throw invalidInterview('Confirm and sign the test application before filing.');
    }
    const owner = member(identity);
    return withTransaction(db, () => {
      const row = find(id, owner);
      if (!row) throw unavailable();
      if (row.receipt_json && row.submitted_version === body.version) return { interview: view(row) };
      if (row.receipt_json || row.version !== body.version) throw conflict();
      const draft = view(row);
      const signedName = validateFiling(body, draft);
      const submittedAt = now();
      const policyDate = filingDate(submittedAt);
      const availablePrograms = programs(policyDate);
      if (draft.programs.some((code) => !availablePrograms.some((program) => program.code === code))) {
        throw new AppError(409, 'benefit_interview_policy_unavailable',
          'Your draft is saved. A selected program no longer has the dated filing sources it requires.');
      }
      const actor = `resident:${identity}`;
      const personId = resolveVerifiedIdentity(owner, row.identity_proof_case_id, true) ?? `pc-${randomUUID()}`;
      const cases = draft.programs.map((code) => {
        const program = availablePrograms.find((option) => option.code === code);
        if (!program) throw conflict();
        const filed = programCases.fileResidentInterview({
          program, actor, policyDate, personId,
          residentInterview: { answers: caseAnswers(draft.answers, code, formFields(availablePrograms)), signedName, signedAt: submittedAt },
        });
        ensureResidentCaseLink(owner, filed.id, submittedAt);
        return {
          id: filed.id, program: program.name, reference: filed.reference,
          receiptId: filed.filings[0].receiptId, reused: filed.reused,
        };
      });
      const receipt = { kind: 'local-test-application', authorityReceipt: false, submittedAt, cases };
      db.prepare(`UPDATE resident_benefit_interviews SET receipt_json=?,answers_json='{}',programs_json='[]',
        submitted_version=version,version=version+1,updated_at=? WHERE id=? AND agency_id=?`)
        .run(JSON.stringify(receipt), submittedAt, id, agencyId);
      appendAudit(db, { actor, event: 'resident.benefit_interview_submitted', at: submittedAt,
        details: { interviewId: id, caseIds: cases.map(({ id: caseId }) => caseId),
          reapplicationCaseIds: cases.filter(({ reused }) => reused).map(({ id: caseId }) => caseId),
          identityContinuity: row.identity_proof_case_id ? 'previously_verified_link' : 'new_identity',
          authorityReceipt: false } });
      return { interview: view(find(id, owner)) };
    });
  }
  return { read, begin, save, submit, ...publicApplication };
}
