import { AppError } from '../errors.js';
import { INTERVIEW_FIELDS, INTERVIEW_STEPS, fieldsForPrograms } from './benefitInterviewFields.js';

export const invalidInterview = (message) => new AppError(400, 'invalid_benefit_interview', message);
export const isRecord = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const controls = /[\u0000-\u001f\u007f]/;

export function requireInterviewKeys(value, keys) {
  if (!isRecord(value) || Object.keys(value).length !== keys.length || !keys.every((key) => Object.hasOwn(value, key))) {
    throw invalidInterview('Use only the fields required by this application step.');
  }
}

export function validInterviewVersion(version) {
  if (!Number.isSafeInteger(version) || version < 1) throw invalidInterview('Reload the application before continuing.');
}

export function normalizeDraft(body, availablePrograms) {
  requireInterviewKeys(body, ['version', 'step', 'answers', 'programs', 'identityProofCaseId']);
  validInterviewVersion(body.version);
  if (body.identityProofCaseId !== null
    && (typeof body.identityProofCaseId !== 'string' || !/^[a-f0-9-]{36}$/i.test(body.identityProofCaseId))) {
    throw invalidInterview('Choose a verified linked case or start a new applicant identity.');
  }
  if (!Number.isInteger(body.step) || body.step < 0 || body.step >= INTERVIEW_STEPS.length
    || !isRecord(body.answers) || !Array.isArray(body.programs)
    || body.programs.length > availablePrograms.length || new Set(body.programs).size !== body.programs.length
    || body.programs.some((code) => !availablePrograms.some((program) => program.code === code))) {
    throw invalidInterview('Choose valid steps and programs for this agency.');
  }
  const answers = {};
  for (const [key, value] of Object.entries(body.answers)) {
    const field = INTERVIEW_FIELDS.find((item) => item.key === key);
    if (!field || typeof value !== 'string' || value.length > 80 || controls.test(value)) {
      throw invalidInterview('An answer is missing or uses an unsupported format.');
    }
    const trimmed = value.trim();
    if (!trimmed || (field.programs && !field.programs.some((code) => body.programs.includes(code)))) continue;
    if (field.type === 'choice' && !field.options.includes(trimmed)) {
      throw invalidInterview(`Choose a listed answer for ${field.label.toLowerCase()}.`);
    }
    if (['count', 'amount'].includes(field.type)
      && (!/^\d+$/.test(trimmed) || !Number.isSafeInteger(Number(trimmed))
        || Number(trimmed) < (field.min ?? 0)
        || (Number.isSafeInteger(field.max) && Number(trimmed) > field.max))) {
      throw invalidInterview(`Enter a valid whole number for ${field.label.toLowerCase()}.`);
    }
    answers[key] = trimmed;
  }
  if (Object.hasOwn(answers, 'children') && Object.hasOwn(answers, 'householdSize')
    && Number(answers.children) >= Number(answers.householdSize)) {
    throw invalidInterview('The number of children must leave room for the applicant in this test household.');
  }
  return { ...body, answers, programs: availablePrograms.map(({ code }) => code).filter((code) => body.programs.includes(code)) };
}

export function validateFiling(body, draft) {
  if (!draft.programs.length || fieldsForPrograms(draft.programs).some(({ key, required }) => required && !draft.answers[key])) {
    throw invalidInterview('Complete the required interview questions and choose at least one program.');
  }
  const expected = `${draft.answers.firstName} ${draft.answers.lastName}`;
  if (body.confirmed !== true || typeof body.typedSignature !== 'string' || body.typedSignature.length > 161
    || controls.test(body.typedSignature) || body.typedSignature.trim() !== expected) {
    throw invalidInterview('Confirm this is a test application and type the first and last name shown on the review.');
  }
  return expected;
}
