const source = (authority, citation, url) => ({ authority, citation, url });
const energyLaw = source('U.S. Congress', '42 U.S.C. § 8624(b)(2)',
  'https://uscode.house.gov/view.xhtml?req=granuleid:USC-prelim-title42-section8624');
const marylandFY26 = source('Maryland Department of Human Services', 'FY26 OHEP income guidelines for MEAP and EUSP',
  'https://dhs.maryland.gov/documents/OHEP/OHEP_Englishbrochure_2026.pdf');
const marylandFY27 = source('Maryland Department of Human Services', 'FY27 OHEP income guidelines for MEAP and EUSP',
  'https://dhs.maryland.gov/documents/OHEP/FY27-OHEP-Income-Guidelines.pdf');
const illinoisFY27 = source('Illinois DCEO', '2027 LIHEAP season income guidelines and application dates',
  'https://gov.illinois.gov/news/press-release.32964.html');
const fcc = source('Federal Communications Commission', '47 CFR § 54.409(a)(1)',
  'https://www.ecfr.gov/current/title-47/chapter-I/subchapter-B/part-54/subpart-E/section-54.409');
const fccProgramParticipation = source('Federal Communications Commission', '47 CFR § 54.409(a)(2)',
  fcc.url);
const usac = source('Universal Service Administrative Company', '2026 Lifeline income eligibility table',
  'https://www.lifelinesupport.org/how-to-qualify/');
const irs2025 = source('Internal Revenue Service', '2025 Instructions for Schedule 8812',
  'https://www.irs.gov/instructions/i1040s8');
const irs2026 = source('Internal Revenue Service', '2026 Child Tax Credit: full-credit income thresholds',
  'https://www.irs.gov/credits-deductions/individuals/child-tax-credit');
const taxForgiveness = source('Pennsylvania Department of Revenue', 'PA Personal Income Tax Guide: Tax Forgiveness',
  'https://www.pa.gov/agencies/revenue/forms-and-publications/pa-personal-income-tax-guide/tax-forgiveness');
const phl2025 = source('Philadelphia Department of Revenue', '2025 income-based Wage Tax refund petition',
  'https://www.phila.gov/media/20260128153824/Philadelphia-Income-Based-Wage-Tax-Refund-Petition-form-fillable.pdf');

const arkansasAct266 = source('Arkansas General Assembly',
  'Act 266 of 2023 (HB1401); Ark. Code Ann. § 20-76-404(a)(1)',
  'https://dws.arkansas.gov/wp-content/uploads/Agenda-Item-3b-ACT266.pdf');

const arkansasTeaIncome = source('Arkansas Department of Human Services',
  'TEA Policy Manual §§ 2351, 2353.1 (Income Eligibility Standard)',
  'https://humanservices.arkansas.gov/wp-content/uploads/Public-Notice-TEA-Income-Limit-Increase-FINAL.pdf');
const hhsPovertyGuidelines2026 = source('U.S. Department of Health and Human Services',
  '2026 HHS Poverty Guidelines, effective January 13, 2026; 91 FR 1797',
  'https://www.federalregister.gov/documents/2026/01/15/2026-00755/annual-update-of-the-hhs-poverty-guidelines');
const cmsAdultGroupStatus2026 = source('Centers for Medicare & Medicaid Services',
  'Medicaid Enrollment - New Adult Group, January 2025 reporting period',
  'https://data.medicaid.gov/api/1/datastore/query/6c114b2c-cb83-559b-832f-4d8b06d6c1b9/0/download?conditions%5B0%5D%5Bproperty%5D=enrollment_year&conditions%5B0%5D%5Bvalue%5D=2025&conditions%5B0%5D%5Boperator%5D=%3D&conditions%5B1%5D%5Bproperty%5D=enrollment_month&conditions%5B1%5D%5Bvalue%5D=1&conditions%5B1%5D%5Boperator%5D=%3D&format=csv');

const cents = (dollars) => dollars.map((value) => value * 100);

function record(id, program, key, layer, jurisdiction, basis, from, through, values, authority) {
  return { id, program, key, layer, jurisdiction, basis, from, through, values, authority };
}

// Periods are inclusive. A review cutoff bounds supported use; it is not a
// claim that an ongoing statute or regulation expires on that date.
const DATED_REFERENCES = [
  record('liheap-federal-income-authority-v1', 'LIHEAP', 'income-authority', 'federal', 'US',
    'state-plan-income-authority', '2025-07-01', '2027-08-13', [150, 60, 110], energyLaw),
  record('liheap-md-fy26-v1', 'LIHEAP', 'household-limits', 'state', 'MD',
    'monthly-gross-cents', '2025-07-01', '2026-06-30',
    cents([2608, 3525, 4441, 5358, 6275, 7191, 8108, 9025]), marylandFY26),
  record('liheap-md-fy27-v1', 'LIHEAP', 'household-limits', 'state', 'MD',
    'monthly-gross-cents', '2026-07-01', '2027-06-30',
    cents([2660, 3607, 4553, 5500, 6447, 7393, 8340, 9287]), marylandFY27),
  record('liheap-il-fy27-v1', 'LIHEAP', 'household-limits', 'state', 'IL',
    'last-30-days-gross-cents', '2026-10-01', '2027-08-13',
    cents([3990, 5410, 6830, 8250, 9670, 11090]), illinoisFY27),
  record('lifeline-fcc-income-authority-v1', 'LIFELINE', 'income-authority', 'federal', 'US',
    'federal-poverty-percent', '2026-11-21', '2026-12-31', [135], fcc),
  record('lifeline-fcc-program-participation-v1', 'LIFELINE', 'program-participation', 'federal', 'US',
    'verified-program-participation', '2026-11-21', '2026-12-31', [1], fccProgramParticipation),
  ...[
    ['US-CONUS-DC', [21546, 29214, 36882, 44550, 52218, 59886, 67554, 75222, 7668]],
    ['AK', [26933, 36518, 46103, 55688, 65273, 74858, 84443, 94028, 9585]],
    ['HI', [24786, 33602, 42417, 51233, 60048, 68864, 77679, 86495, 8816]],
  ].map(([jurisdiction, limits]) => record(`lifeline-${jurisdiction.toLowerCase()}-2026-v1`,
    'LIFELINE', 'household-limits', 'federal-area', jurisdiction, 'annual-household-cents',
    '2026-11-21', '2026-12-31', cents(limits), usac)),
  ...[
    ['US-CONUS-DC', [1596000, 2164000, 2732000, 3300000, 3868000, 4436000, 5004000, 5572000, 568000]],
    ['AK', [1995000, 2705000, 3415000, 4125000, 4835000, 5545000, 6255000, 6965000, 710000]],
    ['HI', [1836000, 2489000, 3142000, 3795000, 4448000, 5101000, 5754000, 6407000, 653000]],
  ].map(([jurisdiction, limits]) => record(`medicaid-hhs-poverty-guidelines-2026-${jurisdiction.toLowerCase()}`,
    'MEDICAID', 'poverty-guidelines', 'federal-area', jurisdiction, 'annual-household-cents',
    '2026-01-13', '2026-12-31', limits, hhsPovertyGuidelines2026)),
  ...['AK', 'HI', 'ID', 'IL', 'MD', 'ME', 'MT', 'ND', 'NH', 'RI', 'SD', 'VT'].map((state) =>
    record(`medicaid-cms-adult-group-${state.toLowerCase()}-2026`, 'MEDICAID',
      'adult-group-status', 'state', state, 'expansion-adult-group-status',
      '2026-10-01', '2026-12-31', [1], cmsAdultGroupStatus2026)),
  ...[[2025, irs2025], [2026, irs2026]].map(([year, authority]) =>
    record(`ctc-irs-${year}-v1`, 'TAX_CTC', 'phaseout-start', 'federal', 'US', 'tax-year-magi-cents',
      `${year}-01-01`, `${year}-12-31`, cents([200000, 400000]), authority)),
  record('phl-wage-refund-pa-schedule-sp-2025-v1', 'PHL_WAGE_TAX_REFUND', 'state-approval', 'state', 'PA',
    'tax-year-state-tax-forgiveness', '2025-01-01', '2025-12-31', [1], taxForgiveness),
  record('phl-wage-refund-city-petition-2025-v1', 'PHL_WAGE_TAX_REFUND', 'city-petition', 'city', 'PHL',
    'tax-year-local-wage-tax-withholding-cents', '2025-01-01', '2025-12-31', [0], phl2025),
  // Act 266 of 2023 cut the state TEA limit from 24 to 12 cumulative months.
  // Arkansas DHS applies it from April 1, 2024. Review after the 2027 session.
  record('tea-ar-time-limit-act266-v1', 'AR_TANF', 'time-limit', 'state', 'AR',
    'cumulative-months', '2024-04-01', '2027-06-30', [12], arkansasAct266),
  // TEA compares countable income with one flat monthly standard for every
  // family size, $513 since January 1, 2023. It is not a share of the FPL.
  record('tea-ar-income-standard-v1', 'AR_TANF', 'income-standard', 'state', 'AR',
    'monthly-countable-cents', '2023-01-01', '2027-06-30', cents([513]), arkansasTeaIncome),
];

// Three programs rest on figures or rules that do not end with the calendar year. HHS replaces its poverty guidelines
// each January under 42 U.S.C. § 9902(2). 42 CFR § 435.4 has Medicaid use the level in effect for the budget period,
// and 47 CFR § 54.409(a) has Lifeline use the guidelines with no end date. These rows carry them into 2027 and give
// way to any newer row for the same dates. figuresYear marks the tables that belong to one year, so answers can say so.
// They have IDs of their own because a loaded database keeps the text of every row it already holds.
const CARRIED_INTO_2027 = new Set(['LIFELINE', 'MEDICAID']);
const YEARLY_TABLES = new Set(['household-limits', 'poverty-guidelines']);

export const PROGRAM_REFERENCES = [
  ...DATED_REFERENCES,
  ...DATED_REFERENCES
    .filter(({ program, through }) => CARRIED_INTO_2027.has(program) && through === '2026-12-31')
    .map((row) => ({
      ...row, id: `${row.id}-until-replaced`, from: '2027-01-01', through: '2027-12-31', untilReplaced: true,
      ...(YEARLY_TABLES.has(row.key) ? { figuresYear: 2026 } : {}),
    })),
];
