const AGENCY_ID = /^[a-z0-9][a-z0-9-]{1,62}[a-z0-9]$/;
const CASE_ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,79}$/;
const IDEMPOTENCY_KEY = /^[A-Za-z0-9][A-Za-z0-9._:-]{7,127}$/;

function reject(code, message) {
  const error = new Error(message);
  error.code = code;
  return error;
}

/**
 * In-memory adapter for fictional test cases only. It performs no network requests,
 * reads no applicant details, and never writes results to a database.
 */
export function createSyntheticSnapAdapter({ agencyIds = ['synthetic-demo', 'synthetic-alt'] } = {}) {
  if (!Array.isArray(agencyIds) || agencyIds.some((id) => typeof id !== 'string' || !AGENCY_ID.test(id))
    || new Set(agencyIds).size !== agencyIds.length) throw new TypeError('Synthetic adapter agencies must be unique validated IDs.');
  const cases = new Map([
    ['synthetic-demo:synthetic-case-001', 'open'],
    ['synthetic-demo:synthetic-case-002', 'open'],
    ['synthetic-demo:synthetic-case-003', 'closed'],
    ['synthetic-alt:synthetic-case-001', 'open'],
    ['synthetic-alt:synthetic-case-004', 'open'],
  ]);
  for (const agencyId of agencyIds) {
    if (agencyId === 'synthetic-demo' || agencyId === 'synthetic-alt') continue;
    cases.set(`${agencyId}:synthetic-case-001`, 'open');
    cases.set(`${agencyId}:synthetic-case-004`, 'open');
  }
  const receipts = new Map();

  return Object.freeze({
    id: 'synthetic-snap',
    program: 'SNAP',
    environment: 'synthetic',
    async readCase({ agencyId, externalCaseId }) {
      if (typeof agencyId !== 'string' || !AGENCY_ID.test(agencyId)
        || typeof externalCaseId !== 'string' || !CASE_ID.test(externalCaseId)) {
        throw reject('invalid_iee_request', 'Agency and case IDs have an invalid format.');
      }
      const caseStatus = cases.get(`${agencyId}:${externalCaseId}`);
      if (!caseStatus) throw reject('synthetic_case_not_found', 'No synthetic SNAP case has that ID.');
      return { externalCaseId, program: 'SNAP', caseStatus };
    },
    async submitIncomeVerification({ agencyId, externalCaseId, status, idempotencyKey }) {
      if (typeof agencyId !== 'string' || !AGENCY_ID.test(agencyId)
        || typeof externalCaseId !== 'string' || !CASE_ID.test(externalCaseId)
        || !cases.has(`${agencyId}:${externalCaseId}`)) {
        throw reject('synthetic_case_not_found', 'No synthetic SNAP case has that ID.');
      }
      if (!['verified', 'insufficient_evidence'].includes(status)) {
        throw reject('invalid_iee_request', 'The verification status is not supported.');
      }
      if (typeof idempotencyKey !== 'string' || !IDEMPOTENCY_KEY.test(idempotencyKey)) {
        throw reject('invalid_iee_request', 'idempotencyKey has an invalid format.');
      }
      const key = `${agencyId}:${idempotencyKey}`;
      const prior = receipts.get(key);
      if (prior) {
        if (prior.externalCaseId !== externalCaseId || prior.status !== status) {
          throw reject('idempotency_conflict', 'That idempotency key was already used for a different submission.');
        }
        return prior.response;
      }
      const response = Object.freeze({
        externalCaseId,
        program: 'SNAP',
        accepted: true,
        receiptId: `synthetic-receipt-${receipts.size + 1}`,
      });
      receipts.set(key, { externalCaseId, status, response });
      return response;
    },
  });
}
