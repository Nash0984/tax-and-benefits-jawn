const ruleAuthorityRoles = Object.freeze(['issuer', 'administrator']);

const authorityFields = new Set(['role', 'name', 'jurisdiction', 'source']);
const text = (value, limit) => typeof value === 'string' && value.trim().length > 0 && value.length <= limit;

export function inspectRuleAuthorities(record, version, jurisdictionTree) {
  const entries = Array.isArray(version?.authorities) ? version.authorities : [];
  const roles = new Set();
  let invalidEntries = 0;

  for (const entry of entries) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)
      || Object.keys(entry).some((key) => !authorityFields.has(key))
      || !ruleAuthorityRoles.includes(entry.role)
      || !text(entry.name, 200) || !text(entry.source, 2000)
      || !text(entry.jurisdiction, 200) || !jurisdictionTree.has(entry.jurisdiction)
      || !jurisdictionTree.isWithin(record.jurisdiction, entry.jurisdiction)) {
      invalidEntries++;
      continue;
    }
    roles.add(entry.role);
  }

  const missingRoles = ruleAuthorityRoles.filter((role) => !roles.has(role));
  return { missingRoles, invalidEntries, complete: missingRoles.length === 0 && invalidEntries === 0 };
}
