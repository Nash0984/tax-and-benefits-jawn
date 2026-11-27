import { AppError } from '../errors.js';
import { calculateSnapBenefit, calculationErrorKind, validateFacts } from '../calculation/calculateSnapBenefit.js';
import { runZ3 } from '../rules/z3Engine.js';

const CALCULATION_FIELDS = Object.freeze([
  'householdSize',
  'earnedIncome',
  'unearnedIncome',
  'dependentCare',
  'medicalExpenses',
  'shelterCosts',
  'hasElderlyOrDisabledMember',
  'categoricallyEligible',
  'initialMonth',
]);

const OUTCOME_CODES = Object.freeze({
  benefit: 0,
  not_eligible_gross: 1,
  not_eligible_net: 2,
  no_benefit_initial_month: 3,
  no_benefit: 4,
});

export async function evaluateSnapBenefit({ facts, ruleSet, solver = runZ3 }) {
  const calculationFacts = Object.fromEntries(CALCULATION_FIELDS.map((name) => [name, facts?.[name]]));
  try {
    validateFacts(calculationFacts);
  } catch {
    throw new AppError(400, 'invalid_program_facts', 'Complete the required SNAP facts using whole dollars per month and the stated household values.');
  }
  if (!Number.isSafeInteger(facts?.monthlyGrossIncome)
    || facts.monthlyGrossIncome !== calculationFacts.earnedIncome + calculationFacts.unearnedIncome) {
    throw new AppError(409, 'program_income_reconciliation_required',
      'Reconcile the applicant-reported gross monthly income with the staff-verified earned and unearned amounts before calculating.');
  }
  if (!ruleSet || typeof ruleSet.id !== 'string') {
    throw new AppError(409, 'program_snap_rules_unavailable', 'No dated SNAP calculation rule set is attached to this filing.');
  }

  let calculation;
  try {
    calculation = calculateSnapBenefit(calculationFacts, ruleSet);
  } catch (error) {
    // Facts the calculator cannot work out exactly, such as a household of 2^50, are an input error; a rule file
    // with no value for the household is a policy gap. Anything else stays a server fault.
    const kind = calculationErrorKind(error);
    if (kind === 'input') throw new AppError(400, 'invalid_program_facts', `The SNAP facts cannot be calculated: ${error.message.replace(/\.$/, '')}.`);
    if (kind === 'policy') throw new AppError(409, 'program_snap_rules_unavailable', `The dated SNAP rules do not cover this household: ${error.message.replace(/\.$/, '')}.`);
    throw error;
  }
  const proof = await solver({ kind: 'snap', facts: calculationFacts, rules: ruleSet });
  if (proof.status !== 'sat' || proof.uniqueness !== 'unsat' || !proof.proof
    || !Object.hasOwn(OUTCOME_CODES, calculation.outcome)
    || proof.model?.outcome_code !== OUTCOME_CODES[calculation.outcome]
    || proof.model?.benefit !== calculation.benefit
    || proof.model?.net_income !== calculation.netIncome
    || proof.model?.household_share !== calculation.householdShare) {
    throw new AppError(503, 'program_snap_proof_inconclusive',
      'The SNAP calculation could not be independently proved against its dated rule set. No decision was made.');
  }

  return { calculation, proof, compilerVersion: 'snap-benefit-z3-v1' };
}
