import { evidenceHash } from '../rules/partnerEvaluationSnapshot.js';
import { AppError } from '../errors.js';
import { createHash } from 'node:crypto';
import { canonicalJson } from '../partners/canonicalJson.js';

// These exact agency bindings identify the operating authority, never a recipient
// for external transmission. The dated dollar amounts come from stored references.
const bindings = {
  DE: ['delaware-demo', 'SNAP food assistance', 'Delaware Department of Health and Social Services, Division of Social Services', 'https://dhss.delaware.gov/dss/division-of-social-services/snap/'],
  DC: ['district-of-columbia-demo', 'SNAP food assistance', 'DC Department of Human Services, Economic Security Administration', 'https://dhs.dc.gov/service/supplemental-nutrition-assistance-program-snap'],
  VA: ['virginia-demo', 'SNAP food assistance', 'Virginia Department of Social Services and local departments of social services', 'https://www.dss.virginia.gov/relief/food-assistance/snap/'],
  WA: ['washington-demo', 'Basic Food (SNAP)', 'Washington State Department of Social and Health Services', 'https://www.dshs.wa.gov/family-food-and-housing-services/food-assistance/basic-food-benefits'],
  OR: ['oregon-demo', 'SNAP food assistance', 'Oregon Department of Human Services', 'https://www.oregon.gov/odhs/food/pages/snap.aspx'],
};

const descriptions = [
  ['federalSnapGrossLimit', 'Federal regular gross-income standard', '7 CFR 273.9(a); 7 CFR 273.9(a)(3)'],
  ['jurisdictionSnapGrossLimit', 'Published jurisdiction gross-income standard', '7 CFR 273.2(j); see the attached jurisdiction table'],
];
const scope = 'Gross-income comparisons only. Neither result establishes categorical eligibility, SNAP eligibility, or a denial.';
const parameters = descriptions.map(([name, label]) => ({
  name, label, type: 'Int', minimum: 1, editableByApplicant: false, role: 'policy_parameter',
}));

export function createSnapInterviewPolicy({ agencyId, stateCode, readJurisdiction, readFederal }) {
  const binding = Object.hasOwn(bindings, stateCode) ? bindings[stateCode] : null;
  if (binding?.[0] !== agencyId) return null;
  const [, name, authorityName, url] = binding;
  const dateFormat = new Intl.DateTimeFormat('en-CA', {
    timeZone: ['OR', 'WA'].includes(stateCode) ? 'America/Los_Angeles' : 'America/New_York',
    year: 'numeric', month: '2-digit', day: '2-digit',
  });
  const authority = Object.freeze({ name: authorityName, url });
  const programCode = `${stateCode.toLowerCase()}_snap`;
  const id = `resident-${programCode}-published-income-v1`;
  const rules = descriptions.map(([parameter, ruleName, statutoryCitation], index) => ({
    key: `${id}:${index}`, id: `${id}:${index}`, ruleName, statutoryCitation, description: scope,
    z3Logic: `(assert (<= monthlyGrossIncome ${parameter}))`,
  }));
  const definition = {
    id, programCode, jurisdictionCode: stateCode, legalCoverage: scope, rules, encodings: rules,
    requiredFacts: [{ name: 'monthlyGrossIncome', type: 'Int', minimum: 0, editableByApplicant: true,
      role: 'reported_case_fact' }, ...parameters],
    current: true, executionIssue: null, scopeIssue: null, manualRules: [], intakeOnly: true,
  };
  const packageValue = Object.freeze({ ...definition, hash: evidenceHash(definition) });
  const { encodings, ...summary } = packageValue;

  function references(date) {
    const jurisdiction = readJurisdiction?.(date);
    const federal = readFederal?.(stateCode, date);
    return jurisdiction && federal ? { jurisdiction, federal } : null;
  }
  function forDate(date) {
    return references(date) ? { code: 'SNAP', name, packageId: id, programCode, authority } : null;
  }
  function forFiling(date, householdSize) {
    const matched = references(date);
    if (!matched) throw new AppError(409, 'benefit_interview_policy_unavailable',
      'Your draft is still saved. Both dated SNAP income tables are required before this test application can be filed.');
    const { federal, jurisdiction } = matched;
    const largeHousehold = Math.max(0, householdSize - 8);
    if (largeHousehold && !Number.isSafeInteger(jurisdiction.eachAdditionalMember)) {
      throw new AppError(409, 'benefit_interview_policy_unavailable',
        'Your draft is still saved. The dated jurisdiction table does not cover this household size.');
    }
    const federalTable = federal.grossMonthlyIncomeLimit;
    return {
      authority, jurisdictionCode: stateCode, packageId: id, packageHash: packageValue.hash,
      policyDate: date, householdSize, scope,
      parameters: {
        federalSnapGrossLimit: federalTable.bySize[Math.min(householdSize, 8)] + largeHousehold * federalTable.eachAdditionalMember,
        jurisdictionSnapGrossLimit: jurisdiction.grossMonthlyBySize[Math.min(householdSize, 8) - 1]
          + (largeHousehold ? largeHousehold * jurisdiction.eachAdditionalMember : 0),
      },
      federal: { id: federal.id, ...federal.effective, sources: federal.sources,
        hash: createHash('sha256').update(canonicalJson(federal)).digest('hex') },
      jurisdiction: { id: jurisdiction.id, from: jurisdiction.effectiveFrom,
        to: jurisdiction.effectiveTo ?? jurisdiction.reviewedOn, sources: jurisdiction.sources, hash: jurisdiction.snapshotHash },
    };
  }
  return { packageValue, packageSummary: { ...summary, ruleCount: rules.length }, forDate, forFiling,
    policyDate: (instant) => dateFormat.format(instant) };
}
