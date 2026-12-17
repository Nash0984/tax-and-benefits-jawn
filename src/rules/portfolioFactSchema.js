// Adapter bindings, not policy thresholds. Unknown symbols remain staff-only.
const PARTNER_INCOME = ['annualGrossIncome', 'annualHouseholdIncome', 'grossIncomeCents',
  'annualMagiIncomeCents', 'magiIncome', 'monthlyGrossIncome', 'monthlyNetIncome'];
const REPORTED_FACTS = new Set([...PARTNER_INCOME, 'grossMonthlyIncomeCents', 'grossIncomeLast30DaysCents',
  'grossAnnualHouseholdIncomeCents', 'programHouseholdSize']);
const POSITIVE_PARAMETERS = new Set(['annualFederalPovertyLevel', 'areaMedianIncome', 'federalPovertyLevel',
  'smiMonthlyCents', 'stateMedianIncome']);
const NONNEGATIVE_AMOUNTS = new Set(['grossMonthlyIncomeCents', 'grossIncomeLast30DaysCents',
  'grossAnnualHouseholdIncomeCents', 'annualMagiIncomeCents', 'philadelphiaWageTaxWithheldCents',
  'arTeaMonthlyCountableIncomeCents']);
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
    minimum: POSITIVE_PARAMETERS.has(name) || name === 'programHouseholdSize' ? 1
      : count || name === 'numberOfQualifyingChildren' || name === 'tanfPaymentStandard' || NONNEGATIVE_AMOUNTS.has(name) ? 0 : null,
  };
}

export function validPortfolioFact(name, type, value, constraints = {}) {
  if (type === 'Bool') return typeof value === 'boolean';
  if (type === 'String') {
    const choices = portfolioFactMetadata(name).choices;
    return typeof value === 'string' && value.length <= 120 && !/[\u0000-\u001f]/.test(value)
      && (!choices || choices.some((choice) => choice.value === value));
  }
  const minimum = Number.isSafeInteger(constraints.minimum) ? constraints.minimum : portfolioFactMetadata(name).minimum;
  const maximum = Number.isSafeInteger(constraints.maximum) ? constraints.maximum : null;
  return type === 'Int' && Number.isSafeInteger(value)
    && (minimum === null || value >= minimum)
    && (maximum === null || value <= maximum);
}
