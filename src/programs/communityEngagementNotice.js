// The Medicaid community engagement (work) requirement: when staff must be told that this app has not checked it.
// The app's Medicaid checks look at income only, so an adult can pass them without meeting the requirement.

export function isMedicaidProgramCode(programCode) {
  return typeof programCode === 'string' && /^([a-z0-9]+_)?medicaid$/i.test(programCode.trim());
}

// 42 CFR § 435.559(a): a condition of eligibility for coverage furnished from this date.
const FEDERAL_START = '2027-01-01';

// Jurisdictions that began earlier. Each date was read in the source its text names. Arkansas is not here: it began
// looking at this in July 2026 but applies no consequence before January 1, 2027.
const EARLIER_STARTS = {
  GA: { application: '2023-07-01', renewal: '2023-07-01',
    basis: 'Georgia Pathways has required 80 hours of qualifying activities a month since July 1, 2023, checked at application and at the annual renewal (CMS demonstration approval, September 23, 2025, STC 24 and 26).' },
  NE: { application: '2026-05-01', renewal: '2026-05-01',
    basis: 'Nebraska’s requirement began May 1, 2026, for applications and renewals (CMS approval of NE-26-0002).' },
  MT: { application: '2026-07-01', renewal: '2026-07-01',
    basis: 'Montana’s requirement began July 1, 2026, for applications and renewals (CMS approval of MT-26-0008). Montana does not deny or end coverage for it on applications submitted or renewals started before October 1, 2026.' },
  // Iowa says that renewals follow in February 2027. The federal rule already covers them from January 1.
  IA: { application: '2026-12-01',
    basis: 'Iowa’s requirement covers applications filed on or after December 1, 2026 (Iowa HHS, IHAWP community engagement FAQ).' },
};

// These income checks cover only children under 19 (§ 435.118) or parents and caretaker relatives (§ 435.110), who are
// not "applicable individuals" under § 435.551. Every other Medicaid income check is treated as covering adults, so a
// package added later goes to staff until someone shows that it does not.
const INCOME_CHECKS_WITHOUT_ADULT_COVERAGE = new Set([
  'fr_al_medicaid_children_146fpl', 'fr_sc_medicaid_children_208fpl', 'fr_tn_medicaid_children_250fpl',
  'fr_fl_medicaid_non_expansion_parents_26fpl', 'fr_ks_medicaid_non_expansion_parents_33fpl',
  'fr_ms_medicaid_non_expansion_parents_27fpl', 'fr_tx_medicaid_non_expansion_parents_15fpl',
]);

/**
 * What staff must check on an adult Medicaid application or renewal that this app does not.
 * Returns null when the requirement cannot apply. With no recorded date, it is treated as one that applies.
 * @param {'application' | 'renewal'} kind
 */
export function communityEngagementGap(pkg, jurisdiction, effectiveOn, kind) {
  if (!pkg || !isMedicaidProgramCode(pkg.programCode)) return null;
  const incomeRules = (pkg.rules ?? []).filter((rule) =>
    rule.eligibilityDomain === 'income' && rule.ruleType === 'eligibility_test');
  if (!incomeRules.length || incomeRules.every((rule) => INCOME_CHECKS_WITHOUT_ADULT_COVERAGE.has(rule.id))) return null;
  const code = jurisdiction.toUpperCase();
  const criterion = `The community engagement requirement has not been checked for this ${code} ${kind}.`;
  if (!effectiveOn || effectiveOn >= FEDERAL_START) {
    return { criterion,
      detail: `This package checks income only. For adult coverage from January 1, 2027, the agency must verify at ${kind} that an applicable individual “has demonstrated or is deemed to have demonstrated community engagement” (42 CFR § 435.557(c)). Staff must make that check. First see whether the person is a specified excluded individual (§ 435.554) and whether CMS has given the jurisdiction an exemption (§ 435.560).` };
  }
  const earlier = EARLIER_STARTS[code];
  if (!earlier?.[kind] || effectiveOn < earlier[kind]) return null;
  return { criterion, detail: `This package checks income only. ${earlier.basis} Staff must make that check, and first see whether the person is excluded from the requirement.` };
}
