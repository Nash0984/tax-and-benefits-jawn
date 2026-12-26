import { validRuleDate } from './dates.js';

const legalBasisRoles = new Set(['sets', 'implements', 'changes', 'explains', 'excepts']);
const legalBasisFields = new Set([
  'citation', 'url', 'locator', 'quote', 'quote_sha256', 'role', 'role_detail',
  'document_id', 'document_type', 'retrieved_at', 'reviewed_by', 'role_note', 'document_sha256',
]);
// The rules repository says this in a version's notes when it is an app's own setting or sample, not law.
const NO_LAW_SETS_IT = /\bno law (?:read here )?(?:sets|gives|is cited for)\b/i;
const text = (value, limit) => typeof value === 'string' && value.trim().length > 0 && value.length <= limit;

/**
 * Validate the installed rule-record source shape without assigning agency roles
 * that the first-party format does not encode. Whole-file integrity is enforced
 * by release-lock.json and manifest.json SHA-256 digests, not per-quote hashes.
 */
export function inspectRuleSources(record, version) {
  const legalBasis = Array.isArray(version?.legal_basis) ? version.legal_basis : [];
  const versionEvidence = version?.evidence;
  const sourceRoles = new Set();
  let invalidEntries = 0;
  let hasPrimaryQuote = false;

  // The source format no longer records an evidence tier. A record that still has one must use 0 to 3.
  if (version?.evidence?.tier !== undefined && ![0, 1, 2, 3].includes(version.evidence.tier)) invalidEntries++;
  if (record?.agency !== undefined && !text(record.agency, 200)) invalidEntries++;
  if (versionEvidence?.verified_at !== undefined && !validRuleDate(versionEvidence.verified_at)) invalidEntries++;
  if (versionEvidence?.verified_by !== undefined && !text(versionEvidence.verified_by, 2000)) invalidEntries++;
  if (versionEvidence?.review_due_on !== undefined && !validRuleDate(versionEvidence.review_due_on)) invalidEntries++;

  for (const entry of legalBasis) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)
      || Object.keys(entry).some((key) => !legalBasisFields.has(key))
      || !text(entry.citation, 2000) || !legalBasisRoles.has(entry.role)) {
      invalidEntries++;
      continue;
    }
    sourceRoles.add(entry.role);
    const hasQuote = Object.hasOwn(entry, 'quote');
    if (hasQuote && !text(entry.quote, 20000)) {
      invalidEntries++;
      continue;
    }
    if (hasQuote) hasPrimaryQuote = true;
  }

  const missingLegalBasis = legalBasis.length === 0;
  const missingPrimaryQuote = version?.evidence?.tier === 0 && !hasPrimaryQuote;
  const noReviewRecorded = !validRuleDate(versionEvidence?.verified_at)
    || !text(versionEvidence?.verified_by, 2000);
  // There is no law to review an app setting against, so it is not waiting for a review.
  const appSetting = noReviewRecorded && NO_LAW_SETS_IT.test(version?.notes ?? '');
  return {
    status: invalidEntries ? 'invalid'
      : missingLegalBasis || missingPrimaryQuote ? 'incomplete' : 'valid',
    agency: record?.agency ?? null,
    legalBasisCount: legalBasis.length,
    sourceRoles: [...sourceRoles].sort(),
    hasPrimaryQuote: [0, undefined].includes(version?.evidence?.tier) ? hasPrimaryQuote : null,
    invalidEntries,
    missingLegalBasis,
    missingPrimaryQuote,
    missingReviewEvidence: noReviewRecorded && !appSetting,
    appSetting,
    verifiedAt: validRuleDate(versionEvidence?.verified_at) ? versionEvidence.verified_at : null,
    verifiedBy: text(versionEvidence?.verified_by, 2000) ? versionEvidence.verified_by.trim() : null,
    reviewDueOn: versionEvidence?.review_due_on ?? null,
  };
}
