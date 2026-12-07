import { sameCode } from '../identifiers/codeIdentity.js';
import { fieldsForPrograms } from './benefitInterviewFields.js';

export function interviewView(row) {
  return row ? {
    id: row.id,
    version: row.version,
    step: row.step,
    updatedAt: row.updated_at,
    answers: JSON.parse(row.answers_json),
    programs: JSON.parse(row.programs_json),
    identityProofCaseId: row.identity_proof_case_id ?? null,
    receipt: row.receipt_json ? JSON.parse(row.receipt_json) : null,
  } : null;
}

export function caseAnswers(answers, programCode) {
  return fieldsForPrograms([programCode])
    .filter(({ key, step }) => Object.hasOwn(answers, key)
      && (step !== 4 || sameCode(programCode, 'CHIP')))
    .map(({ key, label }) => ({ key, label, value: answers[key] }));
}
