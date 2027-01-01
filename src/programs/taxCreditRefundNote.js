// The IRS rule on who can receive the refunded portion of a tax credit (T.D. 10064): what staff are told, because the
// app's tax credit checks do not look at it. Nothing here changes a check or asks staff to check status.

// 26 CFR §§ 1.24-3(g), 1.25A-7(g) and 1.32-4(g): tax years ending on or after December 23, 2026. A case holds a policy
// date, not a tax year, so the note shows from the first day of tax year 2026 and says which returns are covered.
const FIRST_COVERED_TAX_YEAR_BEGINS = '2026-01-01';

const RULE = {
  label: 'T.D. 10064, 91 FR 85190 (December 23, 2026)',
  url: 'https://www.federalregister.gov/documents/2026/12/23/2026-26208/application-of-the-personal-responsibility-and-work-opportunity-reconciliation-act-of-1996-to-the',
};

// Lawsuits and the day their dockets were last read (January 1, 2027): Center for Taxpayer Rights v. IRS, No. 1:26-cv-04508 (D.D.C.), and
// Cambridge Economic Opportunity Committee v. IRS, No. 1:26-cv-15634 (D. Mass.). Update this sentence when a court rules.
const COURT_STATUS = 'Two lawsuits challenge the rule. No court ruling was found as of January 1, 2027.';

const EARNED_INCOME = { credit: 'Earned Income Tax Credit', section: '26 CFR § 1.32-4' };
const AMERICAN_OPPORTUNITY = { credit: 'American Opportunity Tax Credit', section: '26 CFR § 1.25A-7' };
const CHILD = { credit: 'Child Tax Credit', section: '26 CFR § 1.24-3' };
// The rule also covers the adoption credit, which this app does not check.
const COVERED_CREDITS = new Map([
  ['EITC', EARNED_INCOME], ['TAX_EITC', EARNED_INCOME],
  ['AOTC', AMERICAN_OPPORTUNITY], ['TAX_AOC', AMERICAN_OPPORTUNITY],
  ['CTC', CHILD], ['TAX_CTC', CHILD],
]);

/**
 * The note for staff on a check of a credit that the rule covers, or null for any other check or an earlier date.
 * With no recorded date, the note shows.
 */
export function taxCreditRefundNote(programCode, policyDate) {
  const covered = COVERED_CREDITS.get(String(programCode ?? '').trim().toUpperCase());
  if (!covered || (policyDate && policyDate < FIRST_COVERED_TAX_YEAR_BEGINS)) return null;
  return {
    title: 'This check does not cover the IRS rule on who can receive a refund from this credit.',
    paragraphs: [
      'Do not ask for citizenship or immigration documents because of this rule. The taxpayer makes the declaration on the tax return, under penalty of perjury.',
      `Only a taxpayer who is a U.S. citizen, U.S. national or qualified alien can receive the refunded portion of the ${covered.credit}. On a joint return, one spouse with that status is enough. The refunded portion is the part above the tax on the return. The credit can still lower that tax.`,
      'The rule is final. It covers tax years ending on or after December 23, 2026, so it covers 2026 returns. It does not cover returns for 2025 or earlier calendar years, even when they are filed late.',
      COURT_STATUS,
    ],
    source: { ...RULE, section: covered.section },
  };
}
