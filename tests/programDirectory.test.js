import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { listApprovedSourceDomains, listProgramDirectory, PROGRAM_DIRECTORY_METADATA } from '../src/programs/programDirectory.js';
import { listProgramFamilies } from '../src/programs/programFamilies.js';
import { getResidentNextStep, matchesProgramJurisdiction } from '../public/programs/jurisdiction.js';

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

test('directory loads listings and approved source domains from any agency pack without code changes', () => {
  const tempPacks = mkdtempSync(join(tmpdir(), 'directory-packs-'));
  try {
    writeFileSync(join(tempPacks, 'md.json'), JSON.stringify({
      schemaVersion: 1,
      jurisdictionCode: 'MD',
      jurisdictionName: 'Maryland',
      programs: {},
      directory: {
        reviewedOn: '2026-12-18',
        allowedSourceDomains: ['maryland.gov'],
        listings: [{
          id: 'snap-md',
          familyId: 'SNAP',
          name: 'Supplemental Nutrition Assistance Program',
          shortName: 'SNAP',
          jurisdiction: 'Federal program, Maryland administered',
          jurisdictionCode: 'MD',
          stateCode: 'MD',
          level: 'federal-state',
          authority: 'Maryland Department of Human Services',
          category: 'Food',
          summary: 'Maryland SNAP program listing.',
          workflowStatus: 'official-handoff',
          statusLabel: 'Official state application',
          actionLabel: 'Open Maryland SNAP application',
          actionUrl: 'https://dhs.maryland.gov/supplemental-nutrition-assistance-program/',
          sourceLabel: 'Maryland DHS SNAP',
          sourceUrl: 'https://dhs.maryland.gov/supplemental-nutrition-assistance-program/',
          sourceCodes: ['MD_SNAP'],
        }],
      },
    }));
    const listings = listProgramDirectory(tempPacks);
    assert.equal(listings.length, 1);
    assert.equal(listings[0].familyName, 'Food assistance (SNAP)');
    assert.deepEqual(listApprovedSourceDomains(tempPacks), ['maryland.gov']);
    assert.equal(matchesProgramJurisdiction(listings[0], 'MD'), true);
    assert.equal(matchesProgramJurisdiction(listings[0], 'PA'), false);
  } finally {
    rmSync(tempPacks, { recursive: true, force: true });
  }
});
