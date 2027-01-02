import { installedSharedRules } from '../rules/shared/release.js';
import { valueForSize } from './calculateSnapBenefit.js';

// Federal SNAP lets a categorically eligible household skip the net income test (7 CFR 273.2(j)(2)).
// A few jurisdictions still apply it from a household size the shared rules name, in
// snap.categorical-eligibility-limits.<jurisdiction> (net_income_test_applies and
// net_income_test_household_size_from). The calculation skips the test, so this check tells
// staff when such a household is over the net limit. It never denies a case by itself.
const dollars = (amount) => `$${amount.toLocaleString('en-US')}`;

/**
 * Returns null when the jurisdiction's rules leave the calculation as it is, or
 * { criterion, detail, ruleId } when staff must decide.
 */
export function categoricalNetIncomeReview({ jurisdictionCode, date, facts, calculation, rules,
  release = installedSharedRules() }) {
  if (!facts?.categoricallyEligible || !jurisdictionCode || !calculation || !rules) return null;
  const code = String(jurisdictionCode).toUpperCase();
  const ruleId = `snap.categorical-eligibility-limits.${code.toLowerCase()}`;
  let resolved;
  try {
    resolved = release.resolve(ruleId, { program: 'snap', jurisdiction: code, on: date });
  } catch (error) {
    // No record for this jurisdiction: the federal rule applies and the calculation stands.
    if (error?.code === 'rule_not_available') return null;
    return {
      ruleId,
      criterion: 'SNAP net income test for a categorically eligible household.',
      detail: `The ${code} rule on whether the net income test applies could not be read for ${date} (${error?.code ?? 'error'}). Check the state's current manual before deciding.`,
    };
  }
  const value = resolved.version?.value ?? {};
  if (value.net_income_test_applies !== true) return null;
  const from = Number.isSafeInteger(value.net_income_test_household_size_from) ? value.net_income_test_household_size_from : 1;
  const size = facts.householdSize;
  if (size < from) return null;
  const limit = valueForSize(rules.netMonthlyIncomeLimit, size);
  if (calculation.netIncome <= limit) return null;
  const source = resolved.version.legal_basis?.find((basis) => basis.role === 'sets') ?? resolved.version.legal_basis?.[0];
  return {
    ruleId,
    criterion: 'SNAP net income test for a categorically eligible household.',
    detail: `${code} applies the net income test to a categorically eligible household of ${from} or more. `
      + `Net income of ${dollars(calculation.netIncome)} is over the limit of ${dollars(limit)} for ${size} people, `
      + `so this household would get no benefit. Staff decide.${source?.citation ? ` Source: ${source.citation}.` : ''}`,
  };
}
