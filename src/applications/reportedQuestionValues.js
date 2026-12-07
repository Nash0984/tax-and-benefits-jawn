import { AppError } from '../errors.js';

export function reportedQuestionValue(field, text) {
  if (field.source?.kind === 'policy-variable-question' && field.type !== 'currency') {
    if ((field.source.dataType === 'boolean' && !['Yes', 'No', 'Not sure'].includes(text))
      || (field.source.dataType === 'integer' && (!/^-?\d+$/.test(text) || !Number.isSafeInteger(Number(text))))) {
      throw new AppError(400, 'invalid_benefit_interview', 'The reported answer does not match its declared type.');
    }
    const value = field.source.dataType === 'boolean'
      ? text === 'Yes' ? true : text === 'No' ? false : null : Number(text);
    return { value, unit: field.source.dataType, displayUnit: field.source.unitLabel,
      verification: value === null ? 'unknown' : 'applicant_reported' };
  }
  if (field.type !== 'currency') return null;
  const parts = /^(-?)(\d+)(?:\.(\d{1,2}))?$/.exec(text);
  if (!parts) throw new AppError(400, 'invalid_benefit_interview', `Enter dollars and up to two decimal places for ${field.label}.`);
  const cents = (BigInt(parts[2]) * 100n + BigInt((parts[3] ?? '').padEnd(2, '0')))
    * (parts[1] ? -1n : 1n);
  if (cents < BigInt(Number.MIN_SAFE_INTEGER) || cents > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new AppError(400, 'invalid_benefit_interview', 'The reported amount exceeds the supported exact numeric range.');
  }
  return { value: Number(cents), unit: 'currency_cents', displayUnit: field.source?.unitLabel ?? null,
    verification: 'applicant_reported' };
}
