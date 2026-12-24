import test from 'node:test';
import assert from 'node:assert/strict';
import { openDatabase } from '../src/database/openDatabase.js';
import { PROGRAM_REFERENCES } from '../src/rules/programReferenceData.js';
import { createProgramCaseService } from '../src/programs/programCaseService.js';
import { loadPortfolioCatalog } from '../src/rules/portfolioCatalog.js';
import { createProgramReferenceStore } from '../src/rules/programReferenceStore.js';
import { startTestServer } from './helpers/startTestServer.js';
import { createAiProviderSettings } from '../src/ai/providerSettings.js';
import { createAiProviderRegistry } from '../src/ai/providerRegistry.js';
import { reviewedProgramReferences } from './helpers/reviewedProgramReferences.js';

const staff = { id: 1 };
const packageFor = (program, jurisdiction) => loadPortfolioCatalog().list().find((item) =>
  item.usesVerifiedReferences && item.programCode === program && item.jurisdictionCode === jurisdiction);
const energy = (jurisdiction, cents, size = 1) => ({
  [jurisdiction === 'md' ? 'grossMonthlyIncomeCents' : 'grossIncomeLast30DaysCents']: cents, programHouseholdSize: size,
});
function setup(t, { references, sourceReview = true } = {}) {
  const sourceRecords = references ?? PROGRAM_REFERENCES;
  const referenceStore = createProgramReferenceStore({
    references: sourceReview ? reviewedProgramReferences(sourceRecords) : sourceRecords,
  });
  function agency(state) {
    const db = openDatabase(':memory:');
    t.after(() => db.close());
    const agencyId = `test-${state}`;
    const providerRegistry = createAiProviderRegistry();
    const cases = createProgramCaseService({ db, agencyId, agencyStateCode: state, environment: 'synthetic',
      referenceStore, providerSettings: createAiProviderSettings({ db, agencyId, providerRegistry }), providerRegistry });
    return { db, cases };
  }
  return { referenceStore, agency };
}

test('baseline program references without recorded source review cannot drive a new case result', async (t) => {
  const { agency, referenceStore } = setup(t, { sourceReview: false });
  const { cases, db } = agency('MD');
  const draft = open(cases, 'LIHEAP', 'md', '2026-11-21', energy('md', 1));
  await assert.rejects(evaluate(cases, draft), { code: 'program_reference_unresolved' });
  const current = referenceStore.currentnessRecords({ asOf: '2026-11-21' })
    .find(({ reference }) => reference.id === 'liheap-md-fy27-v1');
  assert.equal(current.currentness.status, 'unresolved');
  assert.equal(current.currentness.sourceEvidenceStatus, 'incomplete');
  assert.equal(draft.decision, null);
  assert.equal(cases.read(draft.id, staff).history.length, 0);
  assert.equal(db.prepare('SELECT count(*) AS count FROM program_case_evaluations').get().count, 0);
});

test('a reference with an explicit review deadline stops being available on that date', () => {
  const md = PROGRAM_REFERENCES.find(({ id }) => id === 'liheap-md-fy27-v1');
  const references = reviewedProgramReferences([md], {
    verifiedAt: '2026-11-01',
    reviewDueOn: '2026-11-20',
  });
  const referenceStore = createProgramReferenceStore({
    references,
    candidates: [],
    clock: () => new Date('2026-11-21T12:00:00.000Z'),
  });
  const selector = { key: md.key, layer: md.layer, jurisdiction: md.jurisdiction, basis: md.basis };
  assert.equal(referenceStore.resolve(md.program, selector, '2026-11-21').status, 'review_due');
  assert.equal(referenceStore.currentnessRecords({ asOf: '2026-11-21' })[0].currentness.status, 'review_due');
});

test('an explicitly withdrawn reference cannot support new dates but remains available before withdrawal', () => {
  const md = PROGRAM_REFERENCES.find(({ id }) => id === 'liheap-md-fy27-v1');
  const [withdrawn] = reviewedProgramReferences([{
    ...md,
    status: 'withdrawn',
    withdrawnOn: '2026-11-15',
  }]);
  const referenceStore = createProgramReferenceStore({
    references: [withdrawn],
    candidates: [],
    clock: () => new Date('2026-11-21T12:00:00.000Z'),
  });
  const selector = { key: md.key, layer: md.layer, jurisdiction: md.jurisdiction, basis: md.basis };
  assert.equal(referenceStore.resolve(md.program, selector, '2026-11-21').status, 'withdrawn');
  assert.equal(referenceStore.resolve(md.program, selector, '2026-11-01').status, 'available');
  assert.equal(referenceStore.currentnessRecords({ asOf: '2026-11-21' })[0].currentness.status, 'withdrawn');
});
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
  const wage = { paTaxForgivenessApproved: true, philadelphiaWageTaxWithheldCents: 1, philadelphiaCityTaxFeeDebtStatus: 'satisfied' };
  const refund = proved(await evaluate(pa, open(pa, 'PHL_WAGE_TAX_REFUND', 'phl', '2025-01-01', wage)), [true, true, true]);
  assert.deepEqual(refund.basis.references.map(({ layer, jurisdiction }) => [layer, jurisdiction]), [['state', 'PA'], ['city', 'PHL']]);
  proved(await evaluate(pa, open(pa, 'PHL_WAGE_TAX_REFUND', 'phl', '2025-12-31', { ...wage, paTaxForgivenessApproved: false })), [false, true, true]);
  proved(await evaluate(pa, open(pa, 'PHL_WAGE_TAX_REFUND', 'phl', '2025-12-31', { ...wage, philadelphiaCityTaxFeeDebtStatus: 'unsatisfied' })), [true, true, false]);
  const unresolved = open(pa, 'PHL_WAGE_TAX_REFUND', 'phl', '2025-12-31', {
    ...wage, philadelphiaCityTaxFeeDebtStatus: 'unknown',
  });
  await assert.rejects(evaluate(pa, unresolved), { code: 'program_fact_unresolved' });
  assert.equal(unresolved.state, 'draft');
  await assert.rejects(evaluate(pa, open(pa, 'PHL_WAGE_TAX_REFUND', 'phl', '2026-01-01', wage)), { code: 'program_reference_outside_period' });
});

test('Medicaid expansion income checks bind the current local group and correct 2026 poverty guideline', async (t) => {
  const { agency } = setup(t);
  const cases = agency('AK').cases;
  const packageId = packageFor('MEDICAID', 'ak').id;
  const openMedicaid = (policyDate, facts) => {
    const created = cases.create({ packageId, policyDate }, staff);
    return cases.saveFacts(created.id, { version: created.version, facts }, staff);
  };
  const facts = {
    age: 40,
    isPregnant: false,
    medicareEnrolled: false,
    otherwiseMandatoryMedicaid: false,
    programHouseholdSize: 1,
    annualMagiIncomeCents: 2753100,
  };
  const atAlaskaLimit = proved(await evaluate(cases, openMedicaid('2026-12-16', facts)), [true]);
  assert.deepEqual(atAlaskaLimit.basis.references.map(({ jurisdiction, basis }) => [jurisdiction, basis]), [
    ['AK', 'expansion-adult-group-status'], ['AK', 'annual-household-cents'],
  ]);
  assert.equal(atAlaskaLimit.facts.referencePovertyLevelCents, 1995000);
  const overAlaskaLimit = openMedicaid('2026-12-16', { ...facts, annualMagiIncomeCents: facts.annualMagiIncomeCents + 1 });
  proved(await evaluate(cases, overAlaskaLimit), [false]);
  proved(await evaluate(cases, openMedicaid('2026-12-16', { ...facts, age: 65 })), [false]);
  proved(await evaluate(cases, openMedicaid('2026-12-16', { ...facts, isPregnant: true })), [false]);

  const catalog = loadPortfolioCatalog();
  const hawaii = catalog.list().find((item) => item.programCode === 'MEDICAID' && item.jurisdictionCode === 'hi');
  const conus = catalog.list().find((item) => item.programCode === 'MEDICAID' && item.jurisdictionCode === 'il');
  assert.ok(hawaii);
  assert.ok(conus);
  assert.deepEqual(catalog.get(hawaii.id).referenceWorkflow.sources.map(({ jurisdiction }) => jurisdiction), ['HI', 'HI']);
  assert.deepEqual(catalog.get(conus.id).referenceWorkflow.sources.map(({ jurisdiction }) => jurisdiction), ['IL', 'US-CONUS-DC']);
  const unsupportedTerritory = catalog.list().find((item) => item.programCode === 'MEDICAID' && item.jurisdictionCode === 'vi');
  assert.equal(unsupportedTerritory, undefined);
});

test('Arkansas TEA uses the 12-month limit from Act 266 of 2023 and the flat $513 income standard', async (t) => {
  const { agency } = setup(t);
  const ar = agency('AR').cases;
  const teaPackage = (title) => loadPortfolioCatalog().list().find((item) =>
    item.usesVerifiedReferences && item.title === title);
  const openTea = (title, date, facts) => {
    const created = ar.create({ packageId: teaPackage(title).id, policyDate: date }, staff);
    return ar.saveFacts(created.id, { version: created.version, facts }, staff);
  };
  const months = (tanfCountableMonths) => ({ tanfCountableMonths });
  const limit = 'Arkansas TEA 12-month time limit check';
  const basis = proved(await evaluate(ar, openTea(limit, '2024-04-01', months(12))), [true]);
  assert.equal(basis.facts.referenceMonthLimit, 12);
  assert.equal(basis.basis.references[0].id, 'tea-ar-time-limit-act266-v1');
  assert.match(basis.basis.references[0].authority.citation, /20-76-404\(a\)\(1\)/);
  proved(await evaluate(ar, openTea(limit, '2026-12-06', months(13))), [false]);
  await assert.rejects(evaluate(ar, openTea(limit, '2024-03-31', months(1))),
    { code: 'program_reference_outside_period' });

  const income = 'Arkansas TEA income check';
  const countable = (arTeaMonthlyCountableIncomeCents) => ({ arTeaMonthlyCountableIncomeCents });
  const incomeBasis = proved(await evaluate(ar, openTea(income, '2023-01-01', countable(51300))), [true]);
  assert.equal(incomeBasis.facts.referenceIncomeLimitCents, 51300);
  assert.equal(incomeBasis.basis.references[0].id, 'tea-ar-income-standard-v1');
  assert.match(incomeBasis.basis.references[0].authority.citation, /2351/);
  proved(await evaluate(ar, openTea(income, '2026-12-06', countable(51301))), [false]);
  await assert.rejects(evaluate(ar, openTea(income, '2022-12-31', countable(1))),
    { code: 'program_reference_outside_period' });
  assert.throws(() => openTea(income, '2026-12-06', countable(-1)), { code: 'invalid_program_facts' });

  const md = agency('MD').cases;
  for (const title of [limit, income]) {
    const created = md.create({ packageId: teaPackage(title).id, policyDate: '2026-12-06' }, staff);
    const field = teaPackage(title).requiredFacts[0].name;
    const view = md.saveFacts(created.id, { version: created.version, facts: { [field]: 1 } }, staff);
    await assert.rejects(evaluate(md, view), { code: 'program_reference_jurisdiction_not_supported' });
  }

  const catalog = loadPortfolioCatalog();
  for (const [id, sha256] of [
    ['portfolio-90e826cb7571fa74229a737f', 'b493f908adabc46086ea4c2dea0f3311a9cec77de86ab0a0b37f565fb19896ae'],
    ['portfolio-159d17c9f1ae2db99e23aeb2', 'b7daa6ce5f1b541314e244421dbce6e9d48234d54528568344be315384f0dcda'],
  ]) {
    const imported = catalog.get(id);
    assert.equal(imported.hash, sha256);
    assert.equal(imported.lifecycleStatus, 'replaced');
    assert.equal(imported.current, false);
    assert.match(imported.executionIssue, /reviewed dated workflow replaces/);
    assert.deepEqual(imported.rules.map((rule) => rule.id), ['fr_ar_tanf_state_time_limit', 'fr_ar_tanf_income_17fpl']);
  }
  // The corrected rules imported from jawnarch 0acce59 stay behind the reviewed workflows too.
  const reimported = catalog.list().filter((item) => !item.usesVerifiedReferences
    && item.programCode === 'ar_tanf' && catalog.manifest.currentPackageIds.includes(item.id));
  assert.deepEqual(reimported.flatMap((item) => item.rules.map((rule) => rule.id)).sort(),
    ['fr_ar_tanf_income_eligibility_standard', 'fr_ar_tanf_state_time_limit']);
  for (const item of reimported) {
    assert.equal(item.lifecycleStatus, 'replaced');
    assert.equal(item.current, false);
  }
});

test('overlaps and candidate rows never become a federal or cross-program fallback', async (t) => {
  const md = PROGRAM_REFERENCES.find(({ id }) => id === 'liheap-md-fy27-v1');
  const { agency, referenceStore } = setup(t, {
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

test('staff can compare a newly applicable release, bind it explicitly, and recheck without rewriting the old decision', async (t) => {
  const original = PROGRAM_REFERENCES.find(({ id }) => id === 'liheap-md-fy27-v1');
  const otherReferences = PROGRAM_REFERENCES.filter(({ id }) => id !== original.id);
  const replacement = { ...original, id: 'liheap-md-fy27-synthetic-correction', from: '2026-11-01',
    values: [260000, ...original.values.slice(1)], authority: {
      authority: 'Synthetic test authority', citation: 'Synthetic revised monthly table', url: 'https://example.invalid/revised-table',
    } };
  let release = createProgramReferenceStore({ candidates: [], references: reviewedProgramReferences(PROGRAM_REFERENCES) });
  const app = await startTestServer({ multiAgency: true,
    programReferenceStore: { resolve: (...args) => release.resolve(...args), staged: () => release.staged() } });
  t.after(() => app.close());
  const post = (path, body) => app.call(path, { method: 'POST', body });
  const created = await post('/api/program-cases', { packageId: packageFor('LIHEAP', 'md').id, policyDate: '2026-11-21' });
  assert.equal(created.status, 201, created.text);
  const path = `/api/program-cases/${created.json.id}`;
  const facts = energy('md', 263000);
  const saved = await app.call(`${path}/facts`, { method: 'PUT', body: { version: created.json.version, facts } });
  assert.equal(saved.status, 200, saved.text);
  const first = await post(`${path}/evaluate`, { version: saved.json.version });
  assert.equal(first.status, 200, first.text);
  const originalBasis = proved(first.json, [true]).basis;
  const decided = await post(`${path}/decision`, { version: first.json.version, decision: 'approve',
    note: 'Synthetic decision using the original published income check.', manualRulesReviewed: true });
  assert.equal(decided.status, 200, decided.text);
  const { version, decisions, decision } = decided.json;

  release = createProgramReferenceStore({ candidates: [], references: reviewedProgramReferences(otherReferences) });
  const unsupported = await app.call(path);
  assert.equal(unsupported.status, 200, unsupported.text);
  assert.equal(unsupported.json.policyBinding.referenceStatus, 'outside_period');
  assert.equal(unsupported.json.policyBinding.available, null);
  assert.equal(unsupported.json.policyComparison.status, 'unavailable');
  assert.match(unsupported.json.policyComparison.message, /No verified reference covers the exact/);
  assert.deepEqual(unsupported.json.policyComparison.referenceCoverage.issues, [
    { status: 'outside_period', program: 'LIHEAP', key: 'household-limits', layer: 'state', jurisdiction: 'MD',
      basis: 'monthly-gross-cents', policyDate: '2026-11-21' },
  ]);
  assert.equal(unsupported.json.policyComparison.values, undefined);
  assert.equal((await post(`${path}/policy`, { version, policyId: originalBasis.id })).status, 409);
  assert.deepEqual(unsupported.json.decision, decision);

  release = createProgramReferenceStore({
    candidates: [], references: reviewedProgramReferences([...otherReferences, replacement]),
  });
  const savedCaseRecords = () => [
    app.db.prepare('SELECT * FROM program_cases WHERE id=?').get(created.json.id),
    app.db.prepare('SELECT * FROM program_case_policy_bindings WHERE case_id=?').get(created.json.id),
    app.db.prepare('SELECT * FROM program_case_evaluations WHERE case_id=? ORDER BY rowid').all(created.json.id),
    app.db.prepare('SELECT * FROM program_case_decisions WHERE case_id=? ORDER BY rowid').all(created.json.id),
    app.db.prepare('SELECT count(*) AS count FROM audit_log').get().count,
  ];
  const beforeQueueRead = savedCaseRecords();
  const queue = await app.call('/api/program-cases?policyReview=needs_review');
  assert.equal(queue.status, 200, queue.text);
  assert.deepEqual(queue.json.cases.map(({ id, state, version, policyReview }) => ({ id, state, version, policyReview })), [
    { id: created.json.id, state: 'decided', version, policyReview: { status: 'replacement_available', policyDate: '2026-11-21' } },
  ]);
  assert.deepEqual(savedCaseRecords(), beforeQueueRead,
    'reading the queue does not update the binding, facts, case, proofs, decisions, or audit history');
  const preview = await app.call(path);
  assert.equal(preview.status, 200, preview.text);
  const { policyBinding, policyComparison } = preview.json;
  assert.equal(preview.json.version, version);
  assert.deepEqual(preview.json.decision, decision);
  assert.deepEqual(preview.json.decisions, decisions);
  assert.equal(policyBinding.current, false);
  assert.deepEqual(policyBinding.snapshot, originalBasis);
  assert.equal(policyBinding.snapshot.effectiveFrom, original.from);
  assert.equal(policyBinding.available.effectiveFrom, replacement.from);
  assert.equal(policyBinding.available.effectiveTo, replacement.through);
  assert.deepEqual(policyBinding.available.references[1].authority, replacement.authority);
  assert.equal(policyComparison.referenceCoverage, undefined);
  assert.deepEqual(policyComparison.values, [{ name: 'referenceIncomeLimitCents',
    before: 266000, after: 260000, status: 'changed' }]);
  assert.equal((await post(`${path}/evaluate`, { version })).status, 409);
  assert.equal((await post(`${path}/policy`, { version, policyId: originalBasis.id })).status, 409);

  const bound = await post(`${path}/policy`, { version, policyId: policyBinding.available.id });
  assert.equal(bound.status, 200, bound.text);
  assert.equal(bound.json.policyBinding.current, true);
  assert.equal(bound.json.policyComparison, undefined);
  assert.equal(bound.json.state, 'draft');
  assert.equal(bound.json.decision, null);
  assert.deepEqual(bound.json.decisions, decisions);
  assert.deepEqual(bound.json.facts, facts);
  assert.deepEqual((await app.call('/api/program-cases?policyReview=needs_review')).json.cases, []);
  const checked = await post(`${path}/evaluate`, { version: bound.json.version });
  assert.equal(checked.status, 200, checked.text);
  assert.equal(proved(checked.json, [false]).facts.referenceIncomeLimitCents, 260000);
  assert.deepEqual(checked.json.history[1], { ...first.json.history[0], current: false });
  assert.deepEqual(checked.json.decisions, decisions);
  assert.equal(checked.json.decision, null, 'a changed check is not a new human decision');
});

test('staff queue filters on the saved case date, before the display limit, without exposing flags to other agencies or applicants', async (t) => {
  const published = (references) => createProgramReferenceStore({
    candidates: [], references: reviewedProgramReferences(references),
  });
  let release = published(PROGRAM_REFERENCES);
  const app = await startTestServer({ multiAgency: true,
    programReferenceStore: { resolve: (...args) => release.resolve(...args) } });
  t.after(() => app.close());
  const packageId = packageFor('LIHEAP', 'md').id;
  const openOn = async (policyDate) => {
    const response = await app.call('/api/program-cases', { method: 'POST', body: { packageId, policyDate } });
    assert.equal(response.status, 201, response.text);
    return response.json;
  };
  const unaffected = await openOn('2026-06-30');
  const losesCoverage = await openOn('2026-10-31');
  const hasReplacement = await openOn('2026-11-01');
  const other = app.tenants.find(({ agencyId }) => agencyId !== 'synthetic-demo');
  const host = other.hostnames[0];
  const otherWorker = await app.signIn('worker', undefined, host);
  const worker = await app.signIn('worker');
  const issue = await app.call(`/api/program-cases/${losesCoverage.id}/access-code`, { method: 'POST' });
  assert.equal(issue.status, 201, issue.text);
  const applicant = await app.personSignIn(issue.json.personId, issue.json.code);
  assert.equal(applicant.status, 200, 'the applicant signed in via a one-time code');

  const original = PROGRAM_REFERENCES.find(({ id }) => id === 'liheap-md-fy27-v1');
  release = published([...PROGRAM_REFERENCES.filter(({ id }) => id !== original.id),
    { ...original, id: 'liheap-md-fy27-test-shorter-period', from: '2026-11-01' }]);
  const neverBound = await openOn('2026-10-31');
  assert.equal(neverBound.policyBinding.snapshot, null);
  assert.equal(unaffected.policyBinding.current, true);

  const queuePath = '/api/program-cases';
  const load = async (policyReview, options = { as: worker.cookie }) => {
    const response = await app.call(`${queuePath}?policyReview=${policyReview}`, options);
    assert.equal(response.status, 200, response.text);
    return response.json.cases;
  };
  const statuses = (items) => new Map(items.map(({ id, policyReview }) => [id, policyReview]));
  const replacementFlag = { status: 'replacement_available', policyDate: '2026-11-01' };
  const gapFlag = { status: 'coverage_lost', policyDate: '2026-10-31' };
  assert.deepEqual(statuses(await load('all')), new Map([
    [unaffected.id, undefined], [neverBound.id, undefined], [hasReplacement.id, replacementFlag], [losesCoverage.id, gapFlag],
  ]));

  // Fill the ordinary display limit with newer cases that do not need review.
  app.db.prepare(`WITH RECURSIVE fixtures(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM fixtures WHERE n<100)
    INSERT INTO program_cases
      (id,agency_id,reference,person_id,package_id,package_hash,program_code,jurisdiction_code,policy_date,created_at,updated_at)
    SELECT 'test-queue-'||n,agency_id,'Fixture '||n,'test-person-'||n,package_id,package_hash,program_code,jurisdiction_code,
      policy_date,created_at,'2026-11-07T15:00:00.000Z' FROM program_cases CROSS JOIN fixtures WHERE id=?`).run(unaffected.id);
  const all = await load('all');
  assert.equal(all.length, 100);
  assert.ok(all.every(({ id }) => id.startsWith('test-queue-')));
  assert.deepEqual(statuses(await load('needs_review')), new Map([[hasReplacement.id, replacementFlag], [losesCoverage.id, gapFlag]]));
  assert.deepEqual(statuses(await load('replacement_available')), new Map([[hasReplacement.id, replacementFlag]]));
  assert.deepEqual(statuses(await load('coverage_lost')), new Map([[losesCoverage.id, gapFlag]]));
  assert.deepEqual(await load('needs_review', { as: otherWorker.cookie, headers: { host } }), []);
  assert.equal((await app.call(`${queuePath}?policyReview=needs_review`, { as: applicant.cookie })).status, 401);
  assert.equal((await app.call(`${queuePath}?policyReview=needs_review`, { anonymous: true })).status, 401);
  const rejected = await app.call(`${queuePath}?policyReview=invalid`);
  assert.equal(rejected.status, 400);
  assert.equal(rejected.json.error, 'invalid_program_policy_review_filter');
  const residentQueue = await app.call('/api/person/program-cases?policyReview=needs_review', { as: applicant.cookie });
  assert.equal(residentQueue.status, 200, residentQueue.text);
  assert.deepEqual(statuses(residentQueue.json.cases), new Map([[losesCoverage.id, undefined]]));
  const residentCase = await app.call(`/api/person/program-cases/${losesCoverage.id}`, { as: applicant.cookie });
  assert.equal(residentCase.status, 200, residentCase.text);
  assert.equal(residentCase.json.policyComparison, undefined);
  const unbound = await app.call(`/api/program-cases/${neverBound.id}`);
  assert.equal(unbound.status, 200, unbound.text);
  assert.equal(unbound.json.policyComparison.referenceCoverage, undefined);
});

test('bound case detail diagnoses each missing or overlapping reference at the saved date without a fallback or a write', async (t) => {
  const published = (references) => createProgramReferenceStore({
    candidates: [], references: reviewedProgramReferences(references),
  });
  let release = published(PROGRAM_REFERENCES);
  const app = await startTestServer({ multiAgency: true, programReferenceStore: { resolve: (...args) => release.resolve(...args) } });
  t.after(() => app.close());
  const policyDate = '2026-11-21';
  const created = await app.call('/api/program-cases', { method: 'POST', body: {
    packageId: packageFor('LIFELINE', 'us').id, policyDate,
  } });
  assert.equal(created.status, 201, created.text);
  const { id, version, policyBinding: { snapshot } } = created.json;
  const [federal, area] = snapshot.references;
  assert.equal(area.jurisdiction, 'US-CONUS-DC');
  const records = () => [
    app.db.prepare('SELECT * FROM program_cases WHERE id=?').get(id),
    app.db.prepare('SELECT * FROM program_case_policy_bindings WHERE case_id=?').get(id),
    app.db.prepare('SELECT count(*) AS count FROM audit_log').get(),
  ];
  const before = records();
  release = published([...PROGRAM_REFERENCES.filter((row) => row.id !== federal.id),
    { ...PROGRAM_REFERENCES.find((row) => row.id === area.id), id: 'synthetic-overlapping-lifeline-area' }]);
  const detail = await app.call(`/api/program-cases/${id}`);
  assert.equal(detail.status, 200, detail.text);
  assert.deepEqual(detail.json.policyComparison.referenceCoverage.issues, [
    { status: 'missing_reference', program: 'LIFELINE', key: 'income-authority', layer: 'federal', jurisdiction: 'US',
      basis: 'federal-poverty-percent', policyDate },
    { status: 'ambiguous', program: 'LIFELINE', key: 'household-limits', layer: 'federal-area', jurisdiction: 'US-CONUS-DC',
      basis: 'annual-household-cents', policyDate },
  ]);
  assert.equal(detail.json.policyBinding.referenceStatus, 'missing_reference', 'evaluation keeps the original first blocking status');
  assert.equal(detail.json.policyBinding.available, null);
  assert.deepEqual(detail.json.policyBinding.snapshot, snapshot);
  assert.equal(detail.json.version, version);
  assert.deepEqual(records(), before);

  app.db.prepare("UPDATE program_cases SET policy_date='2026-02-30' WHERE id=?").run(id);
  const invalid = await app.call(`/api/program-cases/${id}`);
  assert.equal(invalid.status, 200, invalid.text);
  assert.equal(invalid.json.policyBinding.referenceStatus, 'invalid_date');
  assert.deepEqual(invalid.json.policyComparison.referenceCoverage.issues, [], 'an invalid date cannot verify a lost scope');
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
