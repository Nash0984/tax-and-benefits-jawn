// Adapter bindings, not policy thresholds. Unknown symbols remain staff-only.
const REPORTED_INCOME = new Set(['annualGrossIncome', 'annualHouseholdIncome', 'grossIncomeCents',
  'magiIncome', 'monthlyGrossIncome', 'monthlyNetIncome']);
const POSITIVE_PARAMETERS = new Set(['annualFederalPovertyLevel', 'areaMedianIncome', 'federalPovertyLevel',
  'smiMonthlyCents', 'stateMedianIncome']);
const PARTNER_CASE_FACTS = new Set([...REPORTED_INCOME, 'azEmpowerCountableMonths', 'chipEnrolled',
  'coWorksCountableMonths', 'deTanfCountableMonths', 'eligibleMemberCount', 'enrolledInParticipatingSchool',
  'familiesFirstCountableMonths', 'fdpirEnrolled', 'gaWorksCountableMonths', 'medicaidEnrolled',
  'schoolAgeChildrenCount', 'snapEnrolled', 'tafdcCountableMonths', 'tanfEnrolled', 'totalTanfMonthsReceived',
  'workFirstCountableMonths', 'workFirstNcCountableMonths', 'workFirstNjCountableMonths']);

export function portfolioFactMetadata(name) {
  const count = /CountableMonths$|Count$/.test(name) || name === 'totalTanfMonthsReceived';
  return {
    editableByApplicant: REPORTED_INCOME.has(name),
    role: REPORTED_INCOME.has(name) ? 'reported_case_fact' : POSITIVE_PARAMETERS.has(name) || name === 'tanfPaymentStandard'
      ? 'policy_parameter' : 'staff_verified_input',
    partnerAssertable: PARTNER_CASE_FACTS.has(name),
    // A zero poverty/median-income input is unresolved, not a usable policy
    // parameter. Counts cannot be negative; no benefit amount is invented here.
    minimum: POSITIVE_PARAMETERS.has(name) ? 1 : count || name === 'tanfPaymentStandard' ? 0 : null,
  };
}

export function validPortfolioFact(name, type, value) {
  if (type === 'Bool') return typeof value === 'boolean';
  if (type === 'String') return typeof value === 'string' && value.length <= 120 && !/[\u0000-\u001f]/.test(value);
  const { minimum } = portfolioFactMetadata(name);
  return type === 'Int' && Number.isSafeInteger(value) && Math.abs(value) <= 1000000000000
    && (minimum === null || value >= minimum);
}
