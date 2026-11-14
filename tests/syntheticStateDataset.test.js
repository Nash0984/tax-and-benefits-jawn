import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { buildDataset } from '../scripts/synthetic-dataset/build.mjs';
import { verifyDataset } from '../scripts/synthetic-dataset/verify.mjs';
import { openDatabase } from '../src/database/openDatabase.js';
import { seedSampleCases } from '../src/seed/seedSampleCases.js';
import { snapGoldenCases } from '../scripts/synthetic-dataset/snap-golden.mjs';
import { calculateSnapBenefit } from '../src/calculation/calculateSnapBenefit.js';
import { loadRuleSets, findRuleSet } from '../src/calculation/snapRules.js';
import { scenarios } from '../scripts/synthetic-dataset/scenarios.mjs';
import { createSyntheticSubmissionSimulator, SYNTHETIC_ROUTE_FIXTURE_ID } from '../src/programs/syntheticSubmissionSimulator.js';

test('synthetic platform dataset is scoped, internally checked and usable by current SNAP seeder', () => {
  mkdirSync('generated-artifacts', { recursive: true });
  const parent = mkdtempSync(resolve('generated-artifacts/dataset-test-'));
  const output = `${parent}-output`;
  try {
    const built = buildDataset({ output });
    const verified = verifyDataset(output);
    assert.equal(verified.status, 'passed');
    assert.equal(built.counts.records, scenarios.length * 10);
    assert.equal(built.counts.appSeedCases, 160);
    const manifest = JSON.parse(readFileSync(join(output, 'manifest.json')));
    const agencies = JSON.parse(readFileSync(join(output, 'agencies.json')));
    const directory = JSON.parse(readFileSync(join(output, 'platform/program-directory-snapshot.json')));
    const localCases = readFileSync(join(output, 'platform/local-program-cases.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
    assert.equal(localCases.length, directory.length * 3);
    const simulator = createSyntheticSubmissionSimulator();
    for (const program of directory) {
      const request = { programId: program.id, fixtureId: SYNTHETIC_ROUTE_FIXTURE_ID };
      if (program.workflowStatus === 'source-review') {
        assert.throws(() => simulator.run(request, directory), { code: 'program_source_unverified' });
      } else {
        const result = simulator.run(request, directory);
        assert.equal(result.applicationDataSent, false);
        assert.equal(result.fullApplicationComplete, false);
      }
    }
    assert.equal(built.counts.roleFixtures, 81);
    assert.equal(built.counts.operationalFixtures, 230);
    for (const agency of agencies) {
      const cases = JSON.parse(readFileSync(join(output, 'app-seed', `${agency.agencyId}.json`)));
      const db = openDatabase(':memory:');
      try {
        assert.equal(seedSampleCases(db, cases, { clock: () => new Date('2026-11-13T00:00:00Z') }), 16);
        assert.equal(db.prepare('SELECT COUNT(*) AS n FROM cases WHERE is_synthetic = 1').get().n, 16);
        assert(db.prepare("SELECT id FROM cases WHERE status = 'awaiting_applicant'").get());
        assert(db.prepare("SELECT id FROM cases WHERE status = 'needs_confirmation'").get());
        assert.equal(seedSampleCases(db, cases), 0, 'Must not append to a populated app database');
      } finally { db.close(); }
    }
    const checksPath = join(output, 'checks.jsonl');
    writeFileSync(checksPath, `${readFileSync(checksPath, 'utf8')}{}\n`);
    assert.throws(() => verifyDataset(output), /Checksum mismatch/);
    assert.equal(manifest.legalOracle, false);
    assert.throws(() => buildDataset({ output }), /EEXIST/);
  } finally {
    rmSync(parent, { recursive: true, force: true });
    rmSync(output, { recursive: true, force: true });
  }
});

test('historical SNAP golden dataset retains existing hand-worked calculation outcomes', () => {
  const rules = findRuleSet(loadRuleSets(resolve('rules')), 'SNAP', '2026-01-15');
  for (const row of snapGoldenCases) {
    const result = calculateSnapBenefit(row.facts, rules);
    assert.equal(result.benefit, row.expected.benefitDollars, row.id);
    assert.equal(result.outcome, row.expected.outcome, row.id);
  }
});

test('dataset generator rejects unsafe output destinations and invalid scaling', () => {
  assert.throws(() => buildDataset({ output: 'data/app.db' }), /direct child/);
  assert.throws(() => buildDataset({ output: 'generated-artifacts/no-create', copies: 0 }), /copies/);
  assert.throws(() => buildDataset({ output: 'generated-artifacts/no-create', copies: 101 }), /copies/);
  assert.throws(() => buildDataset({ output: 'generated-artifacts/no-create', copies: 1.5 }), /copies/);
});
