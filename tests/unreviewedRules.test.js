// Rules and reference tables with no recorded review still answer, and every answer says so.
// These run on the installed data. No review record is added by the tests.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PROGRAM_REFERENCES } from '../src/rules/programReferenceData.js';
import { createProgramReferenceStore } from '../src/rules/programReferenceStore.js';
import { createProgramReferenceReleaseJournal, withProgramReferenceReleases } from '../src/rules/programReferenceReleaseJournal.js';
import { installedSharedRules } from '../src/rules/shared/release.js';
import { evaluateSharedRules } from '../src/rules/shared/evaluator.js';
import { openDatabase } from '../src/database/openDatabase.js';

const MARK = 'not yet reviewed';
const SETTING = 'app setting, no law sets it';
const selectorOf = ({ key, layer, jurisdiction, basis }) => ({ key, layer, jurisdiction, basis });

test('every built-in program table answers on its own start date and is marked', () => {
  const store = createProgramReferenceStore();
  assert.equal(PROGRAM_REFERENCES.length, 50);
  for (const reference of PROGRAM_REFERENCES) {
    assert.equal(reference.reviewEvidence, undefined, 'the built-in tables carry no review record');
    const result = store.resolve(reference.program, selectorOf(reference), reference.from);
    assert.equal(result.status, 'available', reference.id);
    assert.equal(result.currentness.reviewStatus, 'not_reviewed', reference.id);
    assert.equal(result.currentness.reviewMark, MARK, reference.id);
    assert.equal(result.currentness.verifiedAt, null);
    assert.equal(result.currentness.verifiedBy, null);
  }
  const rows = store.currentnessRecords();
  assert.equal(rows.every(({ currentness }) => currentness.reviewMark === MARK), true);
});

test('a table is still refused outside its dates, past its review deadline, or without a source', () => {
  const [table] = PROGRAM_REFERENCES;
  const store = createProgramReferenceStore();
  assert.equal(store.resolve(table.program, selectorOf(table), '1999-01-01').status, 'outside_period');
  const due = createProgramReferenceStore({
    candidates: [], clock: () => new Date('2026-11-21T12:00:00Z'),
    references: [{ ...table, reviewEvidence: { verifiedAt: '2026-11-01', verifiedBy: 'fixture', reviewDueOn: '2026-11-20' } }],
  });
  assert.equal(due.resolve(table.program, selectorOf(table), table.from).status, 'review_due');
  assert.throws(() => createProgramReferenceStore({ references: [{ ...table, authority: undefined }], candidates: [] }),
    { name: 'TypeError' });
});

test('a locally published release keeps the same rule for tables it has not reviewed', (t) => {
  const db = openDatabase(':memory:');
  t.after(() => db.close());
  const [table] = PROGRAM_REFERENCES;
  const journal = createProgramReferenceReleaseJournal(db, 'agency-a');
  const store = withProgramReferenceReleases(createProgramReferenceStore(), journal);
  assert.equal(store.resolve(table.program, selectorOf(table), table.from).currentness.reviewMark, MARK);
});

test('every current shared rule that only lacks a review can be resolved, and is marked', () => {
  const release = installedSharedRules();
  const asOf = '2026-12-26';
  const { counts } = release.currentness({ asOf, limit: 1 });
  // The only other unresolved rows are 8 retired rules that record no end date, and 11 federal and Utah figures
  // whose 2027 version had not started on this date.
  assert.equal(counts.unresolved, 76);
  assert.equal(counts.not_reviewed, 12);
  const refused = new Map();
  let marked = 0;
  for (let offset = 0; offset < counts.not_reviewed; offset += 100) {
    for (const row of release.currentness({ asOf, status: 'not_reviewed', offset, limit: 100 }).records) {
      assert.equal(row.reviewMark, MARK);
      try {
        const result = release.resolve(row.id, { program: row.program, jurisdiction: row.jurisdiction, on: asOf }, asOf);
        assert.equal(result.reviewMark, MARK, row.id);
        marked++;
      } catch (error) {
        refused.set(error.code, (refused.get(error.code) ?? 0) + 1);
      }
    }
  }
  assert.deepEqual([...refused], []);
  assert.equal(marked, counts.not_reviewed);
});

test('a setting an app chose is shown as one no law sets, not as waiting for a review', async () => {
  const release = installedSharedRules();
  const asOf = '2026-12-26';
  const { counts } = release.currentness({ asOf, limit: 1 });
  assert.equal(counts.app_setting, 342);
  for (let offset = 0; offset < counts.app_setting; offset += 100) {
    for (const row of release.currentness({ asOf, status: 'app_setting', offset, limit: 100 }).records) {
      assert.equal(row.settingMark, SETTING, row.id);
      assert.equal(row.reviewMark, undefined, row.id);
      const result = release.resolve(row.id, { program: row.program, jurisdiction: row.jurisdiction, on: asOf }, asOf);
      assert.equal(result.settingMark, SETTING, row.id);
      assert.equal(result.reviewMark, undefined, row.id);
    }
  }
  const result = await evaluateSharedRules({ scope: { program: 'snap', jurisdiction: 'AZ', on: asOf },
    targets: ['workbook.jurisdiction-risk-profiles.latency-days-limit.az'], facts: {} });
  assert.equal(result.status, 'completed', result.message);
  assert.equal(result.settingMark, SETTING);
  assert.equal(result.reviewMark, undefined);
  assert.deepEqual(result.notYetReviewed, []);
});

test('a shared evaluation and the rule list both say which rules are not yet reviewed', async () => {
  const release = installedSharedRules();
  const id = 'vita.hardship-collection-alternatives-disclosure-required.us';
  const result = await evaluateSharedRules({
    scope: { program: 'volunteer-income-tax-assistance', jurisdiction: 'US', on: '2027-01-01' }, targets: [id], facts: {},
  });
  assert.equal(result.status, 'completed', result.message);
  assert.equal(result.reviewMark, MARK);
  assert.deepEqual(result.notYetReviewed, [id]);
  assert.equal(result.evidence.rules.every((rule) => rule.reviewMark === MARK), true);
  const listed = [];
  for (let offset = 0; !listed.length; offset += 100) {
    const { records } = release.list({ program: 'volunteer-income-tax-assistance', jurisdiction: 'US', offset, limit: 100 });
    assert.ok(records.length, 'the rule is in the list');
    listed.push(...records.filter((row) => row.id === id));
  }
  assert.equal(listed[0].reviewMark, MARK);
  assert.equal(listed[0].sourceStatus, 'valid');
});
