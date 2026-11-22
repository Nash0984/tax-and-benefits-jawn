import { AppError } from '../errors.js';
import { matches, qcReference, qcUuid, validateReleasedSnapFinding } from './releasedSnapFinding.js';

const unavailable = () => { throw new AppError(409, 'qc_frozen_finding_unavailable',
  'No matching released SNAP underissuance with a valid frozen result was found.'); };
const regionalReturn = `(SELECT to_char(MIN(o.at) AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
  FROM regional_outcomes o WHERE o.agency_id=c.agency_id AND o.case_id=c.id
    AND o.outcome='returned' AND o.at>=t.approved_at)`;
const releasedCase = `FROM cases c
  JOIN transmittals t ON t.agency_id=c.agency_id AND t.id=$3
    AND t.case_ids::jsonb @> jsonb_build_array(c.id)`;
const releasedScope = `c.agency_id=$1 AND c.id=$2 AND c.kind='qc'
  AND c.case_type='Active' AND t.status='released' AND t.approved_at IS NOT NULL`;
const returnQuery = `SELECT ${regionalReturn} AS "regionalReturnAt" ${releasedCase} WHERE ${releasedScope}`;

// Read the frozen round used for the recorded send, not editable case amounts
// or the latest round after a later review. Do not select the federal file or case data.
export const QC_RELEASE_QUERY = `
SELECT c.agency_id AS "sourceAgency", c.id AS "sourceCaseId", c.review_no AS "reviewNo",
       c.sample_month AS "sampleMonth", to_char(c.transmitted_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS "sendRecordedAt",
       t.id AS "releaseId", t.file_hash AS "releaseHash",
       ${regionalReturn} AS "regionalReturnAt",
       r.round, r.item8, r.allotment_cents::text AS "authorizedCents",
       r.error_amount_cents::text AS "varianceCents", r.input_hash AS "inputHash",
       r.rule_set_hash AS "ruleSetHash",
       (SELECT json_agg(e) FROM json_array_elements(r.rule_trace::json) AS e
        WHERE e->>'id' IN ('qc.amount','qc.chosen_allot')) AS trace
${releasedCase}
LEFT JOIN transmittal_review_reservations rr ON rr.agency_id=c.agency_id AND rr.case_id=c.id AND rr.transmittal_id=t.id
JOIN LATERAL (
  SELECT round,item8,allotment_cents,error_amount_cents,input_hash,rule_set_hash,rule_trace
  FROM case_results f WHERE f.agency_id=c.agency_id AND f.case_id=c.id AND f.frozen_at<=t.approved_at
    AND (rr.review_round IS NULL OR f.round=rr.review_round)
  ORDER BY f.round DESC LIMIT 1
) r ON TRUE
WHERE ${releasedScope} AND c.case_number=$4
  AND ((${regionalReturn}) IS NOT NULL OR (c.disposition='1' AND t.approved_at<=c.transmitted_at))
`;

// Port the scoped frozen-round reconciliation from qc_platform, not its mutable workflow.
export function readFrozenSnapUnderissuance(row, { sourceAgency, sourceCaseId, releaseId }) {
  const authorizedCents = typeof row?.authorizedCents === 'string' && /^\d+$/.test(row.authorizedCents)
    ? Number(row.authorizedCents) : NaN;
  const varianceCents = typeof row?.varianceCents === 'string' && /^\d+$/.test(row.varianceCents)
    ? Number(row.varianceCents) : NaN;
  const trace = Array.isArray(row?.trace) ? row.trace : [];
  const amounts = trace.filter((part) => part?.id === 'qc.amount');
  const expected = trace.filter((part) => part?.id === 'qc.chosen_allot');
  const expectedCents = expected[0]?.value;
  const citation = typeof amounts[0]?.citation === 'string' ? amounts[0].citation.trim() : null;
  if (!row || row.sourceAgency !== sourceAgency || row.sourceCaseId !== sourceCaseId || row.releaseId !== releaseId
    || row.item8 !== 3 || amounts.length !== 1 || expected.length !== 1 || amounts[0]?.value !== varianceCents) {
    unavailable();
  }
  return validateReleasedSnapFinding({ source: 'qc_platform', sourceAgency, sourceCaseId, releaseId, releaseHash: row.releaseHash,
    reviewNo: row.reviewNo, sampleMonth: row.sampleMonth, sendRecordedAt: row.sendRecordedAt,
    round: row.round, program: 'SNAP', findingType: 'underissuance', authorizedCents, expectedCents, varianceCents, citation,
    inputHash: row.inputHash, ruleSetHash: row.ruleSetHash });
}

export async function readQcPlatformRelease({ query, sourceAgency, sourceCaseId, releaseId, sourceCaseNumber, checkReturn = false }) {
  if (!matches(qcReference, sourceAgency) || !matches(qcUuid, sourceCaseId) || !matches(qcUuid, releaseId)
    || (!checkReturn && (!matches(qcReference, sourceCaseNumber) || sourceCaseNumber.length > 10))) {
    throw new AppError(400, 'invalid_qc_source', 'Use the QC agency, case and release identifiers and the cross-checked source case number.');
  }
  if (checkReturn) {
    const { rows } = await query(returnQuery, [sourceAgency, sourceCaseId, releaseId]);
    if (rows.length !== 1) unavailable();
    const { regionalReturnAt } = rows[0];
    if (regionalReturnAt !== null && (typeof regionalReturnAt !== 'string' || !Number.isFinite(Date.parse(regionalReturnAt)))) unavailable();
    return { regionalReturnAt };
  }
  const { rows } = await query(QC_RELEASE_QUERY, [sourceAgency, sourceCaseId, releaseId, sourceCaseNumber]);
  if (rows.length !== 1) unavailable();
  if (rows[0].regionalReturnAt) {
    throw new AppError(409, 'qc_review_returned', 'The Regional Office returned this review. Do not start a new follow-up from this upload; reconcile any previous work with the QC and issuance offices.');
  }
  return readFrozenSnapUnderissuance(rows[0], { sourceAgency, sourceCaseId, releaseId });
}
