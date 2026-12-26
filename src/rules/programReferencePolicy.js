import { assessPolicyCurrentness, reviewMark } from './shared/currentness.js';

const referenceValueCount = {
  'state-plan-income-authority': 3,
  'monthly-gross-cents': 8,
  'last-30-days-gross-cents': 6,
  'federal-poverty-percent': 1,
  'annual-household-cents': 9,
  'tax-year-magi-cents': 2,
  'tax-year-state-tax-forgiveness': 1,
  'tax-year-local-wage-tax-withholding-cents': 1,
  'verified-program-participation': 1,
  'expansion-adult-group-status': 1,
  'cumulative-months': 1,
  'monthly-countable-cents': 1,
};

export const validPolicyDate = (value) => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
  && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;

export const programReferenceSelector = (program, { key, layer, jurisdiction, basis }) =>
  [program, key, layer, jurisdiction, basis];

function validAuthority(authority) {
  try {
    const url = new URL(authority.url);
    return url.protocol === 'https:' && !url.username && !url.password
      && [authority.authority, authority.citation].every((part) => typeof part === 'string' && part.length > 3);
  } catch { return false; }
}

function validReviewEvidence(evidence) {
  if (!evidence || typeof evidence !== 'object' || Array.isArray(evidence)
    || Object.keys(evidence).some((key) => !['verifiedAt', 'verifiedBy', 'reviewDueOn'].includes(key))) return false;
  return validPolicyDate(evidence.verifiedAt)
    && typeof evidence.verifiedBy === 'string' && evidence.verifiedBy.trim().length > 0
    && evidence.verifiedBy.length <= 200 && !/[\u0000-\u001f\u007f]/.test(evidence.verifiedBy)
    && (evidence.reviewDueOn === undefined || validPolicyDate(evidence.reviewDueOn));
}

function validReference(reference) {
  return reference && ['id', 'program', 'key', 'layer', 'jurisdiction', 'basis'].every((field) => typeof reference[field] === 'string')
    && /^[a-z0-9-]+$/.test(reference.id)
    && /^[A-Z_]+$/.test(reference.program)
    && /^[a-z-]+$/.test(reference.key) && /^[a-z0-9-]+$/.test(reference.basis)
    && ['federal', 'federal-area', 'state', 'city'].includes(reference.layer)
    && /^[A-Z-]+$/.test(reference.jurisdiction) && (reference.layer === 'federal') === (reference.jurisdiction === 'US')
    && validPolicyDate(reference.from) && validPolicyDate(reference.through) && reference.from <= reference.through
    && Array.isArray(reference.values) && reference.values.length === referenceValueCount[reference.basis]
    && reference.values.every((value) => Number.isSafeInteger(value) && value >= 0 && value <= 1_000_000_000)
    && validAuthority(reference.authority)
    && (reference.status === undefined || ['active', 'withdrawn', 'retired', 'draft'].includes(reference.status))
    && (reference.status === 'withdrawn'
      ? validPolicyDate(reference.withdrawnOn)
      : reference.withdrawnOn === undefined)
    && (reference.reviewEvidence === undefined || validReviewEvidence(reference.reviewEvidence))
    && (reference.untilReplaced === undefined || reference.untilReplaced === true)
    && (reference.figuresYear === undefined || reference.untilReplaced === true
      && Number.isSafeInteger(reference.figuresYear) && reference.figuresYear < Number(reference.from.slice(0, 4)));
}

/**
 * Leaves out rows kept only until a newer figure arrives, once a newer row covers the same date.
 * Pass rows for one table and one date.
 */
export function withoutReplaced(rows, referenceOf = (row) => row) {
  const lasting = rows.filter((row) => !referenceOf(row).untilReplaced);
  return lasting.length ? lasting : rows;
}

export function validateProgramReferences(references) {
  if (!Array.isArray(references)) throw new TypeError('Expected a list of verified program references.');
  const ids = new Set();
  for (const reference of references) {
    if (!validReference(reference)) throw new TypeError(`Invalid verified program reference: ${reference?.id ?? '(missing ID)'}.`);
    if (ids.has(reference.id)) throw new TypeError(`Duplicate verified program reference ID: ${reference.id}.`);
    ids.add(reference.id);
  }
}

export function assessProgramReferenceCurrentness(reference, {
  asOf,
  effectiveOn = asOf,
  conflicting = false,
  status = reference?.status ?? 'active',
  withdrawnOn = reference?.withdrawnOn,
  reviewEvidence = reference?.reviewEvidence,
} = {}) {
  // A table needs a source to answer. A missing review only marks the answer.
  const sourceEvidenceStatus = !validAuthority(reference?.authority) ? 'incomplete'
    : reviewEvidence === undefined || validReviewEvidence(reviewEvidence) ? 'valid' : 'invalid';
  const recorded = sourceEvidenceStatus === 'valid' ? reviewEvidence : undefined;
  return assessPolicyCurrentness({
    status,
    effective: { from: reference?.from, to: reference?.through },
    asOf,
    effectiveOn,
    conflicting,
    sourceEvidenceStatus,
    verifiedAt: recorded?.verifiedAt ?? null,
    verifiedBy: recorded?.verifiedBy.trim() ?? null,
    reviewDueOn: recorded?.reviewDueOn ?? null,
    withdrawnOn,
  });
}

/**
 * The marks for a case output that used dated tables: no recorded review, and
 * figures carried over from an earlier year. They are worked out when the
 * output is read, so they never change a stored snapshot or its hash.
 */
export function referenceMarks(...bases) {
  const references = bases.flatMap((basis) => basis?.references ?? []);
  const carried = references.find(({ figuresYear }) => figuresYear);
  const year = carried?.from.slice(0, 4);
  return {
    ...reviewMark(references.some(({ reviewEvidence }) => !reviewEvidence)),
    ...(carried ? { figuresNote: `This uses the ${carried.figuresYear} figures, carried into ${year}. `
      + `Check whether the ${year} figures are out before relying on a result near the limit.` } : {}),
  };
}

/** The same marks for a saved evaluation or notice input. */
export const caseInputMarks = (input) =>
  referenceMarks(input?.datedReferenceInput?.basis, input?.policyBinding?.snapshot);
