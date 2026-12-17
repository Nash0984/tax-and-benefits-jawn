import { evidenceHash } from './partnerEvaluationSnapshot.js';
import { PROGRAM_REFERENCES } from './programReferenceData.js';
import { loadParameterCandidates } from './programReferenceCandidates.js';
import { programReferenceSelector, validPolicyDate, validateProgramReferences } from './programReferencePolicy.js';

export { loadParameterCandidates, programReferenceSelector, validPolicyDate, validateProgramReferences };

export function createProgramReferenceStore({
  references = PROGRAM_REFERENCES,
  candidates = loadParameterCandidates(),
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
    if (available.length > 1) return { status: 'ambiguous' };
    return available.length === 1 ? { status: 'available', reference: available[0] } : { status: 'outside_period' };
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

  return Object.freeze({ resolve, staged, reviewedReferences });
}
