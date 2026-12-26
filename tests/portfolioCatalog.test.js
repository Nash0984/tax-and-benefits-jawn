import assert from 'node:assert/strict';
import test from 'node:test';
import { loadPortfolioCatalog } from '../src/rules/portfolioCatalog.js';
import { installedSharedRules } from '../src/rules/shared/release.js';

test('catalog preserves active and historical package status and exposes traceability gaps', () => {
  const catalog = loadPortfolioCatalog();
  const packages = catalog.list();
  const current = packages.find((item) => item.current && item.traceability.status === 'review_required');
  const historical = packages.find((item) => !item.current);

  assert.ok(current);
  assert.equal(current.lifecycleStatus, 'active');
  assert.ok(current.traceability.issues.length > 0);
  assert.ok(historical);
  assert.ok(['historical', 'replaced'].includes(historical.lifecycleStatus));
  assert.equal(catalog.get(current.id).programCode, current.programCode);
  assert.equal(catalog.get(current.id).jurisdictionCode, current.jurisdictionCode);
});

test('current Medicaid MAGI packages expose only dates backed by verified shared-rule evidence', () => {
  const expectedDates = new Map([
    ['DC', '2026-01-01'],
    ['IN', '2015-02-01'],
    ['MI', '2014-04-01'],
    ['NM', '2014-01-01'],
    ['UT', '2020-01-01'],
    ['VA', '2019-01-01'],
    ['US', '2014-01-01'],
  ]);
  const catalog = loadPortfolioCatalog();
  const packages = catalog.list().filter((item) =>
    item.current && /medicaid$/i.test(item.programCode));

  for (const [jurisdiction, effectiveDate] of expectedDates) {
    const listedPackage = packages.find((item) => item.jurisdictionCode.toUpperCase() === jurisdiction
      && catalog.get(item.id).rules.some((rule) =>
        rule.eligibilityDomain === 'income' && rule.ruleType === 'eligibility_test'));
    assert.ok(listedPackage, `Expected the current ${jurisdiction} Medicaid package`);
    const packageValue = catalog.get(listedPackage.id);
    const incomeRules = packageValue.rules.filter((rule) =>
      rule.eligibilityDomain === 'income' && rule.ruleType === 'eligibility_test');
    assert.ok(incomeRules.length > 0, `Expected a MAGI income rule for ${jurisdiction}`);
    assert.ok(incomeRules.every((rule) => rule.effectiveDate === effectiveDate
      && rule.effectiveDateEvidence?.sharedRuleId
      && rule.effectiveDateEvidence.verifiedAt
      && rule.effectiveDateEvidence.authoritySources.length > 0),
    `${jurisdiction} MAGI rules must expose their verified effective-date source`);
    if (jurisdiction === 'US') {
      assert.equal(packageValue.traceability.status, 'review_required');
      assert.ok(packageValue.traceability.issues.some((issue) => issue.includes('effective period is missing')),
        'The separate unresolved federal income-verification rule must retain staff review');
    } else {
      assert.equal(packageValue.traceability.status, 'traceable');
    }
    const listedRule = listedPackage.rules.find((rule) => rule.id === incomeRules[0].id);
    assert.equal(listedRule.effectiveDate, effectiveDate);
    assert.deepEqual(listedRule.effectiveDateEvidence, incomeRules[0].effectiveDateEvidence);
  }
});

test('Philadelphia refund package binds its debt status fact to the City rule', () => {
  const catalog = loadPortfolioCatalog();
  const listed = catalog.list().find((item) =>
    item.programCode === 'PHL_WAGE_TAX_REFUND' && item.jurisdictionCode === 'phl' && item.current);
  const packageValue = catalog.get(listed.id);
  const debtFact = packageValue.requiredFacts.find((fact) => fact.name === 'philadelphiaCityTaxFeeDebtStatus');
  const debtRule = packageValue.encodings.find((rule) => rule.id === 'phl-city-tax-fee-debt');

  assert.ok(listed);
  assert.equal(packageValue.lifecycleStatus, 'active');
  assert.equal(listed.traceability.status, 'traceable');
  assert.equal(debtFact.type, 'String');
  assert.equal(debtFact.role, 'staff_verified_input');
  assert.equal(debtFact.defaultValue, 'unknown');
  assert.deepEqual(debtFact.choices.map(({ value }) => value), ['unknown', 'satisfied', 'unsatisfied']);
  assert.match(debtRule.z3Logic, /philadelphiaCityTaxFeeDebtStatus/);
  assert.match(debtRule.description, /Staff must check City records/);
  assert.match(debtRule.description, /unresolved and is not a denial/);
});

test('a check the shared rules retired goes to staff with the reason, and the other checks still run', () => {
  const catalog = loadPortfolioCatalog();
  const release = installedSharedRules();
  const current = catalog.list().filter((item) => item.current && !item.usesVerifiedReferences).map(({ id }) => catalog.get(id));
  const isRetired = (rule) => release.retirementReason(rule.id) !== null;

  const cityKey = current.find((item) => item.rules.some(({ id }) => id === 'fr_chi_citykey_guardian_consent'));
  assert.deepEqual(cityKey.encodings.map(({ id }) => id), ['fr_chi_citykey_residency']);
  assert.deepEqual(cityKey.requiredFacts.map(({ name }) => name), ['isChicagoResident'], 'no one is asked for a consent form');
  assert.match(cityKey.manualRules[0].reason, /no notarized or written consent for a child under 14/);
  assert.equal(cityKey.executionIssue, null, 'people can still apply');

  const affected = current.filter((item) => item.rules.some(isRetired));
  assert.ok(affected.length > 1);
  for (const item of affected) {
    const retired = item.rules.filter(isRetired);
    const label = `${item.programCode}/${item.jurisdictionCode}`;
    for (const rule of retired) {
      const entry = item.manualRules.find(({ key }) => key === rule.key);
      assert.match(entry?.reason ?? '', /^The shared rules removed this check/, label);
    }
    // One check has to run before staff can decide, so a package with nothing else keeps its own and warns staff.
    if (retired.length < item.rules.length) assert.equal(item.encodings.some(isRetired), false, label);
    else assert.equal(item.manualRules.every(({ reason }) => /Do not use its result\./.test(reason)), true, label);
  }
  assert.equal(release.retirementReason('snap.gross-fail'), null, 'a rule in use is not retired');
  assert.equal(release.retirementReason('no-such-rule'), null);
});
