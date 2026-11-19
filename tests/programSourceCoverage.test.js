import assert from 'node:assert/strict';
import { test } from 'node:test';
import { getProgramCatalog } from '../src/programs/programCatalog.js';
import { filterSourceCoverage, listSourceCoverage } from '../public/programs/sourceCoverage.js';

test('source coverage exposes mapped current package records across every state and DC', () => {
  const catalog = getProgramCatalog();
  const entries = listSourceCoverage(catalog.families);
  const packages = catalog.families.flatMap((family) => family.sourceWorkflows);
  const expectedJurisdictions = 'AL AK AZ AR CA CO CT DE FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY DC'
    .split(' ');

  assert.equal(entries.length, packages.length);
  assert.ok(entries.length > 0);
  assert.ok(expectedJurisdictions.every((code) => entries.some((entry) => entry.jurisdictionCode === code)),
    'mapped source coverage includes all 50 states and D.C.');
  assert.ok(entries.some((entry) => entry.jurisdictionCode === 'US'), 'federal source packages stay distinct');
  assert.ok(entries.every((entry) => entry.id && entry.familyName && entry.programCode && entry.jurisdictionCode));
  assert.ok(entries.every((entry) => !Object.hasOwn(entry, 'actionUrl') && !Object.hasOwn(entry, 'actionLabel')),
    'source-package records are not converted into resident application links');
});

test('source coverage filters honor program, category, jurisdiction, and search without dropping federal sources', () => {
  const catalog = getProgramCatalog();
  const entries = listSourceCoverage(catalog.families);
  const medicaidPennsylvania = filterSourceCoverage(entries, catalog.families, {
    familyId: 'MEDICAID',
    category: 'Health coverage',
    jurisdiction: 'PA',
  });

  assert.ok(medicaidPennsylvania.length > 0);
  assert.ok(medicaidPennsylvania.every((entry) => entry.familyId === 'MEDICAID'));
  assert.ok(medicaidPennsylvania.every((entry) => ['PA', 'US'].includes(entry.jurisdictionCode)));
  assert.ok(filterSourceCoverage(entries, catalog.families, { query: 'md_medassist' })
    .some((entry) => entry.programCode.toLowerCase() === 'md_medassist'));
  assert.ok(filterSourceCoverage(entries, catalog.families, { jurisdiction: 'IL' })
    .some((entry) => entry.jurisdictionCode === 'IL'));
});
