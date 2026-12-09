import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { openPlatformDatabase } from '../src/platform/platformOwner.js';
import { compareProgramReferenceCoverage as compare } from '../src/rules/programReferenceCoverage.js';
import { PROGRAM_REFERENCES } from '../src/rules/programReferenceData.js';
import { createProgramReferenceStore } from '../src/rules/programReferenceStore.js';

const md = PROGRAM_REFERENCES.find(({ id }) => id === 'liheap-md-fy26-v1');
const mdScope = { program: 'LIHEAP', key: 'household-limits', layer: 'state', jurisdiction: 'MD', basis: 'monthly-gross-cents' };
const row = (id, from, through, overrides) => ({ ...md, id, from, through, ...overrides });
const cutoff = (from, through, overrides) => ({
  id: 'test-cutoff', ...mdScope, from, through, reason: 'Synthetic review decision limits the supported dates.', ...overrides,
});
const summary = ({ kind, disposition, from, through }) => [kind, disposition, from, through];

test('unchanged reviewed windows and contiguous fiscal years produce no release findings', () => {
  const result = compare({ prior: PROGRAM_REFERENCES, proposed: [...PROGRAM_REFERENCES].reverse() });
  assert.equal(result.ok, true);
  assert.deepEqual(result.findings, []);
  assert.deepEqual(result.coverage.find(({ scope }) => scope.jurisdiction === 'MD'), {
    scope: mdScope,
    priorWindow: { from: '2025-07-01', through: '2027-06-30' },
    proposedWindow: { from: '2025-07-01', through: '2027-06-30' },
    workflowsUsingSelector: ['Maryland LIHEAP income check'],
  });
  const next = row('md-next', '2027-07-01', '2028-06-30');
  assert.equal(compare({ prior: PROGRAM_REFERENCES, proposed: [...PROGRAM_REFERENCES, next] }).ok, true);
});

test('the report agrees with runtime selection at a leap-day gap and inclusive overlap', (t) => {
  const prior = [row('old', '2028-02-01', '2028-03-10')];
  const proposed = [
    row('first', '2028-02-01', '2028-02-28'),
    row('second', '2028-03-01', '2028-03-05'),
    row('third', '2028-03-05', '2028-03-10'),
  ];
  const result = compare({ prior, proposed });
  assert.equal(result.ok, false);
  assert.deepEqual(result.findings.map(summary), [
    ['gap', 'needs_review', '2028-02-29', '2028-02-29'],
    ['overlap', 'needs_review', '2028-03-05', '2028-03-05'],
  ]);
  assert.deepEqual(result.findings[0].priorReferenceIds, ['old']);
  assert.deepEqual(result.findings[1].proposedReferenceIds, ['second', 'third']);
  const db = openPlatformDatabase(':memory:');
  t.after(() => db.close());
  const oldStore = createProgramReferenceStore(db, { candidates: [], references: prior });
  const newStore = createProgramReferenceStore(db, { candidates: [], references: proposed });
  const { program, ...selector } = mdScope;
  for (const [day, status] of [
    ['2028-02-28', 'available'], ['2028-02-29', 'outside_period'], ['2028-03-01', 'available'],
    ['2028-03-05', 'ambiguous'], ['2028-03-06', 'available'],
  ]) {
    assert.equal(oldStore.resolve(program, selector, day).status, 'available');
    assert.equal(newStore.resolve(program, selector, day).status, status);
  }
});

test('shortened outer dates or a fully withdrawn selector are losses, not ordinary review cutoffs', () => {
  const prior = [row('old', '2028-01-01', '2028-12-31')];
  const shortened = [row('new', '2028-02-01', '2028-11-30')];
  assert.deepEqual(compare({ prior, proposed: shortened }).findings.map(summary), [
    ['gap', 'needs_review', '2028-01-01', '2028-01-31'],
    ['gap', 'needs_review', '2028-12-01', '2028-12-31'],
  ]);
  const removed = compare({ prior, proposed: [] });
  assert.deepEqual(removed.findings.map(summary), [['gap', 'needs_review', '2028-01-01', '2028-12-31']]);
  assert.equal(removed.coverage[0].proposedWindow, null);
});

test('new holes between reviewed windows are flagged, while existing gaps and overlaps are not relabeled', () => {
  const first = row('first', '2027-01-01', '2027-01-31');
  const second = row('second', '2027-03-01', '2027-12-31');
  const overlap = row('overlap', '2027-01-15', '2027-01-31');
  assert.deepEqual(compare({ prior: [first], proposed: [first, second] }).findings.map(summary), [
    ['gap', 'needs_review', '2027-02-01', '2027-02-28'],
  ]);
  assert.equal(compare({ prior: [], proposed: [first, second] }).ok, false);
  const prior = [first, second, overlap];
  assert.deepEqual(compare({ prior, proposed: [...prior] }).findings, []);
  const third = row('third', '2027-01-20', '2027-01-20');
  assert.deepEqual(compare({ prior, proposed: [...prior, third] }).findings.map(summary), [
    ['overlap', 'needs_review', '2027-01-20', '2027-01-20'],
  ]);
});

test('a deliberate cutoff must match the full new gap exactly and cannot be reused in a later release', () => {
  const prior = [row('whole', '2027-01-01', '2027-12-31')];
  const proposed = [row('short', '2027-01-01', '2027-11-30')];
  const review = cutoff('2027-12-01', '2027-12-31');
  const report = compare({ prior, proposed, proposedExclusions: [review] });
  assert.equal(report.ok, true);
  assert.deepEqual(report.findings.map(summary), [['gap', 'deliberately_bounded', '2027-12-01', '2027-12-31']]);
  assert.deepEqual(report.findings[0].review, { id: review.id, reason: review.reason });
  for (const exclusion of [{ ...review, from: '2027-12-02' }, { ...review, jurisdiction: 'IL' }]) {
    const mismatch = compare({ prior, proposed, proposedExclusions: [exclusion] });
    assert.equal(mismatch.ok, false);
    assert.equal(mismatch.findings[0].disposition, 'needs_review');
    assert.deepEqual(mismatch.unmatchedExclusions, [exclusion]);
  }
  assert.equal(compare({ prior, proposed, priorExclusions: [review], proposedExclusions: [review] }).ok, false);
  assert.equal(compare({ prior: proposed, proposed, priorExclusions: [review], proposedExclusions: [review] }).ok, true);
  assert.throws(() => compare({ prior, proposed, priorExclusions: [review] }), /Keep prior coverage reviews/);
  assert.throws(() => compare({ prior, proposed, proposedExclusions: [{ ...review, reason: '' }] }), /Invalid.*exclusion/);
  const conflict = compare({ prior, proposed: [...prior, row('overlap', review.from, review.through)],
    proposedExclusions: [review] });
  assert.equal(conflict.ok, false);
  assert.equal(conflict.findings[0].kind, 'overlap');
  assert.equal(conflict.findings[0].disposition, 'needs_review');
  assert.deepEqual(conflict.unmatchedExclusions, [review]);
});

test('each selector dimension is isolated and workflow names follow the actual source selectors', () => {
  const otherScopes = [
    { program: 'LIFELINE' }, { key: 'other-limits' }, { layer: 'federal-area' },
    { jurisdiction: 'IL' }, { basis: 'annual-household-cents', values: [...md.values, 1] },
  ];
  const during = (id, overrides) => row(id, '2028-01-01', '2028-12-31', overrides);
  const prior = [during('md')];
  const unrelated = otherScopes.map((change, index) => during(`other-${index}`, change));
  assert.equal(compare({ prior, proposed: [...prior, ...unrelated] }).ok, true, 'different scopes never overlap');
  const removed = compare({ prior, proposed: unrelated });
  assert.equal(removed.findings.length, 1);
  assert.deepEqual(removed.findings[0].scope, mdScope);
  assert.deepEqual(removed.findings[0].proposedReferenceIds, []);
  const { coverage } = compare({ prior: PROGRAM_REFERENCES, proposed: PROGRAM_REFERENCES });
  for (const area of ['AK', 'HI', 'US-CONUS-DC']) {
    assert.deepEqual(coverage.find(({ scope }) => scope.jurisdiction === area).workflowsUsingSelector, ['Lifeline income check']);
  }
  for (const layer of ['state', 'city']) {
    assert.deepEqual(coverage.find(({ scope }) => scope.program === 'PHL_WAGE_TAX_REFUND' && scope.layer === layer)
      .workflowsUsingSelector, ['Philadelphia income-based Wage Tax refund checks']);
  }
});

test('malformed dates and duplicate reference IDs cannot produce a clean release report', () => {
  assert.throws(() => compare({ prior: [], proposed: [row('bad', '2027-02-29', '2027-12-31')] }), /Invalid.*bad/);
  assert.throws(() => compare({ prior: [], proposed: [md, md] }), /Duplicate.*ID/);
});

test('release command compares an independent baseline and exits nonzero for regressions or missing inputs', (t) => {
  const baseline = mkdtempSync(join(tmpdir(), 'program-reference-coverage-'));
  t.after(() => rmSync(baseline, { recursive: true, force: true }));
  mkdirSync(join(baseline, 'src/rules'), { recursive: true });
  writeFileSync(join(baseline, 'package.json'), '{"type":"module"}');
  const path = join(baseline, 'src/rules/programReferenceData.js');
  const writePrior = (rows) => writeFileSync(path, `export const PROGRAM_REFERENCES = ${JSON.stringify(rows)};`);
  const run = (...args) => spawnSync(process.execPath, ['scripts/check-program-reference-coverage.js', ...args], { encoding: 'utf8' });
  writePrior(PROGRAM_REFERENCES);
  const pass = run(baseline, '--json');
  assert.equal(pass.status, 0, pass.stderr);
  assert.equal(JSON.parse(pass.stdout).ok, true);
  writePrior([...PROGRAM_REFERENCES, row('prior-extra', '2027-07-01', '2027-07-05')]);
  const regression = run(baseline);
  assert.equal(regression.status, 1, regression.stderr);
  assert.match(regression.stdout, /new gap, LIHEAP \/ household-limits \/ state \/ MD \/ monthly-gross-cents, 2027-07-01 through 2027-07-05/);
  assert.equal(run().status, 2);
  assert.equal(run('.').status, 2);
  writeFileSync(path, 'export const WRONG_EXPORT = [];');
  assert.equal(run(baseline).status, 2);
});
