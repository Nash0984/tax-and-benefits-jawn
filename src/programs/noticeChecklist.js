import { familyForSourceProgram } from './programFamilies.js';

// The parts a notice must have, for the staff member who reviews it. Whether the words explain a reason well enough
// is a person's judgment, so the app lists the parts and records who checked them. It does not read the notice.
// This app writes notices of approval and denial only. Notices that cut or end benefits have other rules.
// Rules read at eCFR and the U.S. Code on December 26, 2026.

// Packages that carry a city's own code, or a tax code, under a program whose notice rules are the same.
const NOTICE_FAMILIES = new Map([['NYC_SNAP', 'SNAP'], ['NYC_MEDICAID', 'MEDICAID'], ['SEBT', 'SUMMER_EBT'],
  ['AOTC', 'EDUCATION_TAX_CREDITS'], ['CDCC', 'DEPENDENT_CARE_TAX_CREDIT']]);
export const noticeProgramFamily = (programCode) => familyForSourceProgram(programCode)
  ?? NOTICE_FAMILIES.get(String(programCode).toUpperCase()) ?? null;

const part = (id, label, citation = null) => Object.freeze({ id, label, citation });

const PLAIN_MEDICAID = part('plain-language', 'Plain language, in a form that people with limited English and people with disabilities can use', '42 CFR 435.917(a)');
const MEDICAID_OTHER_WAYS = part('other-ways-to-qualify', 'If the decision used the income (MAGI) limit: other ways to qualify, what they cover and how to ask', '42 CFR 435.917(c)');
const PLAIN_CHIP = part('plain-language', 'Plain language, in a form that people with limited English and people with disabilities can use', '42 CFR 457.340(e)');
const SNAP_CONTACT = 'The SNAP office’s phone number (free to call, or it takes collect calls) and, if possible, the name of a person to contact';
const SNAP_LEGAL = 'If free legal help is available: that it is, and how to get it';

const PARTS = new Map(Object.entries({
  'SNAP:approval': [
    part('amount', 'The amount of the allotment, and any change to it that is already expected', '7 CFR 273.10(g)(1)(i)(A)'),
    part('dates', 'The first and last dates of the certification period', '7 CFR 273.10(g)(1)(i)(A)'),
    part('first-payment', 'If the first allotment covers more than one month: that it does, and the monthly amount after it', '7 CFR 273.10(g)(1)(i)(A)'),
    part('proof-still-due', 'If approved with expedited service before all proof was in: the proof that is still due', '7 CFR 273.10(g)(1)(i)(B)'),
    part('hearing', 'The right to a fair hearing', '7 CFR 273.10(g)(1)(i)(A)'),
    part('contact', SNAP_CONTACT, '7 CFR 273.10(g)(1)(i)(A)'),
    part('legal-help', SNAP_LEGAL, '7 CFR 273.10(g)(1)(i)(A)'),
  ],
  'SNAP:denial': [
    part('reasons', 'The basis for the denial, in words the household can follow', '7 CFR 273.10(g)(1)(ii)'),
    part('hearing', 'The right to request a fair hearing, how to ask, and the last day to ask', '7 CFR 273.10(g)(1)(ii) and 273.15(f) and (g)'),
    part('contact', SNAP_CONTACT, '7 CFR 273.10(g)(1)(ii)'),
    part('legal-help', SNAP_LEGAL, '7 CFR 273.10(g)(1)(ii)'),
    part('other-benefits', 'If the household may get cash assistance or SSI: a request to tell the agency if it is approved', '7 CFR 273.10(g)(1)(ii)'),
    part('unfinished-application', 'If denied because the household did not finish a step: what to do, by when, and that no new application is needed within 30 days', '7 CFR 273.10(g)(1)(ii)'),
  ],
  'MEDICAID:approval': [
    part('basis-and-date', 'Why the person qualifies, and the date eligibility starts', '42 CFR 435.917(b)(1)(i)'),
    part('reporting-changes', 'Which changes to report, and how', '42 CFR 435.917(b)(1)(ii)'),
    part('spenddown', 'If there is a spenddown: the medical expenses needed to qualify', '42 CFR 435.917(b)(1)(iii)'),
    part('coverage-and-costs', 'The benefits and services covered, any premiums and cost sharing, and how to learn more', '42 CFR 435.917(b)(1)(iv)(A) to (C)'),
    part('hearing', 'The right to appeal the eligibility status or the level of benefits', '42 CFR 435.917(b)(1)(iv)(D)'),
    MEDICAID_OTHER_WAYS,
    part('renewal-corrections', 'If renewed from information the agency had: to report anything wrong, and that nothing must be signed or returned if it is all right', '42 CFR 435.916(a)(2)(ii)'),
    PLAIN_MEDICAID,
  ],
  'MEDICAID:denial': [
    part('action-and-date', 'What the agency is doing, and the date it takes effect', '42 CFR 431.210(a)'),
    part('reasons', 'The specific reasons, in words the person can follow', '42 CFR 431.210(b)'),
    part('rules', 'The specific regulations that support the decision', '42 CFR 431.210(c)'),
    part('hearing', 'The right to a hearing, or a faster one, how to ask, the last day to ask, and how soon the agency must decide', '42 CFR 431.210(d) and 431.206(b)'),
    part('representation', 'That the person can speak for themselves or use a lawyer, relative, friend or other person', '42 CFR 431.206(b)(3)'),
    part('continued-benefits', 'When Medicaid continues if a hearing is requested', '42 CFR 431.210(e)'),
    MEDICAID_OTHER_WAYS,
    PLAIN_MEDICAID,
  ],
  'CHIP:approval': [
    part('basis-and-date', 'Why the child qualifies, and the date eligibility starts', '42 CFR 457.340(e)(1)(i)(A)'),
    part('reporting-changes', 'Which changes to report, and how', '42 CFR 457.340(e)(1)(i)(B)'),
    part('coverage-and-costs', 'The benefits and services covered, any premiums, enrollment fees and cost sharing, and how to learn more', '42 CFR 457.340(e)(1)(i)(C)'),
    part('hearing', 'Rights and responsibilities, including how to ask for a review', '42 CFR 457.340(e)(1)(i)(D)'),
    PLAIN_CHIP,
  ],
  'CHIP:denial': [
    part('reasons', 'The reasons for the decision, and the date it takes effect', '42 CFR 457.340(e)(1)(ii)(A) and 457.1180'),
    part('hearing', 'The right to a review, how to ask, the last day to ask, and the standard and expedited time frames', '42 CFR 457.340(e)(1)(ii)(B) and 457.1180'),
    part('continued-benefits', 'When enrollment and benefits may continue during a review', '42 CFR 457.1180'),
    PLAIN_CHIP,
  ],
  'WIC:denial': [
    part('reasons', 'That the person is not eligible, and the reasons, in words they can follow', '7 CFR 246.7(j)(5)'),
    part('hearing', 'The right to a fair hearing, how to ask, and the last day to ask (at least 60 days from the notice)', '7 CFR 246.9(c) and (e)'),
    part('representation', 'That the person can speak for themselves or use a relative, friend, lawyer or other person', '7 CFR 246.9(c)'),
    part('contact', 'Who to contact with questions'),
  ],
}));

const HEARING_RULES = new Map([
  ['TANF', '42 U.S.C. 602(a)(1)(B)(iii)'],
  ['LIHEAP', '42 U.S.C. 8624(b)(13)'],
]);
const generalParts = (family, kind) => kind === 'approval' ? [
  part('basis-and-date', 'What was approved, how much, and the dates it covers'),
  part('reporting-changes', 'Which changes to report, and how'),
  part('hearing', 'How to ask for a review, and the last day to ask'),
  part('contact', 'Who to contact with questions'),
] : [
  part('action-and-date', 'What was decided, and the date it takes effect'),
  part('reasons', 'The specific reasons, in words the person can follow'),
  part('rules', 'The rule or policy that supports the decision'),
  part('hearing', 'The right to a hearing or review, how to ask, and the last day to ask', HEARING_RULES.get(family) ?? null),
  part('contact', 'Who to contact with questions'),
];
const NO_APPEAL_DATE = part('no-appeal-date',
  'No appeal date is recorded with this denial. The notice text gives the last day to ask, or this program sets none');

/** The parts to check, and whether the list comes from a federal rule or is the app's general one. */
export function noticeChecklist(programCode, kind, { appealDateRecorded = true } = {}) {
  const family = noticeProgramFamily(programCode);
  const listed = PARTS.get(`${family}:${kind}`);
  return {
    source: listed ? 'federal_rule' : 'general',
    parts: [...(listed ?? generalParts(family, kind)), ...(kind === 'denial' && !appealDateRecorded ? [NO_APPEAL_DATE] : [])],
  };
}
