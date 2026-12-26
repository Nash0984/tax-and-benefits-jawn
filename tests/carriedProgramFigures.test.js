// Lifeline and adult Medicaid keep answering with the 2026 figures in 2027, say so, and stop using them as soon as newer
// figures are added.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createAiProviderRegistry } from '../src/ai/providerRegistry.js';
import { createAiProviderSettings } from '../src/ai/providerSettings.js';
import { openDatabase } from '../src/database/openDatabase.js';
import { setupPlatformDatabase } from '../src/database/postgresSetup.js';
import { createProgramCaseService } from '../src/programs/programCaseService.js';
import { loadPortfolioCatalog } from '../src/rules/portfolioCatalog.js';
import { createPostgresProgramReferenceStore, migratePostgresProgramReferenceData } from '../src/rules/postgresProgramReferenceStore.js';
import { compareProgramReferenceCoverage } from '../src/rules/programReferenceCoverage.js';
import { PROGRAM_REFERENCES } from '../src/rules/programReferenceData.js';
import { validateProgramReferences } from '../src/rules/programReferencePolicy.js';
import { createProgramReferenceReleaseJournal, scopeForReference, withProgramReferenceReleases } from '../src/rules/programReferenceReleaseJournal.js';
import { createProgramReferenceStore } from '../src/rules/programReferenceStore.js';
import { createPostgresPlatformFixture } from './helpers/postgresPlatformFixture.js';

const staff = { id: 1 };
const NOTE = 'This uses the 2026 figures, carried into 2027. '
  + 'Check whether the 2027 figures are out before relying on a result near the limit.';
const carried = PROGRAM_REFERENCES.filter(({ untilReplaced }) => untilReplaced);
const byId = (id) => PROGRAM_REFERENCES.find((row) => row.id === id);
const selectorOf = ({ key, layer, jurisdiction, basis }) => ({ key, layer, jurisdiction, basis });
// Stand-ins for figures that are not published yet. The start date is a test value.
const newer = (row, from = '2027-01-15') => {
  const { untilReplaced, figuresYear, ...rest } = row;
  return { ...rest, id: `${row.id}-test-newer`, from, values: row.values.map((value) => value + 100) };
};
const conus = byId('lifeline-us-conus-dc-2026-v1-until-replaced');

function agency(t, state, referenceStore) {
  const db = openDatabase(':memory:');
  t.after(() => db.close());
  const agencyId = `test-${state.toLowerCase()}`;
  const providerRegistry = createAiProviderRegistry();
  return createProgramCaseService({ db, agencyId, agencyStateCode: state, environment: 'synthetic', referenceStore,
    providerSettings: createAiProviderSettings({ db, agencyId, providerRegistry }), providerRegistry });
}
function open(cases, title, policyDate, facts) {
  const { id: packageId } = loadPortfolioCatalog().list().find((item) => item.current && item.title === title);
  const created = cases.create({ packageId, policyDate }, staff);
  return cases.saveFacts(created.id, { version: created.version, facts }, staff);
}
const evaluate = (cases, view) => cases.evaluate(view.id, { version: view.version }, staff);
const lifelineFacts = (grossAnnualHouseholdIncomeCents) => ({ programHouseholdSize: 1, grossAnnualHouseholdIncomeCents });
const medicaidFacts = (annualMagiIncomeCents) => ({ age: 40, isPregnant: false, medicareEnrolled: false,
  otherwiseMandatoryMedicaid: false, programHouseholdSize: 1, annualMagiIncomeCents });

test('every Lifeline and adult Medicaid table answers on both sides of January 1 with the same values, and stops after 2027', () => {
  const store = createProgramReferenceStore({ candidates: [] });
  const ending = PROGRAM_REFERENCES.filter(({ through }) => through === '2026-12-31');
  assert.equal(carried.length, 20);
  assert.deepEqual(new Set(carried.map(scopeForReference)),
    new Set(ending.filter(({ program }) => program !== 'TAX_CTC').map(scopeForReference)));
  for (const row of carried) {
    const on = (date) => store.resolve(row.program, selectorOf(row), date);
    const before = on('2026-12-31');
    const after = on('2027-01-01');
    assert.equal(before.reference.untilReplaced, undefined, row.id);
    assert.equal(after.reference.id, row.id);
    assert.deepEqual(after.reference.values, before.reference.values, row.id);
    assert.deepEqual(after.reference.authority, before.reference.authority, row.id);
    assert.equal(on('2027-12-31').status, 'available', row.id);
    assert.equal(on('2028-01-01').status, 'outside_period', row.id);
  }
  // A tax year does end on December 31, so its figure is not carried into the next one.
  const credit = byId('ctc-irs-2026-v1');
  assert.equal(store.resolve('TAX_CTC', selectorOf(credit), '2026-12-31').status, 'available');
  assert.equal(store.resolve('TAX_CTC', selectorOf(credit), '2027-01-01').status, 'outside_period');
});

test('a 2027 check answers with the 2026 figures and says so, and a 2026 check carries no such note', async (t) => {
  const store = createProgramReferenceStore({ candidates: [] });
  const lifeline = agency(t, 'IL', store);
  const medicaid = agency(t, 'AK', store);
  for (const [cases, title, facts, limit] of [
    [lifeline, 'Lifeline income check', lifelineFacts, 2154600],
    [medicaid, 'Alaska Medicaid adult expansion income check', medicaidFacts, 2753100],
  ]) {
    for (const [date, note] of [['2026-12-31', undefined], ['2027-01-01', NOTE]]) {
      for (const [cents, met] of [[limit, true], [limit + 1, false]]) {
        const view = await evaluate(cases, open(cases, title, date, facts(cents)));
        assert.equal(view.history[0].status, 'completed', `${title} ${date}`);
        assert.deepEqual(view.history[0].ruleChecks.map((rule) => rule.met), [met], `${title} ${date} ${cents}`);
        assert.equal(view.figuresNote, note);
        assert.equal(view.policyBinding.figuresNote, note);
        assert.equal(view.history[0].figuresNote, note);
      }
    }
  }
  const enrollment = { snapEnrolled: true, medicaidEnrolled: false, ssiEnrolled: false, fphaEnrolled: false, veteransPensionEnrolled: false };
  const route = await evaluate(lifeline, open(lifeline, 'Lifeline federal program-participation check', '2027-01-01', enrollment));
  assert.deepEqual(route.history[0].ruleChecks.map((rule) => rule.met), [true]);
  assert.equal(route.figuresNote, undefined, 'this route compares no yearly figure');
});

test('newer figures take over on their own start date, and an earlier 2027 case keeps its saved check', async (t) => {
  let store = createProgramReferenceStore({ candidates: [] });
  const cases = agency(t, 'IL', { resolve: (...args) => store.resolve(...args) });
  const early = await evaluate(cases, open(cases, 'Lifeline income check', '2027-01-14', lifelineFacts(2154600)));
  const later = await evaluate(cases, open(cases, 'Lifeline income check', '2027-01-15', lifelineFacts(2154650)));
  assert.equal(later.history[0].ruleChecks[0].met, false);

  store = createProgramReferenceStore({ candidates: [], references: [...PROGRAM_REFERENCES, newer(conus)] });
  assert.equal(cases.read(early.id, staff).policyBinding.current, true);
  const stale = cases.read(later.id, staff);
  assert.equal(stale.policyBinding.current, false, 'staff are told that a newer table applies');
  assert.equal(stale.policyComparison.status, 'available');
  assert.deepEqual(stale.history[0].inputSnapshot, later.history[0].inputSnapshot);
  assert.equal(stale.history[0].figuresNote, NOTE, 'the saved check still says which figures it used');
  const bound = cases.bindPolicy(later.id, { version: stale.version, policyId: stale.policyBinding.available.id }, staff);
  const rechecked = await evaluate(cases, bound);
  assert.equal(rechecked.history[0].ruleChecks[0].met, true);
  assert.equal(rechecked.figuresNote, undefined);
});

test('the memory, agency and PostgreSQL stores all prefer a newer table and list the older one as retired', async (t) => {
  const next = newer(conus);
  const memory = createProgramReferenceStore({ candidates: [], references: [...PROGRAM_REFERENCES, next] });
  const db = openDatabase(':memory:');
  t.after(() => db.close());
  const journal = createProgramReferenceReleaseJournal(db, 'agency-a');
  const scope = scopeForReference(conus);
  journal.record({ id: 'test-release', scope,
    records: [...PROGRAM_REFERENCES.filter((row) => scopeForReference(row) === scope), next] });
  const agencyStore = withProgramReferenceReleases(createProgramReferenceStore({ candidates: [] }), journal);
  const control = await createPostgresPlatformFixture();
  t.after(() => control.close());
  await migratePostgresProgramReferenceData(control.pool, { references: [next], candidates: [] });
  const postgres = createPostgresProgramReferenceStore(control.pool);
  for (const [name, store] of Object.entries({ memory, agencyStore, postgres })) {
    const on = async (date) => (await store.resolve('LIFELINE', selectorOf(conus), date)).reference?.id;
    assert.equal(await on('2027-01-14'), conus.id, name);
    assert.equal(await on('2027-01-15'), next.id, name);
    const listed = async (asOf) => new Map((await store.currentnessRecords({ asOf }))
      .map(({ reference, currentness }) => [reference.id, currentness.status]));
    assert.equal((await listed('2027-01-14')).get(conus.id), 'not_reviewed', name);
    assert.equal((await listed('2027-01-15')).get(conus.id), 'retired', name);
    assert.equal((await listed('2027-01-15')).get(next.id), 'not_reviewed', name);
  }
  const twice = createProgramReferenceStore({ candidates: [], references: [...PROGRAM_REFERENCES, next, { ...next, id: 'second-newer' }] });
  assert.equal(twice.resolve('LIFELINE', selectorOf(conus), '2027-01-15').status, 'ambiguous', 'two newer tables are still a conflict');
});

test('adding newer figures passes the release check, and a real overlap still fails it', () => {
  const next = newer(conus);
  assert.equal(compareProgramReferenceCoverage({ prior: PROGRAM_REFERENCES, proposed: [...PROGRAM_REFERENCES, next] }).ok, true);
  const clash = compareProgramReferenceCoverage({ prior: [...PROGRAM_REFERENCES, next],
    proposed: [...PROGRAM_REFERENCES, next, { ...next, id: 'second-newer' }] });
  assert.deepEqual(clash.findings.map(({ kind }) => kind), ['overlap']);
});

test('a database set up before this change starts again and keeps the rows it already had', async (t) => {
  const control = await createPostgresPlatformFixture();
  t.after(() => control.close());
  await control.pool.query("DELETE FROM verified_program_references WHERE id LIKE '%-until-replaced'");
  const rows = async () => (await control.pool.query('SELECT id, content_hash FROM verified_program_references ORDER BY id')).rows;
  const before = await rows();
  assert.equal(before.length, 30);
  await setupPlatformDatabase(control.pool);
  const after = await rows();
  assert.equal(after.length, 50);
  assert.deepEqual(after.filter(({ id }) => !id.endsWith('-until-replaced')), before);
});

test('a Medicaid case opened under the 2026 wording can still be read and checked', () => {
  const catalog = loadPortfolioCatalog();
  const alaska = catalog.list().filter(({ title }) => title === 'Alaska Medicaid adult expansion income check');
  assert.deepEqual(alaska.map(({ id, current }) => [id, current]).slice(1), [['portfolio-6ced145006840ac774d6f81b', false]]);
  assert.equal(alaska[0].current, true);
  assert.doesNotMatch(alaska[0].legalCoverage, /20\d\d/, 'the wording must not go stale when newer figures are added');
});

test('a table cannot claim an earlier year unless it is a carried one', () => {
  for (const change of [{ untilReplaced: false }, { untilReplaced: undefined }, { figuresYear: 2027 }]) {
    assert.throws(() => validateProgramReferences([{ ...conus, ...change }]), /Invalid verified program reference/);
  }
});
