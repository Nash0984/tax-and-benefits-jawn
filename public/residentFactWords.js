// Plain words for the facts a program case uses, for anything a resident reads: forms, requests and notices.
// Rules and saved records keep their own fact names.
//
// label: names the fact on a form or in a notice. null means the fact is an internal check that a resident never sees.
// ask:   finishes "Please send us only ...". null means only the agency can settle it, so the resident is not asked.
const words = (label, ask = null) => Object.freeze({ label, ask });
const internal = words(null);
const WORDS = new Map(Object.entries({
  magiIncome: words('Your household’s income, counted by tax-based (MAGI) rules', 'your household’s current income'),
  annualMagiIncomeCents: words('Your household’s yearly income, counted by tax-based (MAGI) rules', 'your household’s income for the year'),
  monthlyGrossIncome: words('Your household’s income each month, before taxes', 'your household’s current income before taxes'),
  grossMonthlyIncomeCents: words('Your household’s income each month, before taxes', 'your household’s current income before taxes'),
  monthlyNetIncome: words('Your household’s income each month, after the deductions this program allows', 'your household’s current income and bills'),
  grossIncomeCents: words('Your household’s income, before taxes', 'your household’s current income before taxes'),
  annualGrossIncome: words('Your household’s income for the year, before taxes', 'your household’s income for the year, before taxes'),
  grossAnnualHouseholdIncomeCents: words('Your household’s income for the year, before taxes', 'your household’s income for the year, before taxes'),
  annualHouseholdIncome: words('Your household’s income for the year', 'your household’s income for the year'),
  grossIncomeLast30DaysCents: words('Your household’s income in the last 30 days, before taxes', 'your household’s income in the last 30 days, before taxes'),
  programHouseholdSize: words('Number of people this program counts in your household', 'the people in your household'),

  age: words('Age', 'the date of birth of the person renewing'),
  isPregnant: words('Pregnant', 'whether the person renewing is pregnant'),
  medicareEnrolled: words('Has Medicare, or can get it', 'whether the person renewing has Medicare'),
  caretakerChildUnder6: words('Cares for a child under 6', 'whether the person renewing cares for a child under 6'),
  disabilityVerified: words('Disability confirmed', 'whether the person renewing has a disability'),
  fullTimeStudent: words('Full-time student', 'whether the person renewing is a full-time student'),
  medicallyFrail: words('Has a serious health condition (“medically frail”)', 'whether the person renewing has a serious health condition'),
  medicaidWorkHoursCurrentMonth: words('Hours of work or other counted activities this month', 'the hours the person renewing worked, volunteered or went to school or training this month'),
  householdCompositionUnchanged: words('The same people are in your household', 'whether anyone has joined or left your household'),
  otherwiseMandatoryMedicaid: words('Can get Medicaid in another required group'),
  medicaidWorkRequirementExempt: words('Does not have to meet the Medicaid work requirement'),
  medicaidWorkRequirementEnabled: internal,
  compatThresholdPercent: internal,
  incomeDiscrepancyPercent: internal,
  incomeVerificationPassed: internal,
  exParteRenewalApproved: internal,
  reliableAgencyInformationAvailable: internal,
  requiredFactorsVerifiedSufficient: internal,
  conflictingOrStaleFactsPresent: internal,
  unsupportedPathwayCriteriaPresent: internal,

  ssi_recipient: words('Gets Supplemental Security Income (SSI), or counts as getting it', 'whether the person renewing gets Supplemental Security Income (SSI)'),
  medicaid_ssi_eligible: words('Can get Medicaid through SSI'),
  medicaid_209b_eligibility_current: words('Meets this Medicaid program’s own rules for age, blindness or disability'),
  medicaid_medically_needy_eligible: words('Can get Medicaid as medically needy'),
  medicaid_medically_needy_pregnant_eligible: words('Can get Medicaid as medically needy because of pregnancy'),
  medicaid_medically_needy_ssi_related_eligible: words('Can get Medicaid as medically needy because of age, blindness or disability'),
  medicaid_medically_needy_under_21_adc_related_eligible: words('Can get Medicaid as medically needy because of being under 21'),
  medicaid_medically_needy_household_size: words('Number of people counted in your household', 'the people in your household'),
  medicaid_net_available_income_period_cents: words('Your income after allowed deductions, for the whole spenddown period', 'your household’s current income'),
  medicaid_income_spenddown_bills_applied_cents: words('Medical bills that count toward your income spenddown', 'your medical bills'),
  medicaid_net_available_resources_cents: words('Savings and other things you own that count', 'your savings and other things you own, such as bank accounts'),
  medicaid_resource_spenddown_bills_applied_cents: words('Medical bills that count toward savings above the limit', 'your medical bills'),
  medicaid_spenddown_coverage_period: internal,
  medicaid_spenddown_budget_month_count: words('Months in your spenddown period'),
  medicaid_income_spenddown_period_uses_one_effective_standard: internal,
  medicaid_resource_snapshot_uses_current_standard: internal,
  pa_mno_tj_disability_basis_current: words('Disability records are up to date', 'proof that the disability continues'),
  pa_nf_provider_recertification_current: words('Your provider has confirmed the level of care'),
  pa_nf_continued_stay_review_current: words('The nursing facility has reviewed the continued stay'),
  pa_ltss_nfce_assessment_current: words('Your care needs assessment is up to date'),
  pa_ltss_physician_nfce_certification_current: words('A doctor has confirmed the level of care'),
  ny_disability_basis_current: words('Disability records are up to date', 'proof that the disability continues'),
  ny_nf_screen_current: words('The nursing facility’s screening form is up to date'),
  ny_nf_level_of_care_current: words('Your level of care record is up to date'),
  ny_pcs_independent_assessment_current: words('Your care assessment and order are up to date'),
  ny_pcs_minimum_needs_current: words('Your care needs meet the minimum for this service'),
  ny_pcs_practitioner_order_and_plan_current: words('Your care order and plan are on file'),
}));

const inCents = (name) => /(?:Cents|_cents)$/.test(name);
const splitWords = (name) => {
  const text = name.replace(/([a-z\d])([A-Z])/g, '$1 $2').replace(/[_.-]+/g, ' ').trim().toLowerCase();
  return (text.charAt(0).toUpperCase() + text.slice(1)).replace(/\b(abawd|chip|eitc|fpl|magi|snap|ssi|sua|tanf|wic)\b/gi, (word) => word.toUpperCase());
};

/** The name of a fact in a message or list that a resident reads. */
export const residentFactName = ({ name, label }) => WORDS.get(name)?.label ?? (label || splitWords(name));

/** The name of a fact on a resident's form. An amount the rule keeps in cents says so. */
export function residentFactLabel(fact) {
  const label = residentFactName(fact);
  return WORDS.get(fact.name)?.label && inCents(fact.name) ? `${label} (in cents, so $1 is 100)` : label;
}

/** What to ask the resident for, or null when the resident cannot settle this fact. */
export const residentFactRequest = (name) => WORDS.get(name)?.ask ?? null;

/** Whether this fact has been given resident wording, or been marked as an internal check. */
export const hasResidentWords = (name) => WORDS.has(name);

function valueInWords(name, value) {
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (typeof value === 'number') {
    return inCents(name)
      ? (value / 100).toLocaleString('en-US', { style: 'currency', currency: 'USD' })
      : value.toLocaleString('en-US');
  }
  return String(value);
}

/** One line of a notice, such as "Age: 34", or null for a fact a resident never sees. */
export function residentFactLine(name, value) {
  const label = WORDS.get(name)?.label;
  return label && value !== null && value !== undefined ? `${label}: ${valueInWords(name, value)}` : null;
}
