import { SharedRuleError } from './release.js';

export const units = new Set(['cents', 'percent', 'count', 'days', 'months', 'bool', 'code', 'text', 'date', 'json']);
export const periods = new Set(['none', 'day', 'month', 'year']);
export const object = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
export const fail = (code, message, details = {}) => { throw new SharedRuleError(code, message, details); };
export const sortFor = (unit) => unit === 'bool' ? 'Bool' : ['text', 'code', 'date'].includes(unit) ? 'String'
  : unit === 'percent' ? 'Real' : 'Int';
const stringLiteral = (value) => {
  const codes = [...value].map((character) => character.codePointAt(0));
  if (codes.some((code) => code >= 0xd800 && code <= 0xdfff)) fail('invalid_value', 'Text must contain valid Unicode characters.');
  const terms = codes.map((code) => `(str.from_code ${code})`);
  return terms.length === 0 ? '""' : terms.length === 1 ? terms[0] : `(str.++ ${terms.join(' ')})`;
};
export function numericLiteral(value) {
  if (!Number.isFinite(value) || Math.abs(value) > Number.MAX_SAFE_INTEGER) {
    fail('invalid_number', 'Numeric values must be finite and within the supported exact range.');
  }
  const [mantissa, exponent = '0'] = Math.abs(value).toString().toLowerCase().split('e');
  const [whole, fraction = ''] = mantissa.split('.');
  const scale = fraction.length - Number(exponent);
  const digits = `${whole}${fraction}`;
  const literal = scale <= 0 ? `${digits}${'0'.repeat(-scale)}`
    : `(/ ${digits}.0 ${'1' + '0'.repeat(scale)}.0)`;
  return value < 0 ? `(- ${literal})` : literal;
}
export function scalar(value, metadata = {}) {
  const unit = metadata.unit ?? null;
  if (unit === 'json' || value === null || typeof value === 'object') {
    fail('unsupported_value', 'An object needs an explicit field or table lookup; it is not a scalar outcome.');
  }
  let sort;
  let term;
  if (typeof value === 'boolean') { sort = 'Bool'; term = String(value); }
  else if (typeof value === 'string' && value.length <= 4000) {
    sort = 'String'; term = stringLiteral(value);
  } else if (typeof value === 'number') {
    if (unit && sortFor(unit) === 'Int' && !Number.isSafeInteger(value)) fail('invalid_number', 'Whole-unit inputs must be safe integers.');
    sort = Number.isInteger(value) && unit !== 'percent' ? 'Int' : 'Real';
    term = numericLiteral(value);
  } else fail('invalid_value', 'Use a scalar value with a supported type.');
  if (unit && sort !== sortFor(unit) && !(unit === 'percent' && sort === 'Int')) {
    fail('type_mismatch', 'A value does not match its declared unit.');
  }
  return { term, sort, unit, period: metadata.period ?? 'none', literal: !unit };
}
export function numeric(term) {
  if (!['Int', 'Real'].includes(term.sort)) fail('type_mismatch', 'This operation requires a numeric value.');
  return term;
}
export function boolean(term) {
  if (term.sort !== 'Bool') fail('type_mismatch', 'This condition requires a true or false value.');
  return term;
}
export function compatible(a, b) {
  if (a.sort !== b.sort && ![a.sort, b.sort].every((sort) => ['Int', 'Real'].includes(sort))) {
    fail('type_mismatch', 'The expression combines incompatible value types.');
  }
  if (a.unit && b.unit && a.unit !== b.unit) fail('unit_mismatch', 'The expression combines different units.');
  if (!a.literal && !b.literal && !a.contextualPeriod && !b.contextualPeriod && a.period !== b.period) fail('period_mismatch', 'The expression combines different time periods.');
  return { sort: a.sort === 'Real' || b.sort === 'Real' ? 'Real' : a.sort,
    unit: a.unit ?? b.unit, period: a.literal || a.contextualPeriod ? b.period : a.period,
    contextualPeriod: Boolean(a.contextualPeriod && b.contextualPeriod), literal: a.literal && b.literal };
}
export const withTerm = (metadata, term) => ({ ...metadata, term });
export const boolTerm = (term) => ({ sort: 'Bool', unit: 'bool', period: 'none', literal: false, term });
export const cast = (term, sort) => sort === 'Real' && term.sort === 'Int' ? `(to_real ${term.term})` : term.term;
