import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { calculateSnapBenefit, SnapPolicyUnknownError } from '../src/calculation/calculateSnapBenefit.js';
import { findRuleSet, loadRuleSets } from '../src/calculation/snapRules.js';
import { jurisdictionDeductionsFor, loadJurisdictionDeductions } from '../src/calculation/snapJurisdictionDeductions.js';
import { createHandler } from '../src/mcp/server.js';

const ruleSets = loadRuleSets(fileURLToPath(new URL('../rules/', import.meta.url)));
const deductionSets = loadJurisdictionDeductions(fileURLToPath(new URL('../rules/snap-jurisdiction-deductions/', import.meta.url)), ruleSets);
const fy2027 = findRuleSet(ruleSets, 'SNAP', '2026-11-16');
const fy2026 = findRuleSet(ruleSets, 'SNAP', '2026-01-15');
const maryland2027 = jurisdictionDeductionsFor(deductionSets, 'MD', '2026-11-16');
const maryland2026 = jurisdictionDeductionsFor(deductionSets, 'MD', '2026-01-15');

const base = {
  householdSize: 3, hasElderlyOrDisabledMember: false, categoricallyEligible: false, earnedIncome: 0, unearnedIncome: 0,
  dependentCare: 0, medicalExpenses: 0, shelterCosts: 0, initialMonth: false,
};

test('Maryland values come from the dated Maryland sources and stay within the federal maximum', () => {
  assert.deepEqual(maryland2027.utilityAllowances, { heating_and_cooling: 592, limited: 362, telephone: 42 });
  assert.deepEqual(maryland2026.utilityAllowances, { heating_and_cooling: 572, limited: 350, telephone: 40 });
  assert.equal(maryland2027.homelessShelterDeductionCents, 20566);
  assert.equal(fy2027.homelessShelterDeductionMaximumCents, 20566);
  assert.equal(fy2026.homelessShelterDeductionMaximumCents, 19899);
  assert.equal(jurisdictionDeductionsFor(deductionSets, 'PA', '2026-11-16'), null, 'no other jurisdiction is recorded');
});

test('H7: 3 people with no income applying November 16 get $404 for the first month, not $808 (7 CFR 273.10(a)(1)(ii))', () => {
  const result = calculateSnapBenefit({ ...base, initialMonth: true, applicationDate: '2026-11-16' }, fy2027, maryland2027);
  assert.equal(result.benefit, 404);
  const step = result.steps.find((item) => item.id === 'initial-month-proration');
  assert.match(step.cite, /273\.10\(a\)\(1\)\(ii\)/);
  assert.match(step.calculation, /15/);
});

test('proration: the 30-day and exact-days methods differ in a 31-day month, so an unrecorded method is unknown', () => {
  assert.throws(() => calculateSnapBenefit({ ...base, initialMonth: true, applicationDate: '2026-12-16' }, fy2027, maryland2027), SnapPolicyUnknownError);
  const thirtyDay = calculateSnapBenefit({ ...base, initialMonth: true, applicationDate: '2026-12-16' }, fy2027, { ...maryland2027, prorationMethod: 'standard_30_day' });
  assert.equal(thirtyDay.benefit, 404); // 808 x 15 / 30
  const exact = calculateSnapBenefit({ ...base, initialMonth: true, applicationDate: '2026-12-16' }, fy2027, { ...maryland2027, prorationMethod: 'exact_days' });
  assert.equal(exact.benefit, 417); // 808 x 16 / 31, rounded down
  const thirtyFirst = calculateSnapBenefit({ ...base, initialMonth: true, applicationDate: '2026-12-31' }, fy2027, { ...maryland2027, prorationMethod: 'standard_30_day' });
  assert.equal(thirtyFirst.benefit, 26); // treated as the 30th: 808 x 1 / 30
});

test('proration: a prorated first month under $10 issues nothing (7 CFR 273.10(a)(1)(iii)(C))', () => {
  const result = calculateSnapBenefit({ ...base, householdSize: 1, initialMonth: true, applicationDate: '2026-11-30' }, fy2027, maryland2027);
  assert.equal(result.benefit, 10); // 306 x 1 / 30 = 10.2, rounded down to 10, is issued
  assert.equal(calculateSnapBenefit({ ...base, householdSize: 1, earnedIncome: 900, initialMonth: true, applicationDate: '2026-11-30' }, fy2027, maryland2027).benefit, 0);
});

test('H8: a homeless person with $500 SSI gets $282 with the $205.66 homeless shelter deduction', () => {
  const result = calculateSnapBenefit({ ...base, householdSize: 1, unearnedIncome: 500, homeless: true }, fy2027, maryland2027);
  assert.equal(result.benefit, 282);
  assert.equal(result.netIncome, 77);
  const step = result.steps.find((item) => item.id === 'homeless-shelter-deduction');
  assert.equal(step.result, '$206');
  assert.match(step.cite, /273\.9\(d\)\(6\)\(i\)/);
  assert.equal(result.steps.some((item) => item.id === 'excess-shelter-deduction'), false);
});

test('homeless: the household cannot take both deductions, and an unrecorded jurisdiction is unknown', () => {
  assert.throws(() => calculateSnapBenefit({ ...base, householdSize: 1, homeless: true, shelterCosts: 300 }, fy2027, maryland2027), /both/);
  assert.throws(() => calculateSnapBenefit({ ...base, householdSize: 1, homeless: true }, fy2027, null), SnapPolicyUnknownError);
});

test('child support paid is deducted in Maryland (7 CFR 273.9(d)(5); Maryland SNAP Manual 409.3(G))', () => {
  const result = calculateSnapBenefit({ ...base, earnedIncome: 2000, dependentCare: 200, shelterCosts: 1200, childSupportPaid: 300 }, fy2027, maryland2027);
  // 2,000 - 400 - 217 - 200 - 300 = 883; half 442; excess 758; net 125; share 38; 808 - 38
  assert.equal(result.netIncome, 125);
  assert.equal(result.benefit, 770);
  assert.ok(result.steps.some((item) => item.id === 'child-support-deduction' && /273\.9\(d\)\(5\)/.test(item.cite)));
  assert.throws(() => calculateSnapBenefit({ ...base, childSupportPaid: 300 }, fy2027, null), SnapPolicyUnknownError);
});

test('Maryland heating and cooling allowance is added to shelter costs (7 CFR 273.9(d)(6)(iii))', () => {
  const result = calculateSnapBenefit({ ...base, earnedIncome: 2000, shelterCosts: 700, utilityAllowance: 'heating_and_cooling' }, fy2027, maryland2027);
  // shelter 700 + 592 = 1,292; 2,000 - 400 - 217 = 1,383; half 692; excess 600; net 783; share 235; 808 - 235
  assert.equal(result.benefit, 573);
  assert.equal(calculateSnapBenefit({ ...base, earnedIncome: 2000, shelterCosts: 700, utilityAllowance: 'telephone' }, fy2027, maryland2027).netIncome, 1383 - Math.max(0, 742 - 692));
  assert.throws(() => calculateSnapBenefit({ ...base, utilityAllowance: 'heating_and_cooling' }, fy2027, null), SnapPolicyUnknownError);
  assert.throws(() => calculateSnapBenefit({ ...base, utilityAllowance: 'electric_only' }, fy2027, maryland2027), /utilityAllowance/);
});

test('without the new facts the calculation is unchanged (test household H1 still $635)', () => {
  const result = calculateSnapBenefit({ ...base, earnedIncome: 2000, dependentCare: 200, shelterCosts: 1200, initialMonth: true }, fy2027);
  assert.equal(result.benefit, 635);
});

test('MCP snap_benefit: Maryland facts flow through, and other jurisdictions say they have no values', () => {
  const handler = createHandler({ clock: () => new Date(2026, 10, 9) });
  const call = (args) => handler.handleMessage({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'snap_benefit', arguments: args } }).result;
  const homeless = call({ jurisdiction: 'MD', householdSize: 1, date: '2026-11-09', unearnedIncome: 500, homeless: true });
  assert.equal(homeless.isError, false);
  assert.equal(homeless.structuredContent.benefit, 282);
  const prorated = call({ jurisdiction: 'MD', householdSize: 3, date: '2026-11-16', initialMonth: true, applicationDate: '2026-11-16' });
  assert.equal(prorated.structuredContent.benefit, 404);
  const pennsylvania = call({ jurisdiction: 'PA', householdSize: 3, date: '2026-11-09', utilityAllowance: 'heating_and_cooling' });
  assert.equal(pennsylvania.isError, true);
  assert.match(pennsylvania.content[0].text, /I cannot confirm that: no utility allowance values are recorded for PA/);
});

test('the Z3 re-check fails closed on facts it does not model, so it can never agree by omission', async () => {
  const { runZ3 } = await import('../src/rules/z3Engine.js');
  const proof = await runZ3({ kind: 'snap', facts: { ...base, childSupportPaid: 300 }, rules: fy2027 });
  assert.equal(proof.status, 'failed');
  const plain = await runZ3({ kind: 'snap', facts: { ...base, earnedIncome: 2000 }, rules: fy2027 });
  assert.equal(plain.status, 'sat');
});

test('review fixes: proration uses the application month, homeless excludes a utility allowance, large pay is evaluated', () => {
  const handler = createHandler({ clock: () => new Date(2026, 10, 27) });
  const call = (args) => handler.handleMessage({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'snap_benefit', arguments: { jurisdiction: 'MD', ...args } } }).result;
  const september = call({ householdSize: 1, initialMonth: true, applicationDate: '2026-09-01' });
  assert.equal(september.structuredContent.ruleSetId, 'snap-fy2026-48-states-dc', 'a September 2026 first month uses FY2026');
  assert.equal(september.structuredContent.benefit, 298);
  const mismatch = call({ householdSize: 1, initialMonth: true, applicationDate: '2026-09-01', date: '2026-11-27' });
  assert.equal(mismatch.isError, true);
  assert.match(mismatch.content[0].text, /same month/);
  assert.throws(() => calculateSnapBenefit({ ...base, householdSize: 1, homeless: true, utilityAllowance: 'heating_and_cooling' }, fy2027, maryland2027), /not both/);
  const huge = call({ householdSize: 1, earnedIncomePay: { amountCents: 100000000, payFrequency: 'weekly' } });
  assert.equal(huge.isError, false);
  assert.equal(huge.structuredContent.facts.earnedIncome, 4300000);
  assert.equal(huge.structuredContent.outcome, 'not_eligible_gross');
  const weekly = call({ householdSize: 1, earnedIncomePay: { amountCents: 30000, payFrequency: 'weekly' } });
  assert.equal(weekly.structuredContent.incomeConversion.agencyMethodRecorded, false);
  assert.match(weekly.content[0].text, /No conversion method is recorded for MD/);
});
