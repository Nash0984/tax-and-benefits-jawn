import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { openDatabase } from '../src/database/openDatabase.js';
import { createProgramReferenceStore } from '../src/rules/programReferenceStore.js';
import { PROGRAM_REFERENCES } from '../src/rules/programReferenceData.js';
import { createProgramCaseService } from '../src/programs/programCaseService.js';
import { loadPortfolioCatalog } from '../src/rules/portfolioCatalog.js';
import { startTestServer } from './helpers/startTestServer.js';
import { createAiProviderSettings } from '../src/ai/providerSettings.js';
import { createAiProviderRegistry } from '../src/ai/providerRegistry.js';

const staff = { id: 'reference-test-staff' };
const packageFor = (program, jurisdiction) => loadPortfolioCatalog().list().find((item) =>
  item.usesVerifiedReferences && item.programCode === program && item.jurisdictionCode === jurisdiction);
const energy = (jurisdiction, cents, size = 1) => ({
  [jurisdiction === 'md' ? 'grossMonthlyIncomeCents' : 'grossIncomeLast30DaysCents']: cents, programHouseholdSize: size,
});
function setup(t, { references } = {}) {
  const platformDb = new DatabaseSync(':memory:');
  const referenceStore = createProgramReferenceStore(platformDb, { references });
  t.after(() => platformDb.close());
  function agency(state) {
    const db = openDatabase(':memory:');
    t.after(() => db.close());
    const agencyId = `test-${state}`;
    const providerRegistry = createAiProviderRegistry();
    const cases = createProgramCaseService({ db, agencyId, agencyStateCode: state, environment: 'synthetic',
      referenceStore, providerSettings: createAiProviderSettings({ db, agencyId, providerRegistry }), providerRegistry });
    return { db, cases };
  }
  return { referenceStore, platformDb, agency };
}
function open(cases, program, jurisdiction, date, facts) {
  const packageId = packageFor(program, jurisdiction).id;
  const created = cases.create({ packageId, policyDate: date }, staff);
  return facts ? cases.saveFacts(created.id, { version: created.version, facts }, staff) : created;
}
const evaluate = (cases, view) => cases.evaluate(view.id, { version: view.version }, staff);
function proved(view, expected) {
  const [run] = view.history;
  assert.equal(run.status, 'completed');
  assert.deepEqual(run.ruleChecks.map((rule) => rule.met), expected);
  assert.equal(run.solver.uniqueness, 'unsat');
  assert.ok(run.solver.proof);
  assert.equal(run.completeEligibilityDetermination, false);
  return run.inputSnapshot.datedReferenceInput;
}

test('state LIHEAP schedules produce different results for the same one-person household income', async (t) => {
  const { agency } = setup(t);
  const md = agency('MD').cases;
  const il = agency('IL').cases;
  const date = '2026-10-01';
  const mdView = open(md, 'LIHEAP', 'md', date, energy('md', 300000));
  const ilView = open(il, 'LIHEAP', 'il', date, energy('il', 300000));
  const mdBasis = proved(await evaluate(md, mdView), [false]);
  const ilBasis = proved(await evaluate(il, ilView), [true]);
  assert.deepEqual(mdBasis.basis.references.map((record) => record.jurisdiction), ['US', 'MD']);
  assert.deepEqual(ilBasis.basis.references.map((record) => record.jurisdiction), ['US', 'IL']);
  assert.notEqual(mdBasis.basis.references[0].authority.url, mdBasis.basis.references[1].authority.url);
  assert.equal(mdBasis.facts.referenceIncomeLimitCents, 266000);
  assert.equal(ilBasis.facts.referenceIncomeLimitCents, 399000);
  const edge = (cents) => open(md, 'LIHEAP', 'md', date, energy('md', cents));
  proved(await evaluate(md, edge(266000)), [true]);
  proved(await evaluate(md, edge(266001)), [false]);
  const foreign = open(il, 'LIHEAP', 'md', date, energy('md', 1));
  await assert.rejects(evaluate(il, foreign), { code: 'program_reference_jurisdiction_not_supported' });
});

test('LIHEAP uses the version at the date boundary and does not guess expired or unsupported values', async (t) => {
  const { agency } = setup(t);
  const { cases, db } = agency('MD');
  const cost = energy('md', 263000);
  for (const [date, expected, version] of [['2026-06-30', false, 'liheap-md-fy26-v1'], ['2026-07-01', true, 'liheap-md-fy27-v1']]) {
    const view = await evaluate(cases, open(cases, 'LIHEAP', 'md', date, cost));
    assert.equal(proved(view, [expected]).basis.references[1].id, version);
    const retained = db.prepare('SELECT policy_id FROM program_case_policy_bindings WHERE case_id=?').get(view.id);
    assert.ok(db.prepare('SELECT reference_json FROM program_policy_versions WHERE id=?').get(retained.policy_id).reference_json);
  }
  const outside = open(cases, 'LIHEAP', 'md', '2027-07-01', cost);
  assert.equal(outside.policyBinding.referenceStatus, 'outside_period');
  await assert.rejects(evaluate(cases, outside), { code: 'program_reference_outside_period' });
  const tooLarge = open(cases, 'LIHEAP', 'md', '2026-11-21', energy('md', 1, 9));
  await assert.rejects(evaluate(cases, tooLarge), { code: 'program_reference_unsupported_household_size' });
  assert.throws(() => cases.saveFacts(tooLarge.id, { version: tooLarge.version, facts: {
    ...tooLarge.facts, referenceIncomeLimitCents: 99999999,
  } }, staff), { code: 'invalid_program_facts' });
  assert.throws(() => cases.policyStage({ packageId: tooLarge.package.id }, staff), { code: 'program_verified_reference_managed' });
});

test('federal tax and Lifeline references select independent tax-year and geographic values', async (t) => {
  const { agency } = setup(t);
  const md = agency('MD').cases;
  const ak = agency('AK').cases;
  const pa = agency('PA').cases;
  const tax = (taxFilingJointly, taxModifiedAgICents = 25000000) => ({
    taxFilingJointly, taxModifiedAgICents, numberOfQualifyingChildren: 1,
  });
  const first = proved(await evaluate(md, open(md, 'TAX_CTC', 'us', '2025-12-31', tax(false))), [false, true]);
  const second = proved(await evaluate(md, open(md, 'TAX_CTC', 'us', '2026-01-01', tax(true))), [true, true]);
  assert.deepEqual([first.facts.referenceIncomeLimitCents, second.facts.referenceIncomeLimitCents], [20000000, 40000000]);
  assert.deepEqual(second.basis.references.map(({ program, jurisdiction }) => [program, jurisdiction]), [['TAX_CTC', 'US']]);
  await assert.rejects(evaluate(md, open(md, 'TAX_CTC', 'us', '2024-12-31', tax(true))), { code: 'program_reference_outside_period' });
  const household = { programHouseholdSize: 1, grossAnnualHouseholdIncomeCents: 2300000 };
  const mdLife = proved(await evaluate(md, open(md, 'LIFELINE', 'us', '2026-11-21', household)), [false]);
  const akLife = proved(await evaluate(ak, open(ak, 'LIFELINE', 'us', '2026-11-21', household)), [true]);
  assert.equal(mdLife.basis.references[1].jurisdiction, 'US-CONUS-DC');
  assert.equal(akLife.basis.references[1].jurisdiction, 'AK');
  const categorical = loadPortfolioCatalog().list().find((item) => item.title === 'Lifeline federal program-participation check');
  const newCase = md.create({ packageId: categorical.id, policyDate: '2026-11-21' }, staff);
  const enrollment = { snapEnrolled: false, medicaidEnrolled: true, ssiEnrolled: false, fphaEnrolled: false, veteransPensionEnrolled: false };
  const withEnrollment = md.saveFacts(newCase.id, { version: newCase.version, facts: enrollment }, staff);
  assert.equal(proved(await evaluate(md, withEnrollment), [true]).basis.references[0].basis, 'verified-program-participation');
  const wage = { paTaxForgivenessApproved: true, philadelphiaWageTaxWithheldCents: 1 };
  const refund = proved(await evaluate(pa, open(pa, 'PHL_WAGE_TAX_REFUND', 'phl', '2025-01-01', wage)), [true, true]);
  assert.deepEqual(refund.basis.references.map(({ layer, jurisdiction }) => [layer, jurisdiction]), [['state', 'PA'], ['city', 'PHL']]);
  proved(await evaluate(pa, open(pa, 'PHL_WAGE_TAX_REFUND', 'phl', '2025-12-31', { ...wage, paTaxForgivenessApproved: false })), [false, true]);
  await assert.rejects(evaluate(pa, open(pa, 'PHL_WAGE_TAX_REFUND', 'phl', '2026-01-01', wage)), { code: 'program_reference_outside_period' });
});

test('overlaps, tampering, and candidate rows never become a federal or cross-program fallback', async (t) => {
  const md = PROGRAM_REFERENCES.find(({ id }) => id === 'liheap-md-fy27-v1');
  const { agency, referenceStore, platformDb } = setup(t, {
    references: [...PROGRAM_REFERENCES, { ...md, id: 'liheap-md-overlap-test', values: md.values.map((cents) => cents + 1) }],
  });
  assert.equal(referenceStore.staged().batches.reduce((count, source) => count + source.records.length, 0), 103);
  const selector = { key: md.key, layer: md.layer, jurisdiction: md.jurisdiction, basis: md.basis };
  assert.equal(referenceStore.resolve('TAX_CTC', selector, '2026-11-21').status, 'missing_reference');
  assert.equal(referenceStore.resolve('LIHEAP', selector, '2026-02-30').status, 'invalid_date');
  assert.equal(referenceStore.resolve('LIHEAP', selector, '2026-11-21').status, 'ambiguous');
  const { cases } = agency('MD');
  const view = open(cases, 'LIHEAP', 'md', '2026-11-21', energy('md', 1));
  assert.equal(view.policyBinding.snapshot, null);
  assert.equal(view.policyBinding.referenceStatus, 'ambiguous');
  await assert.rejects(evaluate(cases, view), { code: 'program_reference_ambiguous' });
  platformDb.prepare('UPDATE verified_program_references SET payload=? WHERE id=?').run(JSON.stringify({ ...md, values: [1] }), md.id);
  await assert.rejects(evaluate(cases, view), { code: 'program_reference_invalid_reference' });
});

test('the staff API runs and exposes the pinned reference', async (t) => {
  const { referenceStore } = setup(t);
  const app = await startTestServer({ multiAgency: true, programReferenceStore: referenceStore });
  t.after(() => app.close());
  const pack = packageFor('LIHEAP', 'md');
  const created = await app.call('/api/program-cases', { method: 'POST',
    body: { packageId: pack.id, policyDate: '2026-11-21' } });
  assert.equal(created.status, 201, created.text);
  const path = `/api/program-cases/${created.json.id}`;
  const saved = await app.call(`${path}/facts`, { method: 'PUT', body: { version: created.json.version, facts: energy('md', 266000) } });
  assert.equal(saved.status, 200, saved.text);
  const run = await app.call(`${path}/evaluate`, { method: 'POST', body: { version: saved.json.version } });
  assert.equal(run.status, 200, run.text);
  assert.equal(proved(run.json, [true]).basis.references[1].id, 'liheap-md-fy27-v1');
});

test('a renewal uses its own effective date without changing the prior case proof', async (t) => {
  const { agency } = setup(t);
  const { cases, db } = agency('MD');
  const filed = await evaluate(cases, open(cases, 'LIHEAP', 'md', '2026-06-30', energy('md', 263000)));
  assert.equal(proved(filed, [false]).basis.references[1].id, 'liheap-md-fy26-v1');
  const person = { personId: filed.personId };
  let renewal = cases.createLifecycleEvent(filed.id, { eventType: 'renewal' }, person);
  assert.throws(() => cases.submitLifecycleEvent(filed.id, renewal.id, { version: renewal.version }, person),
    { code: 'invalid_program_lifecycle_event' });
  renewal = cases.saveLifecycleEvent(filed.id, renewal.id, {
    version: renewal.version, effectiveOn: '2026-07-01', summary: 'Confirm the current income.', facts: energy('md', 263000),
  }, person);
  renewal = cases.submitLifecycleEvent(filed.id, renewal.id, { version: renewal.version }, person);
  const reviewed = await cases.evaluateLifecycleEvent(filed.id, renewal.id, { version: renewal.version }, staff);
  assert.equal(reviewed.evaluation.current, true);
  const saved = db.prepare('SELECT input_json,result_json FROM program_case_lifecycle_evaluations WHERE event_id=?').get(renewal.id);
  assert.equal(JSON.parse(saved.input_json).datedReferenceInput.basis.references[1].id, 'liheap-md-fy27-v1');
  assert.equal(JSON.parse(saved.result_json).ruleChecks[0].met, true);
  assert.equal(proved(cases.read(filed.id, staff), [false]).basis.references[1].id, 'liheap-md-fy26-v1');
});
