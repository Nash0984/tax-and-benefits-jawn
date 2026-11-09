// Calculates a SNAP household's eligibility and monthly benefit from household facts and a rule set.
// All money is whole dollars per month. Each step carries the rule text and the regulation it comes from.
// Rounding: 7 CFR 273.10(e)(1)(ii) lets each State choose how it rounds net income. This calculation rounds each deduction
// and each half-of-income step to the nearest dollar, a valid reading of option (A). A State that keeps cents and rounds once
// (Georgia does) can differ by $1. The 30 percent step rounds up, which is option (1) of 273.10(e)(2)(ii)(A).

const roundPercent = (value, percent) => Math.floor((value * percent + 50) / 100); // nearest dollar, .50 rounds up
const ceilPercent = (value, percent) => Math.floor((value * percent + 99) / 100); // next higher dollar
const dollars = (n) => `$${n.toLocaleString('en-US')}`;
const people = (size) => `${size} ${size === 1 ? 'person' : 'people'}`;

const FACT_LIMITS = {
  householdSize: [1, 17], // households of 18 or more have a capped maximum allotment that is not modeled
  earnedIncome: [0, 1000000],
  unearnedIncome: [0, 1000000],
  dependentCare: [0, 1000000],
  medicalExpenses: [0, 1000000],
  shelterCosts: [0, 1000000],
};

export function validateFacts(facts) {
  for (const [name, [low, high]] of Object.entries(FACT_LIMITS)) {
    const value = facts[name];
    if (!Number.isInteger(value) || value < low || value > high) {
      throw new RangeError(`${name} must be a whole number from ${low} to ${high}`);
    }
  }
  for (const name of ['hasElderlyOrDisabledMember', 'categoricallyEligible', 'initialMonth']) {
    if (typeof facts[name] !== 'boolean') throw new TypeError(`${name} must be true or false`);
  }
}

export function valueForSize(table, size) {
  return size <= 8 ? table.bySize[String(size)] : table.bySize['8'] + (size - 8) * table.eachAdditionalMember;
}

export function standardDeductionForSize(rules, size) {
  return size >= 6 ? rules.standardDeduction.sixOrMoreMembers : rules.standardDeduction.bySize[String(size)];
}

// Households with no elderly or disabled member, and not categorically eligible, must pass the gross income test.
function grossIncomeStep(context, grossIncome) {
  const { facts, rules, cite, size } = context;
  const limit = valueForSize(rules.grossMonthlyIncomeLimit, size);
  if (facts.categoricallyEligible || facts.hasElderlyOrDisabledMember) {
    return {
      failed: false,
      step: {
        id: 'gross-income-test',
        title: 'Gross income test',
        rule: facts.categoricallyEligible
          ? 'A categorically eligible household does not have to meet the income tests.'
          : 'A household with an elderly or disabled member only has to meet the net income test.',
        calculation: 'Does not apply',
        result: 'Skipped',
        cite: cite.eligibilityTests,
      },
    };
  }
  const passes = grossIncome <= limit;
  return {
    failed: !passes,
    reason: `Gross income of ${dollars(grossIncome)} is over the limit of ${dollars(limit)}.`,
    step: {
      id: 'gross-income-test',
      title: 'Is gross income at or under the limit?',
      rule: `A household with no elderly or disabled member must have gross income at or under the limit for ${people(size)}.`,
      calculation: `${dollars(grossIncome)} compared with ${dollars(limit)}`,
      result: passes ? 'Yes' : 'No',
      cite: cite.grossLimit,
    },
  };
}

function earnedAndStandardSteps(context) {
  const { facts, rules, cite, size } = context;
  const earnedDeduction = roundPercent(facts.earnedIncome, rules.earnedIncomeDeductionPercent);
  const standardDeduction = standardDeductionForSize(rules, size);
  return {
    amount: earnedDeduction + standardDeduction,
    steps: [
      {
        id: 'earned-income-deduction',
        title: 'Earned income deduction',
        rule: `${rules.earnedIncomeDeductionPercent} percent of earned income is deducted.`,
        calculation: `${rules.earnedIncomeDeductionPercent}% × ${dollars(facts.earnedIncome)}`,
        result: dollars(earnedDeduction),
        cite: cite.earnedIncomeDeduction,
      },
      {
        id: 'standard-deduction',
        title: 'Standard deduction',
        rule: `Fixed amount for a household of ${people(size)}.`,
        calculation: 'Fiscal year table',
        result: dollars(standardDeduction),
        cite: cite.standardDeduction,
      },
    ],
  };
}

function medicalAndCareSteps(context) {
  const { facts, rules, cite } = context;
  const steps = [];
  let amount = 0;
  if (facts.hasElderlyOrDisabledMember && facts.medicalExpenses > 0) {
    const medicalDeduction = Math.max(0, facts.medicalExpenses - rules.excessMedicalThreshold);
    amount += medicalDeduction;
    steps.push({
      id: 'medical-deduction',
      title: 'Medical expenses deduction',
      rule: `For an elderly or disabled member, medical costs above ${dollars(rules.excessMedicalThreshold)} are deducted.`,
      calculation: `${dollars(facts.medicalExpenses)} − ${dollars(rules.excessMedicalThreshold)}`,
      result: dollars(medicalDeduction),
      cite: cite.medicalDeduction,
    });
  }
  if (facts.dependentCare > 0) {
    amount += facts.dependentCare;
    steps.push({
      id: 'dependent-care-deduction',
      title: 'Dependent care deduction',
      rule: 'Allowable dependent care costs are deducted.',
      calculation: dollars(facts.dependentCare),
      result: dollars(facts.dependentCare),
      cite: cite.dependentCareDeduction,
    });
  }
  return { amount, steps };
}

function shelterStep(context, incomeBeforeShelter) {
  const { facts, rules, cite } = context;
  if (facts.shelterCosts <= 0) return { amount: 0, steps: [] };
  const halfIncome = roundPercent(incomeBeforeShelter, rules.excessShelterHalfIncomePercent);
  const excess = Math.max(0, facts.shelterCosts - halfIncome);
  const uncapped = facts.hasElderlyOrDisabledMember;
  const deduction = uncapped ? excess : Math.min(excess, rules.maximumExcessShelterDeduction);
  return {
    amount: deduction,
    steps: [
      {
        id: 'excess-shelter-deduction',
        title: 'Excess shelter deduction',
        rule: uncapped
          ? 'Shelter costs above half of remaining income are deducted. There is no cap for a household with an elderly or disabled member.'
          : `Shelter costs above half of remaining income are deducted, up to ${dollars(rules.maximumExcessShelterDeduction)}.`,
        calculation: `${dollars(facts.shelterCosts)} − ${dollars(halfIncome)} = ${dollars(excess)}${deduction < excess ? `, capped at ${dollars(deduction)}` : ''}`,
        result: dollars(deduction),
        cite: cite.excessShelterDeduction,
      },
    ],
  };
}

function netIncomeStep(context, grossIncome, netIncome) {
  const { facts, rules, cite, size } = context;
  const limit = valueForSize(rules.netMonthlyIncomeLimit, size);
  const testApplies = !facts.categoricallyEligible;
  const passes = netIncome <= limit;
  return {
    failed: testApplies && !passes,
    reason: `Net income of ${dollars(netIncome)} is over the limit of ${dollars(limit)}.`,
    step: {
      id: 'net-income-test',
      title: testApplies ? 'Is net income at or under the limit?' : 'Net income',
      rule: testApplies
        ? `Net income must be at or under ${dollars(limit)} for a household of ${size}.`
        : 'A categorically eligible household does not have to meet the net income test.',
      calculation: `${dollars(grossIncome)} − deductions = ${dollars(netIncome)}`,
      result: testApplies ? (passes ? 'Yes' : 'No') : dollars(netIncome),
      cite: facts.hasElderlyOrDisabledMember ? cite.eligibilityTests : cite.netLimit,
    },
  };
}

function householdShareStep(context, netIncome) {
  const { rules, cite } = context;
  const share = ceilPercent(netIncome, rules.householdSharePercent);
  return {
    share,
    step: {
      id: 'household-share',
      title: 'Share the household pays',
      rule: `The household pays ${rules.householdSharePercent} percent of net income, rounded up to the next dollar.`,
      calculation: `${rules.householdSharePercent}% × ${dollars(netIncome)} = $${((netIncome * rules.householdSharePercent) / 100).toFixed(2)}`,
      result: dollars(share),
      cite: cite.householdShare,
    },
  };
}

// Applies the first month and minimum benefit rules to the allotment (maximum allotment minus the household share).
function benefitFromAllotment(context, allotment) {
  const { facts, rules, cite, size } = context;
  const initialMinimum = rules.initialMonthMinimumAllotment;
  const base = { benefit: 0, reason: '', outcome: 'benefit', rule: `Maximum benefit for ${people(size)} minus the household share.`, cite: cite.householdShare };
  if (facts.initialMonth && allotment < initialMinimum) {
    return {
      ...base,
      outcome: 'no_benefit_initial_month',
      reason: `The first month benefit would be under ${dollars(initialMinimum)}, so none is issued.`,
      rule: `No benefit is issued for the first month when it would be under ${dollars(initialMinimum)}.`,
      cite: cite.initialMonthMinimum,
    };
  }
  if (size <= 2 && !facts.initialMonth) {
    const belowMinimum = allotment < rules.minimumBenefit;
    return {
      ...base,
      benefit: Math.max(allotment, rules.minimumBenefit),
      rule: belowMinimum ? `Households of 1 or 2 people receive at least the ${dollars(rules.minimumBenefit)} minimum benefit after the first month.` : base.rule,
      cite: belowMinimum ? cite.minimumBenefit : base.cite,
    };
  }
  if (allotment <= 0) {
    return { ...base, outcome: 'no_benefit', reason: 'Net income is too high for any benefit.', cite: cite.noBenefitLargeHousehold };
  }
  return { ...base, benefit: allotment };
}

export function calculateSnapBenefit(facts, rules) {
  validateFacts(facts);
  const context = { facts, rules, cite: rules.citations, size: facts.householdSize };
  const steps = [];
  const grossIncome = facts.earnedIncome + facts.unearnedIncome;
  let outcome = 'benefit';
  let reason = '';

  const gross = grossIncomeStep(context, grossIncome);
  steps.push(gross.step);
  if (gross.failed) {
    outcome = 'not_eligible_gross';
    reason = gross.reason;
  }

  const basic = earnedAndStandardSteps(context);
  const care = medicalAndCareSteps(context);
  steps.push(...basic.steps, ...care.steps);
  const incomeBeforeShelter = Math.max(0, grossIncome - basic.amount - care.amount);
  const shelter = shelterStep(context, incomeBeforeShelter);
  steps.push(...shelter.steps);

  const netIncome = Math.max(0, incomeBeforeShelter - shelter.amount);
  const net = netIncomeStep(context, grossIncome, netIncome);
  steps.push(net.step);
  if (net.failed && outcome === 'benefit') {
    outcome = 'not_eligible_net';
    reason = net.reason;
  }

  const { share, step: shareStep } = householdShareStep(context, netIncome);
  steps.push(shareStep);
  const allotment = valueForSize(rules.maximumAllotment, context.size) - share;

  let benefit = 0;
  let benefitRule = `Maximum benefit for ${people(context.size)} minus the household share.`;
  let benefitCite = context.cite.householdShare;
  if (outcome === 'benefit') {
    const decided = benefitFromAllotment(context, allotment);
    ({ outcome, reason, benefit } = decided);
    benefitRule = decided.rule;
    benefitCite = decided.cite;
  }
  const maximum = valueForSize(rules.maximumAllotment, context.size);
  steps.push({
    id: 'monthly-benefit',
    title: 'Monthly benefit',
    rule: benefitRule,
    calculation: `${dollars(maximum)} − ${dollars(share)} = ${allotment < 0 ? `−${dollars(-allotment)}` : dollars(allotment)}`,
    result: dollars(benefit),
    cite: benefitCite,
  });

  return {
    ruleSetId: rules.id,
    outcome,
    reason,
    eligible: benefit > 0,
    benefit,
    grossIncome,
    netIncome,
    householdShare: share,
    allotmentBeforeMinimum: allotment,
    steps: steps.map((step, index) => ({ number: index + 1, ...step })),
  };
}
