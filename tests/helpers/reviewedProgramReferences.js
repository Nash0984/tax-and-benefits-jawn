import { PROGRAM_REFERENCES } from '../../src/rules/programReferenceData.js';

export function reviewedProgramReferences(references = PROGRAM_REFERENCES, {
  verifiedAt = '2026-11-06',
  verifiedBy = 'test-reviewer',
  reviewDueOn,
} = {}) {
  return references.map((reference) => {
    const priorEvidence = reference.reviewEvidence ?? {};
    return {
      ...structuredClone(reference),
      reviewEvidence: {
        ...priorEvidence,
        verifiedAt,
        verifiedBy,
        ...(reviewDueOn ? { reviewDueOn } : {}),
      },
    };
  });
}
