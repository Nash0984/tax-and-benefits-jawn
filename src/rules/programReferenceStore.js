import { evidenceHash } from './partnerEvaluationSnapshot.js';
import { PROGRAM_REFERENCES } from './programReferenceData.js';
import { loadParameterCandidates } from './programReferenceCandidates.js';
import {
  assessProgramReferenceCurrentness, programReferenceSelector, validPolicyDate, validateProgramReferences, withoutReplaced,
} from './programReferencePolicy.js';
import { isUsableCurrentness } from './shared/currentness.js';

export { loadParameterCandidates, programReferenceSelector, validPolicyDate, validateProgramReferences };

export function createProgramReferenceStore({
  references = PROGRAM_REFERENCES,
  candidates = loadParameterCandidates(),
  clock = () => new Date(),
} = {}) {
  validateProgramReferences(references);
  const published = new Map(references.map((reference) => [reference.id, {
    reference: structuredClone(reference),
    contentHash: evidenceHash(reference),
  }]));
  const stagedBatches = candidates.map((batch) => ({
    batch: structuredClone(batch),
    contentHash: evidenceHash(batch),
  }));

  function reviewedReferences() {
    return [...published.values()].map(({ reference, contentHash }) => {
      if (evidenceHash(reference) !== contentHash) {
        throw new TypeError('Reviewed program reference integrity check failed.');
      }
      return structuredClone(reference);
    });
  }

  function currentnessRecords({ asOf = clock().toISOString().slice(0, 10) } = {}) {
    if (!validPolicyDate(asOf)) throw new TypeError('Choose a valid program reference currentness date.');
    const rows = reviewedReferences().map((reference) => ({ reference, conflicting: false }));
    for (const row of rows) {
      const selector = JSON.stringify(programReferenceSelector(row.reference.program, row.reference));
      const overlapsAsOf = rows.filter((candidate) =>
        JSON.stringify(programReferenceSelector(candidate.reference.program, candidate.reference)) === selector
        && candidate.reference.from <= asOf && asOf <= candidate.reference.through
        && (candidate.reference.status === undefined || candidate.reference.status === 'active'
          || candidate.reference.status === 'withdrawn' && candidate.reference.withdrawnOn > asOf));
      const inForce = withoutReplaced(overlapsAsOf, ({ reference }) => reference);
      for (const replaced of overlapsAsOf) replaced.replaced = !inForce.includes(replaced);
      if (inForce.length > 1) {
        for (const conflict of inForce) conflict.conflicting = true;
      }
    }
    return rows.map(({ reference, conflicting, replaced }) => ({
      reference,
      currentness: assessProgramReferenceCurrentness(reference, {
        asOf, conflicting, ...(replaced ? { status: 'retired' } : {}),
      }),
    }));
  }

  function resolve(program, selector, date) {
    if (!validPolicyDate(date)) return { status: 'invalid_date' };
    const selected = programReferenceSelector(program, selector);
    const matches = [...published.values()].filter(({ reference }) =>
      JSON.stringify(programReferenceSelector(reference.program, reference)) === JSON.stringify(selected));
    if (!matches.length) return { status: 'missing_reference' };
    const available = [];
    for (const { reference, contentHash } of matches) {
      if (evidenceHash(reference) !== contentHash
        || reference.program !== program
        || Object.entries(selector).some(([key, value]) => reference[key] !== value)) {
        return { status: 'invalid_reference' };
      }
      if (reference.from <= date && date <= reference.through) {
        available.push({ ...structuredClone(reference), contentHash });
      }
    }
    const inForce = withoutReplaced(available);
    if (inForce.length > 1) return { status: 'ambiguous' };
    if (!inForce.length) return { status: 'outside_period' };
    const reference = inForce[0];
    const currentness = assessProgramReferenceCurrentness(reference, {
      asOf: clock().toISOString().slice(0, 10),
      effectiveOn: date,
    });
    return isUsableCurrentness(currentness.status)
      ? { status: 'available', reference, currentness }
      : { status: currentness.status, reference, currentness };
  }

  function staged() {
    const batches = stagedBatches.map(({ batch, contentHash }) => {
      if (evidenceHash(batch) !== contentHash) {
        throw new TypeError('Program parameter candidate integrity check failed.');
      }
      return structuredClone(batch);
    });
    return { status: 'candidate_only', batches };
  }

  return Object.freeze({ resolve, staged, reviewedReferences, currentnessRecords });
}
