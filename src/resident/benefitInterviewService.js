import { randomUUID } from 'node:crypto';
import { AppError } from '../errors.js';
import { appendAudit } from '../audit/auditLog.js';
import { withTransaction } from '../database/openDatabase.js';
import { loadPortfolioCatalog } from '../rules/portfolioCatalog.js';
import { fieldsForPrograms } from './benefitInterviewFields.js';
import { interviewPrograms } from './benefitInterviewPrograms.js';
import { invalidInterview, normalizeDraft, requireInterviewKeys, validateFiling, validInterviewVersion } from './benefitInterviewValidation.js';

const conflict = () => new AppError(409, 'benefit_interview_changed',
  'This application changed. Reopen the saved version before continuing.');
const unavailable = () => new AppError(404, 'benefit_interview_unavailable',
  'This application is not available in your account.');

function caseAnswers(answers, programCode) {
  return fieldsForPrograms([programCode])
    .filter(({ key, step }) => Object.hasOwn(answers, key)
      && (step !== 4 || programCode === 'CHIP'))
    .map(({ key, label }) => ({ key, label, value: answers[key] }));
}

export function createBenefitInterviewService({ db, agencyId, stateCode, environment, programCases, clock, snapInterviewPolicy }) {
  const catalog = loadPortfolioCatalog();
  const now = () => clock().toISOString();
  const filingDate = (instant) => snapInterviewPolicy?.policyDate(new Date(instant)) ?? instant.slice(0, 10);
  const programs = (policyDate = filingDate(now())) => environment === 'synthetic'
    ? interviewPrograms({ stateCode, catalog, policyDate, snapInterviewPolicy }) : [];
  const requireAvailable = () => {
    const result = programs();
    if (!result.length) throw new AppError(409, 'benefit_interview_not_configured',
      'A test benefits interview is not configured for this agency.');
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
  const view = (row) => row ? {
    id: row.id, version: row.version, step: row.step, updatedAt: row.updated_at,
    answers: JSON.parse(row.answers_json), programs: JSON.parse(row.programs_json),
    receipt: row.receipt_json ? JSON.parse(row.receipt_json) : null,
  } : null;

  function read(identity) {
    const availablePrograms = programs();
    return {
      stateCode, availablePrograms: availablePrograms.map(({ code, name, authority }) => ({ code, name, authority })),
      interview: availablePrograms.length || snapInterviewPolicy ? view(current(member(identity))) : null,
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
    const draft = normalizeDraft(body, requireAvailable());
    const owner = member(identity);
    const updated = db.prepare(`UPDATE resident_benefit_interviews
      SET answers_json=?,programs_json=?,step=?,updated_at=?,version=version+1
      WHERE id=? AND agency_id=? AND membership_id=? AND version=? AND receipt_json IS NULL`)
      .run(JSON.stringify(draft.answers), JSON.stringify(draft.programs), draft.step, now(), id, agencyId, owner, draft.version);
    const row = find(id, owner);
    if (!row) throw unavailable();
    if (!updated.changes) throw conflict();
    return { interview: view(row) };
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
      if (!availablePrograms.length && snapInterviewPolicy) throw new AppError(409, 'benefit_interview_policy_unavailable',
        'Your draft is still saved. Both dated SNAP income tables are required before this test application can be filed.');
      const actor = `resident:${identity}`;
      const personId = `pc-${randomUUID()}`;
      const cases = draft.programs.map((code) => {
        const program = availablePrograms.find((option) => option.code === code);
        if (!program) throw conflict();
        const filed = programCases.fileResidentInterview({
          program, actor, policyDate, personId,
          residentInterview: { answers: caseAnswers(draft.answers, code), signedName, signedAt: submittedAt },
        });
        db.prepare(`INSERT INTO resident_case_links (membership_id,case_kind,case_key,proofed_at,created_at)
          VALUES(?,'program-case',?,?,?)`).run(owner, filed.id, submittedAt, submittedAt);
        return { id: filed.id, program: program.name, reference: filed.reference, receiptId: filed.filings[0].receiptId };
      });
      const receipt = { kind: 'local-test-application', authorityReceipt: false, submittedAt, cases };
      db.prepare(`UPDATE resident_benefit_interviews SET receipt_json=?,answers_json='{}',programs_json='[]',
        submitted_version=version,version=version+1,updated_at=? WHERE id=? AND agency_id=?`)
        .run(JSON.stringify(receipt), submittedAt, id, agencyId);
      appendAudit(db, { actor, event: 'resident.benefit_interview_submitted', at: submittedAt,
        details: { interviewId: id, caseIds: cases.map(({ id: caseId }) => caseId), authorityReceipt: false } });
      return { interview: view(find(id, owner)) };
    });
  }
  return { read, begin, save, submit };
}
