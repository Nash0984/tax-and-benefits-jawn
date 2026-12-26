import { noticeProgramFamily } from './noticeChecklist.js';

// The question on a request for review that asks whether benefits should continue while the decision is reviewed.
// It is asked only of someone who already had benefits. The app never holds, continues or restarts a benefit, so
// nothing here may say that benefits will continue. Rules read at eCFR and the U.S. Code on December 26, 2026.

const it = { yes: 'Yes, I want it to continue', no: 'No, it can stop' };
const them = { yes: 'Yes, I want them to continue', no: 'No, they can stop' };

const PROGRAMS = new Map([
  ['SNAP', {
    name: 'your SNAP benefits', answers: them,
    help: 'The agency must decide if they can continue. It depends on when you ask and whether your certification period has ended. If you do not answer, SNAP rules count that as yes. If the decision stays the same, you may have to pay back what you got during the review.',
    blankCountsAsYes: true,
    staffRule: 'Benefits continue when a hearing is requested within the period in the notice of adverse action and the certification period has not expired, unless the household waived it. No answer counts as asking for them.',
    citation: '7 CFR 273.15(k)(1)',
  }],
  ['MEDICAID', {
    name: 'your Medicaid', answers: it,
    help: 'The agency must decide if it can continue. It depends on when you ask for a hearing. If the decision stays the same, you may have to pay back the cost of care you got during the review.',
    staffRule: 'After advance notice, services may not be ended or reduced when a hearing is requested before the date of action, until there is a decision. They may be reinstated when it is requested not more than 10 days after the date of action.',
    citation: '42 CFR 431.230 and 431.231',
  }],
  ['CHIP', {
    name: 'your CHIP coverage', answers: it,
    help: 'The agency must decide if it can continue. Ask your agency if you could have to pay anything back.',
    staffRule: 'There must be an opportunity to continue enrollment and benefits during the review of a suspension or termination, or of a late eligibility decision.',
    citation: '42 CFR 457.1170',
  }],
  ['WIC', {
    name: 'your WIC benefits', answers: them,
    help: 'The agency must decide if they can continue. It depends on when you ask and whether your certification period has ended.',
    staffRule: 'Benefits continue when a participant appeals a termination within the 15-day advance notice period, until the hearing decision or the end of the certification period. This does not cover a denial at certification, an expired certification period, or someone who is no longer in an eligible category.',
    citation: '7 CFR 246.9(g)',
  }],
  ['TANF', {
    name: 'your cash assistance', answers: it,
    help: 'The agency must decide if it can continue, under its own rules. Ask your agency if you could have to pay anything back.',
    staffRule: 'Federal law requires a way for recipients to be heard. It does not say whether assistance continues meanwhile. Use your agency’s own TANF rules.',
    citation: '42 U.S.C. 602(a)(1)(B)(iii)',
  }],
  ['CCDF', {
    name: 'your child care assistance', answers: it,
    help: 'The agency must decide if it can continue, under its own rules. Ask your agency if you could have to pay anything back.',
    staffRule: 'No federal child care rule on this was found. Use your agency’s own rules.',
    citation: null,
  }],
]);
const OTHER = {
  name: 'your benefits', answers: them,
  help: 'The agency must decide if they can continue, under this program’s rules. Ask your agency if you could have to pay anything back.',
  staffRule: 'The app has no rule on this for this program. Check the program’s own rules.',
  citation: null,
};
// Paid once, by season or through a tax return, so there is nothing to continue.
const ONE_TIME_FAMILIES = new Set(['LIHEAP', 'SUMMER_EBT', 'EITC', 'CTC', 'VITA', 'TAX_PREPARATION', 'TAX_ADMINISTRATION',
  'PROPERTY_TAX_RELIEF', 'LOCAL_TAX_REFUND', 'BUSINESS_TAX_RELIEF', 'HOME_REPAIR', 'LOCAL_IDENTITY', 'EDUCATION_TAX_CREDITS',
  'DEPENDENT_CARE_TAX_CREDIT', 'SAVERS_TAX_CREDIT']);
const ONE_TIME_PROGRAMS = new Set(['CHI_EMERGENCY_AID']);

const programFor = (programCode) => {
  if (ONE_TIME_PROGRAMS.has(String(programCode).toUpperCase())) return null;
  const family = noticeProgramFamily(programCode);
  return ONE_TIME_FAMILIES.has(family) ? null : PROGRAMS.get(family) ?? OTHER;
};

/** The question a resident sees, or null when the program has no benefit that could continue. */
export function continuedBenefitsQuestion(programCode, noticeKind) {
  const program = programFor(programCode);
  if (!program) return null;
  // After an approval the benefit is not stopping, but it may have changed from what the person had.
  const changed = noticeKind === 'approval';
  return {
    question: changed
      ? `If this decision changed ${program.name}, do you want the earlier amount or coverage during the review?`
      : `Do you want ${program.name} to continue during the review?`,
    answers: [
      { value: 'yes', label: changed ? 'Yes, I want what I had before' : program.answers.yes },
      { value: 'no', label: changed ? 'No, use the new decision' : program.answers.no },
    ],
    help: program.help,
  };
}

/** What is saved with the request: the words the person saw, what they answered, and the rule staff must apply. */
export function continuedBenefitsAnswer(programCode, noticeKind, answer = null) {
  const program = programFor(programCode);
  const { question } = continuedBenefitsQuestion(programCode, noticeKind);
  return {
    question,
    answer: answer ?? 'not_answered',
    countsAsYes: answer === 'yes' || (answer === null && program.blankCountsAsYes === true),
    staffRule: program.staffRule,
    citation: program.citation,
  };
}
