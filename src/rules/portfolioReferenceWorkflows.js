import { evidenceHash } from './partnerEvaluationSnapshot.js';

const selector = (key, layer, jurisdiction, basis) => ({ key, layer, jurisdiction, basis });
const federal = (key, basis) => selector(key, 'federal', 'US', basis);
const energyAuthority = federal('income-authority', 'state-plan-income-authority');
const energyLimits = (state, basis) => selector('household-limits', 'state', state, basis);
const lifelineAuthority = federal('income-authority', 'federal-poverty-percent');
const ctcThreshold = federal('phaseout-start', 'tax-year-magi-cents');
const stateApproval = selector('state-approval', 'state', 'PA', 'tax-year-state-tax-forgiveness');
const cityPetition = selector('city-petition', 'city', 'PHL', 'tax-year-local-wage-tax-withholding-cents');
const arkansasTeaLimit = selector('time-limit', 'state', 'AR', 'cumulative-months');
const arkansasTeaIncome = selector('income-standard', 'state', 'AR', 'monthly-countable-cents');
const supportedConus = new Set('AL AZ AR CA CO CT DE DC FL GA ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY'.split(' '));
const lifelineArea = (state) => state === 'AK' || state === 'HI' ? state : supportedConus.has(state) ? 'US-CONUS-DC' : null;

const medicaidPovertyGuidelines = (area) => selector('poverty-guidelines', 'federal-area', area, 'annual-household-cents');
const medicaidExpansionStatus = (state) => selector('adult-group-status', 'state', state, 'expansion-adult-group-status');

// The wording cases opened in 2026 were checked under. It stays so their saved source still matches.
const firstMedicaidExpansionText = {
  note: 'Checks only the income ceiling and federal population conditions for this jurisdiction’s adult expansion group, using the 2026 HHS poverty guideline for the correct area. It does not make an eligibility decision or check citizenship, residency, other eligibility pathways, or criteria that require staff review.',
  citation: '42 CFR §§ 435.119 and 435.603(d)(4); HHS 2026 Poverty Guidelines; CMS Medicaid Enrollment - New Adult Group',
  through: '2026-12-31',
};
// The 138% test itself has no end date. The dated tables decide which year's guideline applies, so the text names no year.
const medicaidExpansionText = {
  note: 'Checks only the income ceiling and federal population conditions for this jurisdiction’s adult expansion group, using the HHS poverty guideline in force on the check date for the correct area. It does not make an eligibility decision or check citizenship, residency, community engagement requirements, other eligibility pathways, or criteria that require staff review.',
  citation: '42 CFR §§ 435.4, 435.119 and 435.603(d)(4); HHS Poverty Guidelines; CMS Medicaid Enrollment - New Adult Group',
  through: '2027-12-31',
};

const medicaidExpansionWorkflows = ({ note, citation, through }) => [
  ['AK', 'Alaska'],
  ['HI', 'Hawaii'],
  ['ID', 'Idaho'],
  ['IL', 'Illinois'],
  ['MD', 'Maryland'],
  ['ME', 'Maine'],
  ['MT', 'Montana'],
  ['ND', 'North Dakota'],
  ['NH', 'New Hampshire'],
  ['RI', 'Rhode Island'],
  ['SD', 'South Dakota'],
  ['VT', 'Vermont'],
].map(([state, name]) => ({
  program: 'MEDICAID',
  jurisdiction: state.toLowerCase(),
  state,
  title: `${name} Medicaid adult expansion income check`,
  note,
  sources: [
    medicaidExpansionStatus(state),
    medicaidPovertyGuidelines(state === 'AK' || state === 'HI' ? state : 'US-CONUS-DC'),
  ],
  checks: [[
    `medicaid-${state.toLowerCase()}-adult-expansion-income`,
    `${name} adult expansion population and income check`,
    citation,
    '(assert (and (>= age 19) (< age 65) (not isPregnant) (not medicareEnrolled) (not otherwiseMandatoryMedicaid) (<= (* 100 annualMagiIncomeCents) (* 138 referencePovertyLevelCents))))',
  ]],
  facts: [
    ['age', 'Int', 'Age in years on the Medicaid renewal date'],
    ['isPregnant', 'Bool', 'Pregnant on the Medicaid renewal date'],
    ['medicareEnrolled', 'Bool', 'Entitled to or enrolled in Medicare Part A or B'],
    ['otherwiseMandatoryMedicaid', 'Bool', 'Eligible for another mandatory Medicaid group'],
    ['programHouseholdSize', 'Int', 'MAGI household size under federal Medicaid rules'],
    ['annualMagiIncomeCents', 'Int', 'Annual MAGI household income in cents'],
  ],
  calculation: 'medicaid-expansion-income',
  ruleEffectiveFrom: '2026-10-01',
  ruleEffectiveThrough: through,
}));

const energyWorkflow = (state, input, basis, authorityName) => ({
  program: 'LIHEAP', jurisdiction: state.toLowerCase(), title: `${authorityName} LIHEAP income check`,
  note: state === 'MD'
    ? 'Income-only check for Maryland MEAP. Other factors and the agency’s decision are not evaluated.'
    : 'Income-only check for Illinois LIHEAP. This does not check application priority, available funding, or eligibility.',
  sources: [energyAuthority, energyLimits(state, basis)],
  checks: [[`liheap-${state.toLowerCase()}-income`, 'Household income is at or below the published limit',
    '42 U.S.C. § 8624(b)(2) and the administering state’s dated income table',
    `(assert (<= ${input} referenceIncomeLimitCents))`]],
  facts: [['programHouseholdSize', 'Int', 'Number of household members'], [input, 'Int', state === 'MD'
    ? 'Gross monthly household income (cents)' : 'Gross household income in the last 30 days (cents)']],
  calculation: 'energy',
});

const workflows = [
  ...medicaidExpansionWorkflows(medicaidExpansionText),
  energyWorkflow('MD', 'grossMonthlyIncomeCents', 'monthly-gross-cents', 'Maryland'),
  energyWorkflow('IL', 'grossIncomeLast30DaysCents', 'last-30-days-gross-cents', 'Illinois'),
  {
    program: 'LIFELINE', jurisdiction: 'us', title: 'Lifeline income check',
    note: 'Income route only. Participation in a qualifying program is a separate route; an income check is not a denial or enrollment decision.',
    sources: [lifelineAuthority, selector('household-limits', 'federal-area', 'AGENCY-AREA', 'annual-household-cents')],
    checks: [['lifeline-income', 'Annual household income is at or below the published area limit',
      '47 CFR § 54.409(a)(1) and the USAC dated income table',
      '(assert (<= grossAnnualHouseholdIncomeCents referenceIncomeLimitCents))']],
    facts: [['programHouseholdSize', 'Int', 'Number of household members'],
      ['grossAnnualHouseholdIncomeCents', 'Int', 'Gross annual household income (cents)']],
    calculation: 'lifeline',
  },
  {
    program: 'LIFELINE', jurisdiction: 'us', title: 'Lifeline federal program-participation check',
    note: 'Separate from the income route. Verify receipt by the applicant, a dependent, or the household. This does not check Tribal-specific routes or decide enrollment.',
    sources: [federal('program-participation', 'verified-program-participation')],
    checks: [['lifeline-program-participation', 'At least one listed federal benefit was verified',
      '47 CFR § 54.409(a)(2)',
      '(assert (= (ite (or snapEnrolled medicaidEnrolled ssiEnrolled fphaEnrolled veteransPensionEnrolled) 1 0) referenceApprovalRequired))']],
    facts: [['snapEnrolled', 'Bool', 'Receives SNAP'], ['medicaidEnrolled', 'Bool', 'Receives Medicaid'],
      ['ssiEnrolled', 'Bool', 'Receives Supplemental Security Income'], ['fphaEnrolled', 'Bool', 'Receives Federal Public Housing Assistance'],
      ['veteransPensionEnrolled', 'Bool', 'Receives Veterans and Survivors Pension Benefit']],
    calculation: 'lifeline-program',
  },
  {
    program: 'TAX_CTC', jurisdiction: 'us', title: 'Federal Child Tax Credit phaseout check',
    note: 'Checks whether phaseout begins for the tax year and whether there is a verified qualifying child. It does not compute the credit or determine if a child qualifies.',
    sources: [ctcThreshold],
    checks: [['ctc-before-phaseout', 'Modified adjusted gross income is at or below the full-credit threshold',
      '26 U.S.C. § 24(b) and the IRS instructions for the selected tax year',
      '(assert (<= taxModifiedAgICents referenceIncomeLimitCents))'],
    ['ctc-verified-child', 'At least one child was verified as qualifying', '26 U.S.C. § 24(c)',
      '(assert (> numberOfQualifyingChildren 0))']],
    facts: [['taxFilingJointly', 'Bool', 'Married filing jointly for this tax year'],
      ['taxModifiedAgICents', 'Int', 'Modified adjusted gross income (cents)'],
      ['numberOfQualifyingChildren', 'Int', 'Number of verified qualifying children']],
    calculation: 'ctc',
  },
  {
    program: 'PHL_WAGE_TAX_REFUND', jurisdiction: 'phl', title: 'Philadelphia income-based Wage Tax refund checks',
    note: 'Checks Pennsylvania tax forgiveness, Philadelphia Wage Tax withholding, and the City tax-or-fee debt condition for the petition year. Staff must check City records; an unchecked status remains unresolved and is not a denial. This does not calculate or request a refund.',
    sources: [stateApproval, cityPetition],
    checks: [
      ['phl-schedule-sp', 'Pennsylvania approved tax forgiveness', 'Philadelphia income-based Wage Tax refund petition; PA Schedule SP',
        '(assert (= (ite paTaxForgivenessApproved 1 0) referenceApprovalRequired))'],
      ['phl-tax-withheld', 'Philadelphia Wage Tax was withheld', 'Philadelphia income-based Wage Tax refund petition',
        '(assert (> philadelphiaWageTaxWithheldCents referenceMinimumWithheldCents))'],
      ['phl-city-tax-fee-debt', 'Philadelphia City tax-or-fee debt condition is satisfied', 'Philadelphia 2025 income-based Wage Tax refund petition and City Code procedures',
        '(assert (= philadelphiaCityTaxFeeDebtStatus "satisfied"))'],
    ],
    facts: [['paTaxForgivenessApproved', 'Bool', 'Pennsylvania tax forgiveness approved'],
      ['philadelphiaWageTaxWithheldCents', 'Int', 'Philadelphia Wage Tax withheld (cents)'],
      ['philadelphiaCityTaxFeeDebtStatus', 'String', 'City tax-or-fee debt status']],
    unresolvedFacts: [{ fact: 'philadelphiaCityTaxFeeDebtStatus', values: ['unknown'] }],
    calculation: 'phl',
  },
  {
    program: 'AR_TANF', jurisdiction: 'ar', title: 'Arkansas TEA 12-month time limit check',
    note: 'Checks only the state limit on months of TEA cash assistance. It does not check extensions, exempt or deferred months, the federal 60-month limit, or other eligibility.',
    sources: [arkansasTeaLimit],
    checks: [['tea-ar-time-limit', 'Countable TEA months are at or below the state limit',
      'Ark. Code Ann. § 20-76-404(a)(1), as amended by Act 266 of 2023',
      '(assert (<= tanfCountableMonths referenceMonthLimit))']],
    facts: [['tanfCountableMonths', 'Int', 'Countable TEA months, including the month being checked']],
    calculation: 'month-limit',
  },
  {
    program: 'AR_TANF', jurisdiction: 'ar', title: 'Arkansas TEA income check',
    note: 'Checks only countable income against the flat monthly Income Eligibility Standard. Staff compute countable income first: unearned income plus earnings after the TEA deductions. It does not check resources, the payment amount, or other eligibility.',
    sources: [arkansasTeaIncome],
    checks: [['tea-ar-income-standard', 'Countable income is at or below the Income Eligibility Standard',
      'Arkansas DHS TEA Policy Manual §§ 2351, 2353.1',
      '(assert (<= arTeaMonthlyCountableIncomeCents referenceIncomeLimitCents))']],
    facts: [['arTeaMonthlyCountableIncomeCents', 'Int', 'Countable monthly income (cents): unearned income plus earnings after the TEA deductions']],
    calculation: 'flat-income-limit',
  },
];

const packageFor = (current) => (workflow) => {
  const hash = evidenceHash(workflow);
  const rules = workflow.checks.map(([id, ruleName, statutoryCitation, z3Logic]) => ({
    id, key: id, ruleName, description: `${ruleName}. ${workflow.note}`,
    ...(workflow.calculation === 'medicaid-expansion-income'
      ? { eligibilityDomain: 'income', ruleType: 'eligibility_test' } : {}),
    statutoryCitation, z3Logic,
    ...(workflow.ruleEffectiveFrom ? { effectiveDate: workflow.ruleEffectiveFrom } : {}),
    ...(workflow.ruleEffectiveThrough ? { effectiveThrough: workflow.ruleEffectiveThrough } : {}),
    source: { repository: 'tax-and-benefits-jawn', revision: hash },
  }));
  return {
    id: `portfolio-${hash.slice(0, 24)}`, hash, programCode: workflow.program, jurisdictionCode: workflow.jurisdiction,
    title: workflow.title, legalCoverage: workflow.note, sourceRevision: hash, current, rules,
    referenceWorkflow: workflow,
  };
};

export const REVIEWED_PORTFOLIO_WORKFLOWS = workflows.map(packageFor(true));

// Earlier versions are listed as history only, so a case opened under one can still be read and checked.
export const EARLIER_PORTFOLIO_WORKFLOWS = medicaidExpansionWorkflows(firstMedicaidExpansionText).map(packageFor(false));

// Retain the original source and any case history, but do not advertise the
// replaced checks as alternatives to the reviewed workflow in these scopes.
export function hasReviewedReplacement(value) {
  const { programCode, jurisdictionCode } = value;
  const ids = new Set(replacedRules[`${programCode.toUpperCase()}:${jurisdictionCode}`]);
  return value.rules.length > 0 && value.rules.every((rule) => ids.has(rule.id));
}

const replacedRules = {
  'LIHEAP:il': ['fr_il_liheap_60smi'],
  'LIHEAP:md': ['fr_md_ohep_60smi'],
  'MD_OHEP:md': ['fr_md_ohep_income_60smi', 'fr_md_ohep_60smi_md_program'],
  'PHL_WAGE_TAX_REFUND:phl': ['fr_phl_wage_tax_refund_residency', 'fr_phl_wage_tax_refund_income', 'fr_phl_wage_tax_refund_payment'],
  'TAX_CTC:us': ['fr_tax_ctc_qualifying_child_count', 'fr_tax_ctc_agi_phase_out_ceiling'],
  'LIFELINE:us': ['fr_fed_lifeline_income_135', 'fr_fed_lifeline_adjunct'],
  // Reviewed dated workflows are the one Arkansas TEA path. They replace the
  // imported time limit, the old "about 17% of the FPL" screen, and the
  // corrected $513 income rule imported from jawnarch 0acce59.
  'AR_TANF:ar': ['fr_ar_tanf_state_time_limit', 'fr_ar_tanf_income_17fpl',
    'fr_ar_tanf_income_eligibility_standard'],
};

export function referenceApplicability(workflow, stateCode) {
  if (workflow.calculation === 'medicaid-expansion-income') {
    const state = stateCode?.toUpperCase();
    if (state !== workflow.state) return null;
    const area = state === 'AK' || state === 'HI' ? state : 'US-CONUS-DC';
    return [medicaidExpansionStatus(state), medicaidPovertyGuidelines(area)];
  }
  if ((['energy', 'month-limit', 'flat-income-limit'].includes(workflow.calculation) && workflow.jurisdiction.toUpperCase() !== stateCode)
    || (workflow.calculation === 'phl' && stateCode !== 'PA')) return null;
  if (workflow.calculation !== 'lifeline') return workflow.sources;
  const area = lifelineArea(stateCode);
  return area ? [lifelineAuthority, { ...workflow.sources[1], jurisdiction: area }] : null;
}

export function deriveReferenceInputs(workflow, references, facts) {
  const size = facts.programHouseholdSize;
  if (workflow.calculation === 'medicaid-expansion-income') {
    if (!Number.isSafeInteger(size) || size < 1 || size > 100) return { status: 'missing_facts' };
    if (references[0]?.values?.[0] !== 1) return { status: 'invalid_reference' };
    const values = references[1]?.values;
    const limit = size <= 8 ? values?.[size - 1]
      : Number.isSafeInteger(values?.[7]) && Number.isSafeInteger(values?.[8])
        ? values[7] + (size - 8) * values[8] : null;
    return Number.isSafeInteger(limit) ? { status: 'available', facts: { referencePovertyLevelCents: limit } }
      : { status: 'unsupported_household_size' };
  }
  if (workflow.calculation === 'energy' || workflow.calculation === 'lifeline') {
    if (!Number.isSafeInteger(size) || size < 1 || size > 100) return { status: 'missing_facts' };
    const values = references[1].values;
    const limit = workflow.calculation === 'lifeline' && size > 8
      ? values[7] + (size - 8) * values[8] : values[size - 1];
    return Number.isSafeInteger(limit) ? { status: 'available', facts: { referenceIncomeLimitCents: limit } }
      : { status: 'unsupported_household_size' };
  }
  if (workflow.calculation === 'ctc') {
    if (typeof facts.taxFilingJointly !== 'boolean') return { status: 'missing_facts' };
    const limit = references[0].values[Number(facts.taxFilingJointly)];
    return { status: 'available', facts: { referenceIncomeLimitCents: limit } };
  }
  if (workflow.calculation === 'flat-income-limit') {
    return { status: 'available', facts: { referenceIncomeLimitCents: references[0].values[0] } };
  }
  if (workflow.calculation === 'month-limit') {
    return { status: 'available', facts: { referenceMonthLimit: references[0].values[0] } };
  }
  if (workflow.calculation === 'lifeline-program') {
    return { status: 'available', facts: { referenceApprovalRequired: references[0].values[0] } };
  }
  return { status: 'available', facts: {
    referenceApprovalRequired: references[0].values[0], referenceMinimumWithheldCents: references[1].values[0],
  } };
}
