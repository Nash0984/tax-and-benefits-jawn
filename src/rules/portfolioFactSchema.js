// Adapter bindings, not policy thresholds. Unknown symbols remain staff-only.
const PARTNER_INCOME = ['annualGrossIncome', 'annualHouseholdIncome', 'grossIncomeCents',
  'magiIncome', 'monthlyGrossIncome', 'monthlyNetIncome'];
const REPORTED_FACTS = new Set([...PARTNER_INCOME, 'grossMonthlyIncomeCents', 'grossIncomeLast30DaysCents',
  'grossAnnualHouseholdIncomeCents', 'programHouseholdSize']);
const POSITIVE_PARAMETERS = new Set(['annualFederalPovertyLevel', 'areaMedianIncome', 'federalPovertyLevel',
  'smiMonthlyCents', 'stateMedianIncome']);
const SNAP_AMOUNT_FACTS = new Set(['monthlyGrossIncome', 'earnedIncome', 'unearnedIncome', 'dependentCare',
  'medicalExpenses', 'shelterCosts']);
const NONNEGATIVE_AMOUNTS = new Set(['grossMonthlyIncomeCents', 'grossIncomeLast30DaysCents',
  'grossAnnualHouseholdIncomeCents', 'philadelphiaWageTaxWithheldCents']);
const PHILADELPHIA_DEBT_STATUS = Object.freeze([
  { value: 'unknown', label: 'Not checked or unresolved' },
  { value: 'satisfied', label: 'City records show the condition is satisfied' },
  { value: 'unsatisfied', label: 'City records show the condition is not satisfied' },
]);
const PARTNER_CASE_FACTS = new Set([...PARTNER_INCOME, 'azEmpowerCountableMonths', 'chipEnrolled',
  'coWorksCountableMonths', 'deTanfCountableMonths', 'eligibleMemberCount', 'enrolledInParticipatingSchool',
  'familiesFirstCountableMonths', 'fdpirEnrolled', 'gaWorksCountableMonths', 'medicaidEnrolled',
  'schoolAgeChildrenCount', 'snapEnrolled', 'tafdcCountableMonths', 'tanfEnrolled', 'totalTanfMonthsReceived',
  'workFirstCountableMonths', 'workFirstNcCountableMonths', 'workFirstNjCountableMonths']);

export function portfolioFactMetadata(name) {
  const count = /CountableMonths$|Count$/.test(name) || name === 'totalTanfMonthsReceived';
  if (name === 'philadelphiaCityTaxFeeDebtStatus') {
    return {
      editableByApplicant: false,
      role: 'staff_verified_input',
      partnerAssertable: false,
      choices: PHILADELPHIA_DEBT_STATUS,
      defaultValue: 'unknown',
      reviewGuidance: 'Staff must check City records. “Not checked or unresolved” blocks rule evaluation; it is not a denial.',
      minimum: null,
    };
  }
  return {
    editableByApplicant: REPORTED_FACTS.has(name),
    role: REPORTED_FACTS.has(name) ? 'reported_case_fact' : POSITIVE_PARAMETERS.has(name) || name === 'tanfPaymentStandard'
      ? 'policy_parameter' : 'staff_verified_input',
    partnerAssertable: PARTNER_CASE_FACTS.has(name),
    // A zero poverty/median-income input is unresolved, not a usable policy
    // parameter. Counts cannot be negative; no benefit amount is invented here.
    minimum: POSITIVE_PARAMETERS.has(name) || name === 'programHouseholdSize' || name === 'householdSize' ? 1
      : count || name === 'numberOfQualifyingChildren' || name === 'tanfPaymentStandard' || NONNEGATIVE_AMOUNTS.has(name) ? 0 : null,
    maximum: SNAP_AMOUNT_FACTS.has(name) ? 1000000 : name === 'householdSize' ? 17 : null,
  };
}

export function validPortfolioFact(name, type, value) {
  if (type === 'Bool') return typeof value === 'boolean';
  if (type === 'String') {
    const choices = portfolioFactMetadata(name).choices;
    return typeof value === 'string' && value.length <= 120 && !/[\u0000-\u001f]/.test(value)
      && (!choices || choices.some((choice) => choice.value === value));
  }
  const { minimum } = portfolioFactMetadata(name);
  return type === 'Int' && Number.isSafeInteger(value) && Math.abs(value) <= 1000000000000
    && (minimum === null || value >= minimum)
    && (portfolioFactMetadata(name).maximum === null || value <= portfolioFactMetadata(name).maximum);
}
