import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { loadRuleSets } from '../src/calculation/snapRules.js';
import { canonicalJson } from '../src/partners/canonicalJson.js';
import { createFederalSnapScreeningReferenceStore } from '../src/rules/snapScreeningReferenceStore.js';
import { openDatabase } from '../src/database/openDatabase.js';

const rules = loadRuleSets(fileURLToPath(new URL('../rules/', import.meta.url)));
const fy2026 = rules.find(({ id }) => id === 'snap-fy2026-48-states-dc');
const date = fy2026.effective.from;
const state = fy2026.stateCodes.find((code) => code !== 'DC') ?? fy2026.stateCodes[0];
const digest = (value) => createHash('sha256').update(value).digest('hex');
const hashOf = (rule) => digest(canonicalJson({
  id: rule.id, effective: rule.effective, stateCodes: rule.stateCodes,
  grossMonthlyIncomeLimit: rule.grossMonthlyIncomeLimit, sources: rule.sources,
}));
const withoutLastSource = { ...fy2026, sources: fy2026.sources.slice(0, -1) };

test('a rule whose citations change is appended as a new version, and the old one stays readable', () => {
  const db = openDatabase(':memory:');
  createFederalSnapScreeningReferenceStore(db, [withoutLastSource]);
  const read = createFederalSnapScreeningReferenceStore(db, [fy2026]);
  assert.deepEqual(read(state, date).sources, fy2026.sources);
  const old = read.version(fy2026.id, hashOf(withoutLastSource));
  assert.deepEqual(old.sources, withoutLastSource.sources);
  assert.equal(db.prepare('SELECT count(*) AS n FROM federal_snap_screening_reference_versions WHERE id=?').get(fy2026.id).n, 2);
  createFederalSnapScreeningReferenceStore(db, [fy2026]);
  assert.equal(db.prepare('SELECT count(*) AS n FROM federal_snap_screening_reference_versions WHERE id=?').get(fy2026.id).n, 2);
});

test('tampered stored data is refused at load and at read', () => {
  const db = openDatabase(':memory:');
  const read = createFederalSnapScreeningReferenceStore(db, [fy2026]);
  db.prepare(`UPDATE federal_snap_screening_reference_versions
    SET reference_json = json_set(reference_json, '$.sources[0].title', 'altered')`).run();
  assert.throws(() => read(state, date), { code: 'snap_reference_unavailable' });
  assert.throws(() => read.version(fy2026.id, hashOf(fy2026)), { code: 'snap_reference_unavailable' });
  assert.throws(() => createFederalSnapScreeningReferenceStore(db, [fy2026]), /integrity check/);
});
