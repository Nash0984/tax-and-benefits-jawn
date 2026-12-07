import { parentPort, workerData } from 'node:worker_threads';
import { init, killThreads } from 'z3-solver';
import { usesJurisdictionOptions, validateFacts, valueForSize, standardDeductionForSize } from '../calculation/calculateSnapBenefit.js';
import { comparableMonthlyCents, isValidIncomeDate, MAXIMUM_SUPPORTED_MONTHLY_AMOUNT, monthlyEquivalentsForCandidate } from '../income/incomeEvidence.js';
import { sameCode } from '../identifiers/codeIdentity.js';
import { compilePartnerMonth } from './partnerMonthConstraints.js';
import { compilePortfolio } from './portfolioExpressions.js';
import { checkArchivedPortfolioResult } from './archivedPortfolioReplay.js';
import { checkArchivedPartnerMonthResult } from './archivedPartnerMonthReplay.js';
import { solveSharedRuleConstraints } from './shared/evaluator.js';

const api = await init();
try {
  // The 5.4.1 JS binding checks context options before its context pointer exists.
  // Set proof production on this worker's isolated Z3 module instead.
  api.setParam('proof', 'true');
  const c = new api.Context('benefits');
  const solver = new c.Solver();
  solver.set('timeout', 5000);
  if (workerData.kind === 'shared_records') {
    parentPort.postMessage(await solveSharedRuleConstraints({
      c, solver, compiled: workerData.compiled, solverVersion: api.getFullVersion(),
    }));
  } else if (workerData.kind === 'archived_portfolio_replay') {
    parentPort.postMessage(await checkArchivedPortfolioResult({
      c, solver, replaySolverVersion: api.getFullVersion(), evidence: workerData.evidence, ruleCount: workerData.ruleCount,
    }));
  } else if (workerData.kind === 'archived_partner_month_replay') {
    parentPort.postMessage(await checkArchivedPartnerMonthResult({
      c, solver, replaySolverVersion: api.getFullVersion(), evidence: workerData.evidence,
    }));
  } else {
    await solveEvaluation(c, solver, api.getFullVersion());
  }
} catch {
  parentPort.postMessage({ status: 'failed', reasonCode: 'solver_execution_failed' });
} finally {
  await killThreads(api.em);
  parentPort.close();
}

async function solveEvaluation(c, solver, solverVersion) {
  const values = {};
  const integer = (name, value) => {
    const v = c.Int.const(name);
    solver.add(v.eq(value));
    values[name] = v;
    return v;
  };
  const derived = (name, expression) => {
    const v = c.Int.const(name);
    solver.add(v.eq(expression));
    values[name] = v;
    return v;
  };
  const max = (a, b) => c.If(c.Int.val(a).ge(b), a, b);
  const nonnegative = (a) => c.If(a.ge(0), a, 0);
  const { kind, facts, rules } = workerData;
  if (kind === 'snap') {
    validateFacts(facts);
    // Child support, homeless, utility allowance and proration facts are not modelled here, so a job carrying them
    // cannot be proved and fails closed instead of agreeing with a calculation it did not check.
    if (usesJurisdictionOptions(facts)) throw new Error('Unsupported SNAP facts for the solver.');
    const earned = integer('earned_income', facts.earnedIncome);
    const unearned = integer('unearned_income', facts.unearnedIncome);
    const care = integer('dependent_care', facts.dependentCare);
    const medical = integer('medical_expenses', facts.medicalExpenses);
    const shelter = integer('shelter_costs', facts.shelterCosts);
    const gross = derived('gross_income', earned.add(unearned));
    const earnedDeduction = derived('earned_deduction', earned.mul(rules.earnedIncomeDeductionPercent).add(50).div(100));
    const medicalDeduction = derived('medical_deduction',
      facts.hasElderlyOrDisabledMember ? nonnegative(medical.sub(rules.excessMedicalThreshold)) : c.Int.val(0));
    const beforeShelter = derived('income_before_shelter', nonnegative(gross
      .sub(earnedDeduction).sub(standardDeductionForSize(rules, facts.householdSize)).sub(medicalDeduction).sub(care)));
    const half = derived('half_income', beforeShelter.mul(rules.excessShelterHalfIncomePercent).add(50).div(100));
    const excess = nonnegative(shelter.sub(half));
    const shelterDeduction = derived('shelter_deduction', facts.hasElderlyOrDisabledMember ? excess
      : c.If(excess.le(rules.maximumExcessShelterDeduction), excess, rules.maximumExcessShelterDeduction));
    const net = derived('net_income', nonnegative(beforeShelter.sub(shelterDeduction)));
    const share = derived('household_share', net.mul(rules.householdSharePercent).add(99).div(100));
    const allotment = derived('allotment_before_minimum', c.Int.val(valueForSize(rules.maximumAllotment, facts.householdSize)).sub(share));
    const grossFails = facts.categoricallyEligible || facts.hasElderlyOrDisabledMember
      ? c.Bool.val(false) : gross.gt(valueForSize(rules.grossMonthlyIncomeLimit, facts.householdSize));
    const netFails = facts.categoricallyEligible ? c.Bool.val(false) : net.gt(valueForSize(rules.netMonthlyIncomeLimit, facts.householdSize));
    // Outcome codes are fixed compiler vocabulary, never supplied by an LLM.
    const outcome = derived('outcome_code', c.If(grossFails, 1, c.If(netFails, 2,
      facts.initialMonth
        ? c.If(allotment.lt(rules.initialMonthMinimumAllotment), 3, c.If(allotment.le(0), 4, 0))
        : facts.householdSize <= rules.minimumBenefitHouseholdSize ? 0 : c.If(allotment.le(0), 4, 0))));
    derived('benefit', c.If(outcome.eq(0),
      !facts.initialMonth && facts.householdSize <= rules.minimumBenefitHouseholdSize ? max(rules.minimumBenefit, allotment) : allotment, 0));
  } else if (kind === 'income') {
    const evidence = facts.evidence;
    const amount = integer('monthly_amount', Number.isSafeInteger(evidence?.monthlyPay) ? evidence.monthlyPay : -1);
    const reported = integer('reported_amount', Number.isSafeInteger(facts.reportedMonthlyIncome) ? facts.reportedMonthlyIncome : -1);
    const program = integer('snap_program', sameCode(evidence?.program, 'SNAP') ? 1 : 0);
    const provenance = integer('source_provenance', evidence?.sourceAdapterId && evidence?.sourceRecordId && evidence?.sourceEnvironment ? 1 : 0);
    const validDates = isValidIncomeDate(evidence?.periodStart) && isValidIncomeDate(evidence?.periodEnd);
    const dates = integer('valid_period_dates', validDates ? 1 : 0);
    const start = integer('period_start', validDates ? Math.trunc(Date.parse(evidence.periodStart) / 86400000) : 0);
    const end = integer('period_end', validDates ? Math.trunc(Date.parse(evidence.periodEnd) / 86400000) : 0);
    const verified = integer('source_verified', evidence?.sourceVerified === true ? 1 : 0);
    const maximumMonthlyAmount = rules?.maximumMonthlyAmount ?? MAXIMUM_SUPPORTED_MONTHLY_AMOUNT;
    const valid = c.And(program.eq(1), provenance.eq(1), dates.eq(1), start.le(end),
      amount.ge(0), amount.le(maximumMonthlyAmount), reported.ge(0), reported.le(maximumMonthlyAmount));
    // 0 verified, 1 conflict, 2 unknown; matching model facts alone never verifies a source.
    derived('outcome_code', c.If(valid, c.If(amount.neq(reported), 1, c.If(verified.eq(1), 0, 2)), 2));
  } else if (kind === 'candidate') {
    const items = facts.candidate.items;
    const reportedCents = Number.isSafeInteger(facts.reportedMonthlyIncome) && facts.reportedMonthlyIncome >= 0
      && facts.reportedMonthlyIncome <= MAXIMUM_SUPPORTED_MONTHLY_AMOUNT
      ? Number(BigInt(facts.reportedMonthlyIncome) * 100n) : -1;
    const report = integer('reported_amount_cents', reportedCents);
    const contradictions = [];
    const maximumMonthlyAmount = rules?.maximumMonthlyAmount ?? MAXIMUM_SUPPORTED_MONTHLY_AMOUNT;
    const outOfPolicyRange = [
      report.lt(0),
      report.gt(maximumMonthlyAmount * 100),
    ];
    // The monthly conversion is fixed arithmetic done before solving, as the SNAP kind takes its table values.
    const figures = monthlyEquivalentsForCandidate(facts.candidate);
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      const amount = integer(`gross_pay_cents_${i}`, item.grossPayCents);
      if (item.payFrequency !== 'unknown') {
        outOfPolicyRange.push(figures[i].status === 'converted'
          ? integer(`monthly_equivalent_cents_${i}`, figures[i].monthlyCents).gt(maximumMonthlyAmount * 100)
          : c.Bool.val(true));
      }
      const comparable = comparableMonthlyCents(item, figures[i]);
      if (items.length === 1 && comparable !== null) contradictions.push(integer(`comparable_monthly_cents_${i}`, Number(comparable)).neq(report));
      for (let j = 0; j < i; j++) {
        const other = items[j];
        if (item.payPeriodStart === other.payPeriodStart && item.payPeriodEnd === other.payPeriodEnd && item.payFrequency === other.payFrequency) {
          contradictions.push(amount.neq(values[`gross_pay_cents_${j}`]));
        }
      }
    }
    const outsidePolicy = c.Or(...outOfPolicyRange);
    const mismatch = contradictions.length ? c.Or(...contradictions) : c.Bool.val(false);
    derived('outcome_code', c.If(outsidePolicy, 2, c.If(mismatch, 1, 2)));
  } else if (kind === 'partner_month') {
    compilePartnerMonth({ c, integer, derived, facts, rules });
  } else if (kind === 'portfolio') {
    compilePortfolio({ c, solver, values, facts, rules });
  } else {
    throw new Error('Unsupported solver job.');
  }
  // Capture the executable constraints before checking; no post-check model assignments.
  const smtlib = solver.toString();
  const status = await solver.check();
  if (status !== 'sat') {
    parentPort.postMessage({ status, solver: solverVersion, smtlib, model: null });
  } else {
    const model = solver.model();
    const decoded = Object.fromEntries(Object.entries(values).map(([name, value]) => [name, Number(model.eval(value).toString())]));
    const outputs = kind === 'snap' ? ['outcome_code', 'benefit', 'net_income', 'household_share']
      : kind === 'partner_month' ? ['outcome_code', 'approved_hours', 'approved_exemptions', 'hours_deficit']
        : kind === 'portfolio' ? ['outcome_code', ...rules.encodings.map((_item, index) => `portfolio_check_${index}`)] : ['outcome_code'];
    const alternate = c.Or(...outputs.map((name) => values[name].neq(decoded[name])));
    solver.add(alternate);
    const uniqueness = await solver.check();
    const proof = uniqueness === 'unsat' ? solver.proof()?.toString() ?? null : null;
    if (proof && Buffer.byteLength(proof) > 1024 * 1024) throw new Error('Proof exceeds the supported evidence limit.');
    parentPort.postMessage({
      status, solver: solverVersion, smtlib, uniqueness, uniquenessAssertion: alternate.toString(), proof,
      model: decoded,
    });
  }
}
