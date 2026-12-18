import { test } from 'node:test';
import assert from 'node:assert/strict';
import { matchesProgramJurisdiction, matchesSourceJurisdiction } from '../public/programs/jurisdiction.js';
import { listProgramDirectory } from '../src/programs/programDirectory.js';

test('discovery keeps state and local listings in context while retaining applicable federal sources', () => {
  assert.equal(matchesProgramJurisdiction({ jurisdiction: 'Pennsylvania program', jurisdictionCode: 'PA', stateCode: 'PA' }, 'PA'), true);
  assert.equal(matchesProgramJurisdiction({ jurisdiction: 'Philadelphia City program', jurisdictionCode: 'PHL', stateCode: 'PA' }, 'PA'), true);
  assert.equal(matchesProgramJurisdiction({ jurisdiction: 'Philadelphia City program', jurisdictionCode: 'PHL', stateCode: 'PA' }, 'PHL'), true);
  assert.equal(matchesProgramJurisdiction({ jurisdiction: 'Philadelphia City program', jurisdictionCode: 'PHL', stateCode: 'PA' }, 'MD'), false);
  assert.equal(matchesProgramJurisdiction({ jurisdiction: 'Maryland program', jurisdictionCode: 'MD', stateCode: 'MD' }, 'MD'), true);
  assert.equal(matchesProgramJurisdiction({ level: 'federal', jurisdiction: 'United States' }, 'MD'), true);
  assert.equal(matchesSourceJurisdiction({ jurisdictionCode: 'us' }, 'MD'), true);
  assert.equal(matchesSourceJurisdiction({ jurisdictionCode: 'pa' }, 'MD'), false);
  assert.equal(matchesSourceJurisdiction({ jurisdictionCode: 'md' }, 'MD'), true);
});
test('all-jurisdiction discovery preserves every existing listing without inventing unresolved applicability', () => {
  const listings = listProgramDirectory();
  assert.ok(listings.every((program) => matchesProgramJurisdiction(program, '')));
  assert.ok(listings.some((program) => program.id === 'snap-pa' && matchesProgramJurisdiction(program, 'PA')));
  assert.ok(listings.some((program) => program.id === 'phl-homestead' && matchesProgramJurisdiction(program, 'PA')));
  assert.equal(listings.some((program) => program.id === 'tribal-tanf-referral' && matchesProgramJurisdiction(program, 'PA')), false);
  assert.equal(matchesProgramJurisdiction({ jurisdiction: 'Referral source and responsible authority not verified' }, 'PA'), false);
});
