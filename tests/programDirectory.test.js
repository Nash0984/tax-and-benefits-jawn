import assert from 'node:assert/strict';
import { test } from 'node:test';
import { listProgramDirectory, PROGRAM_DIRECTORY_METADATA } from '../src/programs/programDirectory.js';
import { listProgramFamilies } from '../src/programs/programFamilies.js';
import { getResidentNextStep } from '../public/programs/jurisdiction.js';
import { createSyntheticSubmissionSimulator, SYNTHETIC_ROUTE_FIXTURE_ID } from '../src/programs/syntheticSubmissionSimulator.js';

test('program directory has unique records, safe links, and a reviewed source date', () => {
  const programs = listProgramDirectory();
  const ids = programs.map((program) => program.id);

  assert.ok(programs.length >= 25);
  assert.equal(new Set(ids).size, ids.length);
  assert.equal(PROGRAM_DIRECTORY_METADATA.reviewedOn, '2026-11-11');
  assert.equal(Object.hasOwn(PROGRAM_DIRECTORY_METADATA, 'demoOnly'), false);
  assert.match(PROGRAM_DIRECTORY_METADATA.disclaimer, /responsible authority controls eligibility decisions/i);
  assert.match(PROGRAM_DIRECTORY_METADATA.coverageNote, /selected programs documented/i);
  assert.ok(programs.some((program) => program.shortName === 'SNAP' && /income evidence review/.test(program.summary)));

  for (const program of programs) {
    assert.ok(program.name);
    assert.ok(program.authority);
    assert.ok(program.category);
    assert.equal(program.reviewedOn, PROGRAM_DIRECTORY_METADATA.reviewedOn);
    assert.ok(['federal-state', 'state', 'city', 'local-partner', 'source-review'].includes(program.level));
    assert.ok(['synthetic-review', 'official-handoff', 'cycle-information', 'partner-handoff', 'source-review'].includes(program.workflowStatus));
    assert.match(program.sourceUrl, /^https:\/\/(www\.)?(pa\.gov|phila\.gov|uesfacts\.org)\//);
    if (program.actionUrl) assert.match(program.actionUrl, /^https:\/\/(www\.)?(pa\.gov|phila\.gov|uesfacts\.org)\//);
    if (program.workflowStatus === 'source-review') {
      assert.equal(program.actionUrl, null);
      assert.equal(program.actionLabel, null);
    }
  }
});

test('resident next steps are scoped to a jurisdiction listing and unavailable routes stay unavailable', () => {
  const programs = listProgramDirectory();
  const available = programs.filter((program) => program.workflowStatus !== 'source-review');
  const unavailable = programs.filter((program) => program.workflowStatus === 'source-review');

  assert.ok(available.length > 0);
  for (const program of available) {
    const nextStep = getResidentNextStep(program);
    assert.ok(nextStep, `${program.id} should have a verified next step`);
    assert.equal(nextStep.programId, program.id);
    assert.equal(nextStep.programName, program.name);
    assert.equal(nextStep.jurisdiction, program.jurisdiction);
    assert.equal(nextStep.authority, program.authority);
    assert.equal(nextStep.label, program.actionLabel);
    assert.equal(nextStep.url, program.actionUrl);
  }

  assert.ok(unavailable.length > 0);
  for (const program of unavailable) {
    assert.equal(program.actionUrl, null, `${program.id} must not advertise an unverified destination`);
    assert.equal(program.actionLabel, null, `${program.id} must not advertise an unverified action`);
    assert.equal(getResidentNextStep(program), null);
  }

  for (const family of listProgramFamilies()) {
    assert.equal(getResidentNextStep(family), null, `${family.id} is a catalog family, not a local pathway`);
  }
  assert.equal(getResidentNextStep({
    id: 'family-with-invented-fields',
    workflowStatus: 'official-handoff',
    actionLabel: 'Apply now',
    actionUrl: 'https://www.pa.gov/',
  }), null, 'an action without its actual jurisdiction and authority is not a resident pathway');
});

test('the 13 Philadelphia codes found in JAWN remain explicitly inventoried', () => {
  const codes = listProgramDirectory().flatMap((program) => program.sourceCodes).filter((code) => code.startsWith('PHL_'));
  assert.deepEqual([...codes].sort(), [
    'PHL_BIRT_EXEMPT',
    'PHL_BSRP',
    'PHL_CITY_ID',
    'PHL_HOMESTEAD',
    'PHL_LOOP',
    'PHL_SENIOR_FREEZE',
    'PHL_SPLASH',
    'PHL_TAP',
    'PHL_TAX_FREEZE',
    'PHL_TRIBAL_TANF',
    'PHL_UESF',
    'PHL_WAGE_TAX_REFUND',
    'PHL_WRAP',
  ]);
});

test('synthetic submission simulation is only a routing check and never claims a completed application', () => {
  const simulator = createSyntheticSubmissionSimulator({
    clock: () => new Date('2026-11-11T12:00:00.000Z'),
    createReceiptId: () => 'SIM-test-receipt',
  });
  const programs = listProgramDirectory();
  const result = simulator.run({ programId: 'phl-homestead', fixtureId: SYNTHETIC_ROUTE_FIXTURE_ID }, programs);

  assert.equal(result.simulation, true);
  assert.equal(result.receiptId, 'SIM-test-receipt');
  assert.equal(result.status, 'simulated_route_only');
  assert.equal(result.fullApplicationComplete, false);
  assert.equal(result.applicationDataSent, false);
  assert.equal(result.eligibilityDecision, 'not_evaluated');
  assert.equal(result.simulatedAt, '2026-11-11T12:00:00.000Z');
  assert.match(result.message, /authority receipt/i);
});

test('synthetic route simulation rejects arbitrary payloads and unverified source candidates', () => {
  const simulator = createSyntheticSubmissionSimulator();
  const programs = listProgramDirectory();
  assert.throws(
    () => simulator.run({ programId: 'phl-homestead', fixtureId: SYNTHETIC_ROUTE_FIXTURE_ID, householdIncome: 1000 }, programs),
    { code: 'invalid_simulation_request' },
  );
  assert.throws(
    () => simulator.run({ programId: 'phl-wrap-candidate', fixtureId: SYNTHETIC_ROUTE_FIXTURE_ID }, programs),
    { code: 'program_source_unverified' },
  );
});
