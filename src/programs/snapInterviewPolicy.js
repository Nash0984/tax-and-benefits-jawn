import { evidenceHash } from '../rules/partnerEvaluationSnapshot.js';
import { AppError } from '../errors.js';
import { createHash } from 'node:crypto';
import { canonicalJson } from '../partners/canonicalJson.js';
import { findRuleSet } from '../calculation/snapRules.js';
import { calculationErrorKind, valueForSize } from '../calculation/calculateSnapBenefit.js';
import { grossMonthlyIncomeLimitForSize } from '../rules/jurisdictionIncomeRules.js';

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
const scope = 'This workflow calculates SNAP gross/net income tests, deductions, and monthly benefit from a dated rule set. The calculation does not decide every eligibility or procedural requirement; agency staff review the full case and evidence.';
const parameters = descriptions.map(([name, label]) => ({
  name, label, type: 'Int', minimum: 1, editableByApplicant: false, role: 'policy_parameter',
}));

const snapFacts = [
  { name: 'householdSize', type: 'Int', minimum: 1, editableByApplicant: true,
    role: 'reported_case_fact', label: 'Household size', helpText: 'Number of people applying together for SNAP.' },
  { name: 'earnedIncome', type: 'Int', minimum: 0, editableByApplicant: false,
    role: 'staff_verified_input', label: 'Verified earned income per month', helpText: 'Whole dollars per month, after staff review of supporting evidence.' },
  { name: 'unearnedIncome', type: 'Int', minimum: 0, editableByApplicant: false,
    role: 'staff_verified_input', label: 'Verified unearned income per month', helpText: 'Whole dollars per month, after staff review of supporting evidence.' },
  { name: 'dependentCare', type: 'Int', minimum: 0, editableByApplicant: false,
    role: 'staff_verified_input', label: 'Allowable dependent-care costs per month', helpText: 'Whole dollars per month.' },
  { name: 'medicalExpenses', type: 'Int', minimum: 0, editableByApplicant: false,
    role: 'staff_verified_input', label: 'Medical expenses per month', helpText: 'Whole dollars per month; the calculation applies the dated rule set and household facts.' },
  { name: 'shelterCosts', type: 'Int', minimum: 0, editableByApplicant: false,
    role: 'staff_verified_input', label: 'Allowable shelter costs per month', helpText: 'Whole dollars per month, after staff review.' },
  { name: 'hasElderlyOrDisabledMember', type: 'Bool', editableByApplicant: false,
    role: 'staff_verified_input', label: 'Household includes an elderly or disabled member' },
  { name: 'categoricallyEligible', type: 'Bool', editableByApplicant: false,
    role: 'staff_verified_input', label: 'Household is categorically eligible' },
  { name: 'initialMonth', type: 'Bool', editableByApplicant: false,
    role: 'staff_verified_input', label: 'This is the initial benefit month' },
];

const manualRules = [{
  key: 'snap-full-case-review',
  ruleName: 'Other SNAP eligibility and procedural requirements',
  reason: 'The calculation proves only the income tests, deductions, and benefit amount represented by its dated rule set. Staff must review all other applicable eligibility, verification, notice, and procedural requirements.',
}];

export function deriveSnapIntakeParameters(intakePolicy, householdSize) {
  if (!Number.isSafeInteger(householdSize) || householdSize < 1) {
    throw new AppError(400, 'invalid_household_size', 'Household size must be a positive whole number.');
  }
  const federalTable = intakePolicy?.federal?.grossMonthlyIncomeLimit;
  let federalSnapGrossLimit;
  try {
    federalSnapGrossLimit = valueForSize(federalTable, householdSize);
  } catch (error) {
    // A size whose limit passes the safe integer range is an input error; a table with no value is a policy gap.
    const kind = calculationErrorKind(error);
    if (kind === 'input') {
      throw new AppError(400, 'invalid_household_size', `This household size cannot be calculated: ${error.message.replace(/\.$/, '')}.`);
    }
    if (kind === 'policy') {
      throw new AppError(409, 'benefit_interview_policy_unavailable', 'The dated federal table does not provide a valid amount for this household size.');
    }
    throw error;
  }
  const jurisdictionLimit = grossMonthlyIncomeLimitForSize(intakePolicy?.jurisdiction, householdSize);
  if (jurisdictionLimit === null) {
    throw new AppError(409, 'benefit_interview_policy_unavailable',
      'The dated jurisdiction table does not provide a valid amount for this household size.');
  }
  return { federalSnapGrossLimit, jurisdictionSnapGrossLimit: jurisdictionLimit };
}

export function createSnapInterviewPolicy({ agencyId, stateCode, readJurisdiction, readFederal, ruleSets = [] }) {
  const jurisdictionCode = typeof stateCode === 'string' ? stateCode.toUpperCase() : '';
  const binding = Object.hasOwn(bindings, jurisdictionCode) ? bindings[jurisdictionCode] : null;
  if (binding?.[0] !== agencyId) return null;
  const [, name, authorityName, url] = binding;
  const dateFormat = new Intl.DateTimeFormat('en-CA', {
    timeZone: ['OR', 'WA'].includes(jurisdictionCode) ? 'America/Los_Angeles' : 'America/New_York',
    year: 'numeric', month: '2-digit', day: '2-digit',
  });
  const authority = Object.freeze({ name: authorityName, url });
  const programCode = `${jurisdictionCode.toLowerCase()}_snap`;
  const id = `resident-${programCode}-snap-benefit-v2`;
  const rules = descriptions.map(([parameter, ruleName, statutoryCitation], index) => ({
    key: `${id}:${index}`, id: `${id}:${index}`, ruleName, statutoryCitation, description: scope,
    z3Logic: `(assert (<= monthlyGrossIncome ${parameter}))`,
  }));
  const definition = {
    id, programCode, jurisdictionCode, legalCoverage: scope, rules, encodings: rules,
    requiredFacts: [
      { name: 'monthlyGrossIncome', type: 'Int', minimum: 0, editableByApplicant: true,
        role: 'reported_case_fact', label: 'Reported gross income per month', helpText: 'Whole dollars per month, as reported by the applicant.' },
      ...snapFacts, ...parameters,
    ],
    current: true, executionIssue: null, scopeIssue: null, manualRules, caseWorkflow: 'snap-benefit',
  };
  const packageValue = Object.freeze({ ...definition, hash: evidenceHash(definition) });
  const { encodings, ...summary } = packageValue;

  function references(date) {
    const jurisdiction = readJurisdiction?.(date);
    const federal = readFederal?.(jurisdictionCode, date);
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
    const ruleSet = findRuleSet(ruleSets, 'SNAP', date, jurisdictionCode);
    if (!ruleSet) throw new AppError(409, 'benefit_interview_policy_unavailable',
      'Your draft is still saved. No matching SNAP calculation rules are available for this jurisdiction and policy date.');
    const federalTable = federal.grossMonthlyIncomeLimit;
    const federalSnapshot = { id: federal.id, ...federal.effective, sources: federal.sources,
      grossMonthlyIncomeLimit: structuredClone(federalTable),
      hash: createHash('sha256').update(canonicalJson(federal)).digest('hex') };
    const jurisdictionSnapshot = { id: jurisdiction.id, from: jurisdiction.effectiveFrom,
      to: jurisdiction.effectiveTo ?? jurisdiction.reviewedOn, sources: jurisdiction.sources,
      grossMonthlyBySize: [...jurisdiction.grossMonthlyBySize],
      ...(Number.isSafeInteger(jurisdiction.eachAdditionalMember) && jurisdiction.eachAdditionalMember >= 0
        ? { eachAdditionalMember: jurisdiction.eachAdditionalMember } : {}),
      hash: jurisdiction.snapshotHash };
    const parameterSource = { federal: federalSnapshot, jurisdiction: jurisdictionSnapshot };
    let parameters;
    try {
      parameters = deriveSnapIntakeParameters(parameterSource, householdSize);
    } catch (error) {
      if (error instanceof AppError && error.status === 409) {
        throw new AppError(409, 'benefit_interview_policy_unavailable',
          `Your draft is still saved. ${error.message}`);
      }
      throw error;
    }
    return {
      authority, jurisdictionCode, packageId: id, packageHash: packageValue.hash,
      policyDate: date, householdSize, scope, ruleSet: structuredClone(ruleSet),
      ruleSetHash: evidenceHash(ruleSet),
      parameters, federal: federalSnapshot, jurisdiction: jurisdictionSnapshot,
    };
  }
  return { packageValue, packageSummary: { ...summary, ruleCount: rules.length }, forDate, forFiling,
    policyDate: (instant) => dateFormat.format(instant) };
}
