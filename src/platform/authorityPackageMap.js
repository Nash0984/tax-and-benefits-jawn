export const AUTHORITY_PACKAGE_LEVELS = Object.freeze([
  'federal_baseline',
  'federal_state_varies',
  'jurisdiction_overlay',
  'jurisdiction_specific',
  'unmapped',
]);

export const AUTHORITY_PACKAGE_LEVEL_LABELS = Object.freeze({
  federal_baseline: 'Federal program baseline',
  federal_state_varies: 'Federal authority, state variation',
  jurisdiction_overlay: 'Jurisdiction option overlay',
  jurisdiction_specific: 'Jurisdiction-specific rule',
  unmapped: 'Needs package mapping',
});

const PROGRAM_IDENTIFIERS = Object.freeze([
  { code: 'SNAP', slug: 'snap', pattern: /\bsnap\b/i },
  {
    code: 'MEDICAID',
    slug: 'medicaid',
    pattern: /\bmedicaid\b|\bmedi[\s-]?cal\b|\bmedical assistance\b/i,
  },
  { code: 'CHIP', slug: 'chip', pattern: /\bchip\b/i },
  { code: 'TANF', slug: 'tanf', pattern: /\btanf\b/i },
  {
    code: 'ACA_PTC',
    slug: 'aca-ptc',
    pattern: /\baca\s*\/\s*ptc\b|\bpremium tax credit\b/i,
  },
]);

const RELATIONSHIPS = Object.freeze({
  federal: 'federal_baseline',
  option: 'state_option_override',
  jurisdictionSpecific: 'state_specific_program_rule',
});

function slug(value) {
  return String(value)
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

function programIdentifiers(program) {
  const value = String(program || '');
  return PROGRAM_IDENTIFIERS
    .filter(({ pattern }) => pattern.test(value))
    .map(({ code, slug: programSlug }) => ({ code, slug: programSlug }));
}

/**
 * Creates a candidate package placement from existing source-register labels.
 * It does not validate a legal rule, change its verification tier, or activate it.
 */
export function buildAuthorityPackagePlacement({
  program,
  jurisdiction,
  baselineRelationship,
}) {
  const rawProgram = String(program || '');
  const rawJurisdiction = String(jurisdiction || '');
  const relationship = String(baselineRelationship || '').trim().toLowerCase();
  const normalizedJurisdiction = rawJurisdiction.trim().toLowerCase();
  const isFederal = normalizedJurisdiction === 'federal';
  const isFederalStateVaries = /^federal\s*\/\s*state[\s-]*varies$/.test(normalizedJurisdiction);
  const programScopes = programIdentifiers(rawProgram);
  const isGroupedJurisdiction = !isFederal
    && !isFederalStateVaries
    && rawJurisdiction.includes('/');

  let level = 'unmapped';
  if (isFederalStateVaries) {
    level = 'federal_state_varies';
  } else if (isFederal && relationship.startsWith(RELATIONSHIPS.federal)) {
    level = 'federal_baseline';
  } else if (!isFederal && relationship.startsWith(RELATIONSHIPS.option)) {
    level = 'jurisdiction_overlay';
  } else if (!isFederal && relationship.startsWith(RELATIONSHIPS.jurisdictionSpecific)) {
    level = 'jurisdiction_specific';
  }

  const jurisdictionSlug = isFederal
    ? 'us'
    : isFederalStateVaries
      ? 'federal-state-varies'
      : slug(rawJurisdiction);
  const packages = level === 'unmapped'
    ? []
    : programScopes.map(({ code, slug: programSlug }) => ({
      id: level === 'federal_baseline'
        ? `federal/${programSlug}`
        : level === 'federal_state_varies'
          ? `federal-state-varies/${programSlug}`
          : `jurisdictions/${jurisdictionSlug}/${programSlug}`,
      programCode: code,
      programLabel: code === 'ACA_PTC' ? 'ACA / Premium Tax Credit' : code,
      jurisdiction: rawJurisdiction,
      level,
      relationship: level === 'federal_baseline'
        ? 'baseline'
        : level === 'jurisdiction_overlay'
          ? 'candidate_overlay'
          : level === 'jurisdiction_specific'
            ? 'jurisdiction_specific'
            : 'state_variation_not_resolved',
      inheritsFrom: level === 'jurisdiction_overlay'
        ? [`federal/${programSlug}`]
        : [],
    }));

  let mappingStatus = 'candidate_only';
  if (level === 'unmapped') {
    mappingStatus = 'needs_mapping';
  } else if (programScopes.length === 0) {
    mappingStatus = 'needs_program_mapping';
  } else if (isGroupedJurisdiction) {
    mappingStatus = 'needs_jurisdiction_mapping';
  } else if (isFederalStateVaries) {
    mappingStatus = 'state_variation_not_resolved';
  }

  let note = 'Candidate grouping uses only the register labels; it is not a verified rule mapping.';
  if (programScopes.length > 1) {
    note = 'This source names multiple programs; each candidate points to a separate program package. Their rule logic is not combined.';
  } else if (programScopes.length === 0) {
    note = 'The source is retained, but its program label does not identify a single program package.';
  } else if (isGroupedJurisdiction) {
    note = 'The original grouped jurisdiction label is preserved; this mapping does not split it into individual jurisdictions.';
  } else if (isFederalStateVaries) {
    note = 'The source indicates state variation but does not identify which jurisdiction options apply.';
  } else if (level === 'unmapped') {
    note = 'The existing relationship label is insufficient to place this source in the candidate package tree.';
  }

  return {
    version: 'authority-package-map-v1',
    level,
    levelLabel: AUTHORITY_PACKAGE_LEVEL_LABELS[level],
    mappingStatus,
    programCodes: programScopes.map(({ code }) => code),
    packages,
    inheritsFrom: [...new Set(packages.flatMap((item) => item.inheritsFrom))],
    sourceLabels: {
      program: rawProgram,
      jurisdiction: rawJurisdiction,
      baselineRelationship: String(baselineRelationship || ''),
    },
    sourceFields: ['program', 'jurisdiction', 'baseline_relationship'],
    executable: false,
    rulesActivated: false,
    note,
  };
}
