import { createHash } from 'node:crypto';

const legalBasisRoles = new Set(['sets', 'implements', 'changes', 'explains', 'excepts']);
const legalBasisFields = new Set([
  'citation', 'url', 'locator', 'quote', 'quote_sha256', 'role', 'role_detail',
  'document_id', 'document_type', 'retrieved_at', 'reviewed_by', 'role_note', 'document_sha256',
]);
const text = (value, limit) => typeof value === 'string' && value.trim().length > 0 && value.length <= limit;
const sha256 = (value) => createHash('sha256').update(value).digest('hex');

/**
 * Validate the installed rule-record source shape without assigning agency roles
 * that the first-party format does not encode.
 */
export function inspectRuleSources(record, version) {
  const legalBasis = Array.isArray(version?.legal_basis) ? version.legal_basis : [];
  const sourceRoles = new Set();
  let invalidEntries = 0;
  let verifiedQuote = false;

  if (version?.evidence?.tier !== 0 && version?.evidence?.tier !== 1
    && version?.evidence?.tier !== 2 && version?.evidence?.tier !== 3) invalidEntries++;
  if (record?.agency !== undefined && !text(record.agency, 200)) invalidEntries++;

  for (const entry of legalBasis) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)
      || Object.keys(entry).some((key) => !legalBasisFields.has(key))
      || !text(entry.citation, 2000) || !legalBasisRoles.has(entry.role)) {
      invalidEntries++;
      continue;
    }
    sourceRoles.add(entry.role);
    const hasQuote = Object.hasOwn(entry, 'quote');
    const hasQuoteHash = Object.hasOwn(entry, 'quote_sha256');
    if (hasQuote !== hasQuoteHash || hasQuote && (!text(entry.quote, 20000)
      || !/^[a-f0-9]{64}$/.test(entry.quote_sha256)
      || sha256(entry.quote) !== entry.quote_sha256)) {
      invalidEntries++;
      continue;
    }
    if (hasQuote && hasQuoteHash) verifiedQuote = true;
  }

  const missingLegalBasis = legalBasis.length === 0;
  const missingPrimaryQuote = version?.evidence?.tier === 0 && !verifiedQuote;
  return {
    status: invalidEntries ? 'invalid' : missingLegalBasis || missingPrimaryQuote ? 'incomplete' : 'valid',
    agency: record?.agency ?? null,
    legalBasisCount: legalBasis.length,
    sourceRoles: [...sourceRoles].sort(),
    primaryQuoteVerified: version?.evidence?.tier === 0 ? verifiedQuote : null,
    invalidEntries,
    missingLegalBasis,
    missingPrimaryQuote,
  };
}
