import { AppError } from '../errors.js';
import { sameCode } from '../identifiers/codeIdentity.js';

export const qcUuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
export const qcReference = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,119}$/;
const digest = /^[0-9a-f]{64}$/;
const month = /^\d{4}-(0[1-9]|1[0-2])$/;
const systemId = /^[a-z][a-z0-9_]{1,59}$/;
export const isCents = (value) => Number.isSafeInteger(value) && value >= 0;
export const matches = (pattern, value) => typeof value === 'string' && pattern.test(value);

// The receiving system uses this allow-listed shape regardless of the agency's
// QC vendor, connector, transport, or source record format.
export function validateReleasedSnapFinding(input) {
  const fields = ['source', 'sourceAgency', 'sourceCaseId', 'releaseId', 'releaseHash', 'reviewNo', 'sampleMonth',
    'sendRecordedAt', 'round', 'program', 'findingType', 'authorizedCents', 'expectedCents', 'varianceCents',
    'citation', 'inputHash', 'ruleSetHash'];
  const valid = input && Object.keys(input).length === fields.length && fields.every((field) => Object.hasOwn(input, field))
    && matches(systemId, input.source) && [input.sourceAgency, input.sourceCaseId, input.releaseId, input.reviewNo]
      .every((value) => matches(qcReference, value))
    && [input.releaseHash, input.inputHash, input.ruleSetHash].every((value) => matches(digest, value))
    && sameCode(input.program, 'SNAP') && input.findingType === 'underissuance'
    && Number.isSafeInteger(input.round) && input.round > 0 && matches(month, input.sampleMonth)
    && typeof input.sendRecordedAt === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(input.sendRecordedAt)
    && Number.isFinite(Date.parse(input.sendRecordedAt)) && new Date(input.sendRecordedAt).toISOString() === input.sendRecordedAt
    && [input.authorizedCents, input.expectedCents, input.varianceCents].every(isCents)
    && input.varianceCents > 0 && input.expectedCents - input.authorizedCents === input.varianceCents
    && typeof input.citation === 'string' && input.citation.trim().length > 0
    && input.citation.length <= 500 && !/[\u0000-\u001f\u007f]/.test(input.citation);
  if (!valid) throw new AppError(409, 'qc_frozen_finding_unavailable',
    'No matching released SNAP underissuance with a valid frozen result was found.');
  return Object.freeze(Object.fromEntries(fields.map((field) => [field, input[field]])));
}

export function reconcileQcIssuance(finding, evidence) {
  if (!isCents(evidence.originalIssuedCents) || !isCents(evidence.supplementalIssuedCents)
    || !matches(qcReference, evidence.reference) || evidence.reviewedIssuanceRecord !== true) {
    throw new AppError(400, 'qc_issuance_evidence_required', 'Record both amounts, a payment-ledger reference and confirm you inspected the issuance record.');
  }
  if (evidence.originalIssuedCents !== finding.authorizedCents
    || evidence.supplementalIssuedCents !== finding.varianceCents) {
    throw new AppError(409, 'qc_issuance_amount_mismatch',
      'The recorded original and supplemental payments do not reconcile to the frozen review. Check the sampled month and the issuance record.');
  }
  return { originalIssuedCents: evidence.originalIssuedCents, supplementalIssuedCents: evidence.supplementalIssuedCents,
    reference: evidence.reference };
}
