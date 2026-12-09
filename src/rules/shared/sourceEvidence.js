const legalBasisRoles = new Set(['sets', 'implements', 'changes', 'explains', 'excepts']);
const legalBasisFields = new Set([
  'citation', 'url', 'locator', 'quote', 'quote_sha256', 'role', 'role_detail',
  'document_id', 'document_type', 'retrieved_at', 'reviewed_by', 'role_note', 'document_sha256',
]);
const text = (value, limit) => typeof value === 'string' && value.trim().length > 0 && value.length <= limit;

/**
 * Validate the installed rule-record source shape without assigning agency roles
 * that the first-party format does not encode. Whole-file integrity is enforced
 * by release-lock.json and manifest.json SHA-256 digests, not per-quote hashes.
 */
export function inspectRuleSources(record, version) {
  const legalBasis = Array.isArray(version?.legal_basis) ? version.legal_basis : [];
  const sourceRoles = new Set();
  let invalidEntries = 0;
  let hasPrimaryQuote = false;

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
    if (hasQuote && !text(entry.quote, 20000)) {
      invalidEntries++;
      continue;
    }
    if (hasQuote) hasPrimaryQuote = true;
  }

  const missingLegalBasis = legalBasis.length === 0;
  const missingPrimaryQuote = version?.evidence?.tier === 0 && !hasPrimaryQuote;
  return {
    status: invalidEntries ? 'invalid' : missingLegalBasis || missingPrimaryQuote ? 'incomplete' : 'valid',
    agency: record?.agency ?? null,
    legalBasisCount: legalBasis.length,
    sourceRoles: [...sourceRoles].sort(),
    hasPrimaryQuote: version?.evidence?.tier === 0 ? hasPrimaryQuote : null,
    invalidEntries,
    missingLegalBasis,
    missingPrimaryQuote,
  };
}
