import { fieldsForPrograms } from './benefitInterviewFields.js';
import { reportedQuestionValue } from '../applications/reportedQuestionValues.js';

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

export function caseAnswers(answers, programCode, fields = fieldsForPrograms([programCode])) {
  return fields.filter((field) => !field.programs || field.programs.includes(programCode))
    .filter(({ key }) => Object.hasOwn(answers, key))
    .map((field) => {
      const { key, label, source } = field;
      const reportedValue = reportedQuestionValue(field, answers[key]);
      return { key, label, value: answers[key], ...(source ? { source } : {}),
        ...(reportedValue ? { reportedValue } : {}) };
    });
}
