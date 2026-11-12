import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildAuthorityPackagePlacement } from '../src/platform/authorityPackageMap.js';

test('federal and state-option rows become candidate packages without activating rules', () => {
  const federal = buildAuthorityPackagePlacement({
    program: 'SNAP',
    jurisdiction: 'Federal',
    baselineRelationship: 'federal_baseline',
  });
  assert.equal(federal.level, 'federal_baseline');
  assert.deepEqual(federal.programCodes, ['SNAP']);
  assert.deepEqual(federal.packages.map((item) => item.id), ['federal/snap']);
  assert.equal(federal.executable, false);
  assert.equal(federal.rulesActivated, false);

  const option = buildAuthorityPackagePlacement({
    program: 'SNAP',
    jurisdiction: 'Illinois',
    baselineRelationship: 'state_option_override (exercises federal-granted discretion to modify baseline)',
  });
  assert.equal(option.level, 'jurisdiction_overlay');
  assert.deepEqual(option.packages.map((item) => item.id), ['jurisdictions/illinois/snap']);
  assert.deepEqual(option.inheritsFrom, ['federal/snap']);
  assert.equal(option.executable, false);
});

test('multi-program authorities link to separate program packages', () => {
  const placement = buildAuthorityPackagePlacement({
    program: 'CHIP/Medicaid',
    jurisdiction: 'Federal',
    baselineRelationship: 'federal_baseline',
  });
  assert.deepEqual(placement.programCodes, ['MEDICAID', 'CHIP']);
  assert.deepEqual(placement.packages.map((item) => item.id), [
    'federal/medicaid',
    'federal/chip',
  ]);
  assert.match(placement.note, /separate program package/);
  assert.equal(placement.rulesActivated, false);
});

test('grouped jurisdiction labels are preserved rather than split', () => {
  const placement = buildAuthorityPackagePlacement({
    program: 'TANF/SNAP',
    jurisdiction: 'West Virginia/Kentucky/Missouri',
    baselineRelationship: 'state_option_override',
  });
  assert.equal(placement.mappingStatus, 'needs_jurisdiction_mapping');
  assert.equal(placement.sourceLabels.jurisdiction, 'West Virginia/Kentucky/Missouri');
  assert.deepEqual(placement.packages.map((item) => item.id), [
    'jurisdictions/west-virginia-kentucky-missouri/snap',
    'jurisdictions/west-virginia-kentucky-missouri/tanf',
  ]);
  assert.equal(placement.rulesActivated, false);
});

test('unknown program or relationship labels remain visible and unmapped', () => {
  const placement = buildAuthorityPackagePlacement({
    program: 'A newly named assistance program',
    jurisdiction: 'Federal',
    baselineRelationship: '',
  });
  assert.equal(placement.level, 'unmapped');
  assert.equal(placement.mappingStatus, 'needs_mapping');
  assert.deepEqual(placement.packages, []);
  assert.equal(placement.sourceLabels.program, 'A newly named assistance program');
});
