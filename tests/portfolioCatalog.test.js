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
