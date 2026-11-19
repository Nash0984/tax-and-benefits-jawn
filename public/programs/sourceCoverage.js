import { matchesSourceJurisdiction } from './jurisdiction.js';

function requiredText(value, description) {
  if (typeof value !== 'string' || !value.trim()) {
    throw new TypeError(`Program source coverage is missing ${description}.`);
  }
  return value.trim();
}

export function listSourceCoverage(families) {
  if (!Array.isArray(families)) throw new TypeError('Program source coverage must be a family list.');
  return families.flatMap((family) => {
    const familyId = requiredText(family?.id, 'a family ID');
    const familyName = requiredText(family?.name, `a name for ${familyId}`);
    const category = requiredText(family?.category, `a category for ${familyId}`);
    if (!Array.isArray(family.sourceWorkflows)) {
      throw new TypeError(`Program source coverage is missing workflows for ${familyId}.`);
    }
    return family.sourceWorkflows.map((workflow) => ({
      id: requiredText(workflow?.id, `a source ID for ${familyId}`),
      familyId,
      familyName,
      category,
      programCode: requiredText(workflow?.programCode, `a program code for ${familyId}`),
      jurisdictionCode: requiredText(workflow?.jurisdictionCode, `a jurisdiction code for ${familyId}`).toUpperCase(),
      effectiveFrom: typeof workflow.effectiveFrom === 'string' && workflow.effectiveFrom.trim()
        ? workflow.effectiveFrom.trim() : null,
      manualReviewRequired: workflow.manualReviewRequired === true,
    }));
  }).sort((a, b) =>
    a.familyName.localeCompare(b.familyName)
    || a.jurisdictionCode.localeCompare(b.jurisdictionCode)
    || a.programCode.localeCompare(b.programCode));
}

export function filterSourceCoverage(entries, families, { query = '', familyId = '', jurisdiction = '', category = '' } = {}) {
  const normalizedQuery = String(query).trim().toLocaleLowerCase();
  const categoryByFamily = new Map(families.map((family) => [family.id, family.category]));
  return entries.filter((entry) =>
    (!familyId || entry.familyId === familyId)
    && (!category || categoryByFamily.get(entry.familyId) === category)
    && matchesSourceJurisdiction({ jurisdictionCode: entry.jurisdictionCode }, jurisdiction)
    && (!normalizedQuery || [
      entry.familyName,
      entry.programCode,
      entry.jurisdictionCode,
      entry.effectiveFrom,
    ].filter(Boolean).join(' ').toLocaleLowerCase().includes(normalizedQuery)));
}

export function sourceJurisdictionLabel(value) {
  const code = String(value || '').trim().toUpperCase();
  if (!code) return 'Jurisdiction not provided';
  if (code === 'US' || code === 'FEDERAL') return `Federal (${code})`;
  const localNames = { CHI: 'Chicago', COOK: 'Cook County', NYC: 'New York City', PHL: 'Philadelphia' };
  if (localNames[code]) return `${localNames[code]} (${code})`;
  try {
    const name = new Intl.DisplayNames(['en'], { type: 'region' }).of(code);
    return name && name !== code ? `${name} (${code})` : code;
  } catch {
    return code;
  }
}
