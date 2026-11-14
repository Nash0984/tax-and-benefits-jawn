import { test } from 'node:test';
import assert from 'node:assert/strict';
import { matchesProgramJurisdiction, matchesSourceJurisdiction } from '../public/programs/jurisdiction.js';
import { listProgramDirectory } from '../src/programs/programDirectory.js';

test('discovery keeps state and local listings in context while retaining applicable federal sources', () => {
  assert.equal(matchesProgramJurisdiction({ jurisdiction: 'Pennsylvania program' }, 'PA'), true);
  assert.equal(matchesProgramJurisdiction({ jurisdiction: 'Philadelphia City program' }, 'PA'), true);
  assert.equal(matchesProgramJurisdiction({ jurisdiction: 'Philadelphia City program' }, 'MD'), false);
  assert.equal(matchesProgramJurisdiction({ level: 'federal', jurisdiction: 'United States' }, 'MD'), true);
  assert.equal(matchesSourceJurisdiction({ jurisdictionCode: 'us' }, 'MD'), true);
  assert.equal(matchesSourceJurisdiction({ jurisdictionCode: 'pa' }, 'MD'), false);
  assert.equal(matchesSourceJurisdiction({ jurisdictionCode: 'md' }, 'MD'), true);
});
test('all-jurisdiction discovery preserves every existing listing without inventing unresolved applicability', () => {
  const listings = listProgramDirectory();
  assert.ok(listings.every((program) => matchesProgramJurisdiction(program, '')));
  assert.equal(matchesProgramJurisdiction({ jurisdiction: 'Referral source and responsible authority not verified' }, 'PA'), false);
});
