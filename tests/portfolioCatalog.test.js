import assert from 'node:assert/strict';
import test from 'node:test';
import { loadPortfolioCatalog } from '../src/rules/portfolioCatalog.js';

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
    ['NM', '2020-02-01'],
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
