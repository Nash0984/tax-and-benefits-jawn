import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { calculateSnapBenefit } from '../src/calculation/calculateSnapBenefit.js';
import { categoricalNetIncomeReview } from '../src/calculation/categoricalNetIncomeTest.js';
import { findRuleSet, loadRuleSets } from '../src/calculation/snapRules.js';

const ruleSets = loadRuleSets(fileURLToPath(new URL('../rules/', import.meta.url)));
const rules = findRuleSet(ruleSets, 'SNAP', '2026-11-02');
const household = (householdSize, earnedIncome) => ({ householdSize, hasElderlyOrDisabledMember: false,
  categoricallyEligible: true, earnedIncome, unearnedIncome: 0, dependentCare: 0, medicalExpenses: 0,
  shelterCosts: 0, initialMonth: false });
const review = (jurisdictionCode, facts, date = '2026-11-02') => categoricalNetIncomeReview({
  jurisdictionCode, date, facts, calculation: calculateSnapBenefit(facts, rules), rules });

test('a categorically eligible household of 3 over the net limit goes to staff in the four states', () => {
  for (const code of ['GA', 'LA', 'RI', 'VT']) {
    const result = review(code, household(3, 4000));
    assert.ok(result, code);
    assert.match(result.detail, new RegExp(`^${code} applies the net income test to a categorically eligible household of 3 or more`));
    assert.match(result.detail, /Staff decide/);
  }
});

test('households of 1 or 2, households under the net limit and other states keep the calculation', () => {
  assert.equal(review('GA', household(2, 4000)), null);
  assert.equal(review('GA', household(3, 1000)), null);
  assert.equal(review('PA', household(3, 4000)), null);
  assert.equal(review('GA', { ...household(3, 4000), categoricallyEligible: false }), null);
});

test('a rule that cannot be read sends the household to staff, and a missing rule does not', () => {
  const facts = household(3, 4000);
  const calculation = calculateSnapBenefit(facts, rules);
  const failing = (code) => ({ resolve() { throw Object.assign(new Error('x'), { code }); } });
  assert.equal(categoricalNetIncomeReview({ jurisdictionCode: 'GA', date: '2027-10-01', facts, calculation, rules,
    release: failing('rule_not_available') }), null);
  const expired = categoricalNetIncomeReview({ jurisdictionCode: 'GA', date: '2027-10-01', facts, calculation, rules,
    release: failing('rule_expired') });
  assert.match(expired.detail, /could not be read for 2027-10-01 \(rule_expired\)/);
});
