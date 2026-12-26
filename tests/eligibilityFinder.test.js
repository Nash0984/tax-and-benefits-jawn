import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { startTestServer } from './helpers/startTestServer.js';
import { screenEligibility } from '../src/programs/eligibilityFinder.js';

const jurisdictionIncomeSources = JSON.parse(
  readFileSync(new URL('../config/jurisdiction-snap-sources.json', import.meta.url), 'utf8'),
);

test('guided eligibility finder exposes data-driven state options and screens real published rules', async (t) => {
  const app = await startTestServer({ signedIn: false, neutralEntry: true, jurisdictionIncomeSources });
  t.after(() => app.close());

  const options = await app.call('/api/finder/options', { anonymous: true });
  assert.equal(options.status, 200);
  assert.equal(options.json.states.length, 51);
  const paOption = options.json.states.find((item) => item.code === 'PA');
  const mdOption = options.json.states.find((item) => item.code === 'MD');
  assert.equal(paOption.hasSnapIncomeTable, true);
  assert.equal(paOption.hasAdaptiveInterview, true);
  assert.equal(paOption.interviewRoute, '/interviews/pa');
  assert.equal(mdOption.hasSnapIncomeTable, true);
  assert.equal(mdOption.hasAdaptiveInterview, false);

  const paWithin = await app.call('/api/finder/screen', {
    method: 'POST',
    anonymous: true,
    body: {
      stateCode: 'PA',
      householdSize: 2,
      grossMonthlyIncome: 2800,
      hasChildUnderFive: true,
      hasOlderAdultOrDisability: true,
      employmentStatus: 'Not employed',
      housingType: 'Rent',
    },
  });
  assert.equal(paWithin.status, 200);
  assert.equal(paWithin.json.snapScreen.available, true);
  assert.equal(paWithin.json.snapScreen.incomeLimit, 3608);
  assert.equal(paWithin.json.snapScreen.withinLimit, true);
  assert.equal(paWithin.json.adaptiveInterview.available, true);
  assert.ok(paWithin.json.adaptiveInterview.recommendedPrograms.some((item) => item.programCode === 'wic'));
  assert.ok(paWithin.json.adaptiveInterview.recommendedPrograms.some((item) => item.programCode === 'pace'));
  assert.ok(paWithin.json.matchedListings.length > 0);

  const mdBoundary = await app.call('/api/finder/screen', {
    method: 'POST',
    anonymous: true,
    body: { stateCode: 'MD', householdSize: 2, grossMonthlyIncome: 3608 },
  });
  assert.equal(mdBoundary.status, 200);
  assert.equal(mdBoundary.json.snapScreen.available, true);
  assert.equal(mdBoundary.json.snapScreen.incomeLimit, 3607);
  assert.equal(mdBoundary.json.snapScreen.withinLimit, false);

  const noTableState = await app.call('/api/finder/screen', {
    method: 'POST',
    anonymous: true,
    body: { stateCode: 'TX', householdSize: 3, grossMonthlyIncome: 2500 },
  });
  assert.equal(noTableState.status, 200);
  assert.equal(noTableState.json.snapScreen.available, false);
  assert.ok(noTableState.json.coveredProgramFamilies.length > 0);

  const invalid = await app.call('/api/finder/screen', {
    method: 'POST',
    anonymous: true,
    body: { stateCode: 'ZZ', householdSize: 0, grossMonthlyIncome: -10 },
  });
  assert.equal(invalid.status, 400);
});

test('the public income check uses the table in force today, and gives no amount once it has ended', () => {
  const screen = (stateCode, day) => screenEligibility({ stateCode, householdSize: 2, grossMonthlyIncome: 3000 },
    { jurisdictionIncomeSources, clock: () => new Date(`${day}T15:00:00Z`) }).snapScreen;
  const today = screen('MA', '2026-12-26');
  assert.equal(today.incomeLimit, 3607);
  assert.equal(today.effectiveFrom, '2026-02-01');
  assert.equal(today.reviewedOn, '2026-12-26');
  assert.equal(screen('MA', '2027-01-31').available, true);
  const ended = screen('MA', '2027-02-01');
  assert.equal(ended.available, false);
  assert.equal(ended.incomeLimit, undefined);
  assert.match(ended.reason, /No dated Massachusetts SNAP gross-income table is loaded for today/);
});
