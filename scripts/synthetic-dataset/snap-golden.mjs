// Reuse the repository's existing hand-worked FY2026 regression examples.
// These are historical federal-base calculation checks, not state-specific
// categorical-eligibility decisions and not current FY2027 determinations.
const baseFacts = {
  householdSize: 1, hasElderlyOrDisabledMember: false, categoricallyEligible: false,
  earnedIncome: 0, unearnedIncome: 0, dependentCare: 0, medicalExpenses: 0,
  shelterCosts: 0, initialMonth: true,
};
export const snapGoldenCases = [
  ['wages_1200', { earnedIncome: 1200 }, 72, 'benefit'],
  ['wages_1350', { earnedIncome: 1350 }, 36, 'benefit'],
  ['gross_at_limit', { earnedIncome: 1696 }, 0, 'no_benefit_initial_month'],
  ['gross_above_limit', { earnedIncome: 1697 }, 0, 'not_eligible_gross'],
  ['household_three', { householdSize: 3, earnedIncome: 2000 }, 367, 'benefit'],
  ['elder_medical_shelter', { hasElderlyOrDisabledMember: true, unearnedIncome: 1000, medicalExpenses: 135, shelterCosts: 800 }, 226, 'benefit'],
  ['large_household', { householdSize: 9 }, 2007, 'benefit'],
].map(([id, facts, benefitDollars, outcome]) => ({
  id, synthetic: true, asOf: '2026-01-15', currency: 'USD', units: 'whole_dollars',
  jurisdictionScope: 'FY2026 federal base, 48 contiguous states and DC; not state categorical tables',
  provenance: 'Existing hand-worked cases in tests/calculation.test.js; not newly independently legally reviewed',
  facts: { ...baseFacts, ...facts }, expected: { benefitDollars, outcome },
}));
