import { h } from './shared.js';
import { differentRuleResult, evidenceHelp, originalRuleResult } from './evidence-help.js';

export { ruleCheckStatus } from './evidence-help.js';

const explanations = {
  'Original rule check': 'The rule engine checks whether the recorded inputs and rules can fit together. That does not verify the inputs or determine eligibility.',
  'Different-result check': 'The engine tries to find a different result for any rule or for the overall check using the same inputs and rules. If none is possible, the recorded results are fixed by those inputs and rules.',
  'Saved Z3 proof': 'Z3 saves the steps it used to rule out a different result. This screen does not independently check those steps. The app retains the original proof even when its format cannot be checked independently.',
  'Independent certificate': 'A separate offline checker can check the steps in a separate certificate without rerunning the calculation. The app does not create that certificate automatically or save its verdict here.',
  'Archived result replay': 'Replay means rerunning saved inputs and rules to see whether they still give the recorded result. It does not check the steps in the original proof. Opening this record does not run a replay.',
  'Record fingerprints': 'A fingerprint is a short value calculated from a record. Comparing it with a trusted copy can flag a change. It does not verify the facts, prove who approved them, or make a decision.',
};

export function ruleCheckOutcome(code) {
  return code === 0 ? 'All rules checked were met' : code === 1 ? 'At least one rule checked was not met' : 'Result not recorded';
}

export function portfolioProofHelp(solver) {
  const values = {
    'Original rule check': originalRuleResult(solver?.status),
    'Different-result check': differentRuleResult(solver?.uniqueness),
    'Saved Z3 proof': solver?.proof ? 'Original proof saved. This screen does not verify that proof.'
      : 'No original proof is recorded for this check.',
    'Independent certificate': 'No independent checker verdict is recorded here.',
  };
  return h('div', { class: 'portfolio-proof-help' },
    h('p', {}, 'A rule check is not a benefits decision. It does not verify the facts or establish that the rules cover everything the law requires.'),
    Object.entries(explanations).map(([term, explanation]) => h('div', { class: 'portfolio-proof-term' },
      values[term] ? h('p', {}, h('strong', {}, `${term}: `), values[term]) : null,
      evidenceHelp(`About ${term[0].toLowerCase()}${term.slice(1)}`, explanation))));
}
