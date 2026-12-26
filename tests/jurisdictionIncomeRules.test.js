import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { openDatabase } from '../src/database/openDatabase.js';
import { createJurisdictionIncomeRules, validateJurisdictionIncomeSources } from '../src/rules/jurisdictionIncomeRules.js';
import { createSyntheticSnapAdapter } from '../src/eligibility/syntheticSnapAdapter.js';
import { startTestServer } from './helpers/startTestServer.js';

const pack = JSON.parse(readFileSync(new URL('../config/jurisdiction-snap-sources.json', import.meta.url)));
const profiles = JSON.parse(readFileSync(new URL('../config/iee-agency-profiles.json', import.meta.url))).profiles;
const fixtures = JSON.parse(readFileSync(new URL('./fixtures/sample-cases.json', import.meta.url)));
const clock = () => new Date('2026-11-13T12:00:00.000Z');
function service(t, stateCode = 'MD', sourcePack = pack) {
  const db = openDatabase(':memory:');
  t.after(() => db.close());
  return { db, rules: createJurisdictionIncomeRules({ db, agencyId: 'test-demo', stateCode, sourcePack, clock }) };
}
const scenario = { applicationDate: '2026-11-03', householdSize: 2, grossMonthlyIncome: 3608, serviceAuthorized: true, exceptionsCleared: true };

test('all ten jurisdiction snapshots cover the actual sample application dates without copying state rounding', (t) => {
  assert.equal(validateJurisdictionIncomeSources(pack), pack);
  assert.equal(profiles.length, 10);
  for (const profile of profiles) {
    const { rules, db } = service(t, profile.stateCode);
    for (const sample of fixtures) {
      assert.equal(rules.describe(sample.appliedOn).status, 'source_matched', `${profile.stateCode} ${sample.appliedOn}`);
    }
    assert.equal(db.prepare('SELECT count(*) AS n FROM jurisdiction_income_sources').get().n,
      pack.snapshots.filter(({ stateCode }) => stateCode === profile.stateCode).length);
  }
  const mdRules = service(t, 'MD').rules;
  const md = mdRules.screen(scenario);
  const pa = service(t, 'PA').rules.screen(scenario);
  assert.equal(md.incomeLimit, 3607);
  assert.equal(md.incomeWithinPublishedLimit, false);
  assert.equal(pa.incomeLimit, 3608);
  assert.equal(pa.incomeWithinPublishedLimit, true);
  assert.equal(md.categoricalEligibilityEstablished, false);
  assert.equal(pa.categoricalEligibilityEstablished, false);
  assert.equal(pa.completeEligibilityCoverage, false);
  assert.equal(mdRules.screen({ ...scenario, householdSize: 9 }).incomeLimit, 10234);
});

test('state source periods do not inherit federal fiscal dates or extrapolate missing history', (t) => {
  const md = service(t, 'MD').rules;
  assert.equal(md.forDate('2026-09-30'), null);
  assert.ok(md.forDate('2026-10-01'));
  assert.ok(md.forDate('2026-11-13'));
  const ca = service(t, 'CA').rules;
  assert.equal(ca.forDate('2027-10-01'), null);
  const wa = service(t, 'WA').rules;
  assert.ok(wa.forDate('2027-03-31'));
  assert.equal(wa.forDate('2027-04-01'), null);
  const or = service(t, 'OR').rules;
  assert.ok(or.forDate('2027-02-28'));
  assert.equal(or.forDate('2027-03-01'), null);
  assert.throws(() => md.forDate('2026-02-30'), /valid application date/);
  const noIncrementPack = structuredClone(pack);
  delete noIncrementPack.snapshots.find(({ stateCode }) => stateCode === 'MD').eachAdditionalMember;
  const noIncrementRules = service(t, 'MD', noIncrementPack).rules;
  assert.throws(() => noIncrementRules.screen({ ...scenario, householdSize: 9 }), /does not support an income amount/);
  assert.throws(() => md.screen({ ...scenario, stateCode: 'PA' }), /whole-dollar income/);
  assert.throws(() => md.screen({ ...scenario, grossMonthlyIncome: '3608' }), /whole-dollar income/);
});

test('the four rechecked tables carry on with the same amounts and stop on their own last day', (t) => {
  const lastDays = { MD: '2027-09-30', PA: '2027-09-30', CT: '2027-09-30', MA: '2027-01-31' };
  for (const [stateCode, lastDay] of Object.entries(lastDays)) {
    const { rules } = service(t, stateCode);
    const before = rules.forDate('2026-11-13');
    const after = rules.forDate('2026-11-14');
    assert.notEqual(after.id, before.id, 'a stored table is never rewritten');
    assert.equal(before.reviewedOn, '2026-11-13');
    assert.equal(after.reviewedOn, '2026-12-26');
    assert.deepEqual(after.grossMonthlyBySize, before.grossMonthlyBySize);
    assert.equal(after.eachAdditionalMember, before.eachAdditionalMember);
    assert.equal(after.tableEffectiveFrom, before.effectiveFrom);
    assert.equal(rules.forDate(lastDay).id, after.id);
    const [year, month, day] = lastDay.split('-').map(Number);
    const next = new Date(Date.UTC(year, month - 1, day + 1)).toISOString().slice(0, 10);
    assert.equal(rules.forDate(next), null, `${stateCode} has no table after ${lastDay}`);
  }
});

test('a table with no end day is supported only through the day it was last checked', (t) => {
  const openEnded = structuredClone(pack);
  openEnded.snapshots = openEnded.snapshots.filter(({ id }) => id === 'md-snap-categorical-2026-oct');
  const byPack = service(t, 'MD', openEnded).rules;
  assert.ok(byPack.forDate('2026-11-13'));
  assert.equal(byPack.forDate('2026-11-14'), null);
  openEnded.snapshots[0] = { ...openEnded.snapshots[0], reviewedOn: '2026-12-26' };
  const byTable = service(t, 'MD', openEnded).rules;
  assert.ok(byTable.forDate('2026-12-26'));
  assert.equal(byTable.forDate('2026-12-27'), null);
  for (const wrong of [{ reviewedOn: '2026-02-30' }, { tableEffectiveFrom: '2026-10-02' }]) {
    const changed = structuredClone(openEnded);
    Object.assign(changed.snapshots[0], wrong);
    assert.throws(() => validateJurisdictionIncomeSources(changed), /Invalid dated jurisdiction income source package/);
  }
});

test('an agency that already stored the November tables starts with the rechecked ones added', (t) => {
  const db = openDatabase(':memory:');
  t.after(() => db.close());
  const start = (sourcePack) => createJurisdictionIncomeRules({ db, agencyId: 'test-demo', stateCode: 'MA', sourcePack, clock });
  const november = structuredClone(pack);
  november.snapshots = november.snapshots.filter(({ reviewedOn }) => reviewedOn === undefined);
  assert.equal(start(november).forDate('2026-12-26'), null);
  assert.equal(start(pack).screen({ ...scenario, applicationDate: '2026-12-26' }).incomeLimit, 3607);
});

test('jurisdiction and program codes match regardless of casing', (t) => {
  const lowercasePack = {
    ...structuredClone(pack),
    program: 'snap',
    snapshots: pack.snapshots.map((snapshot) => ({ ...snapshot, stateCode: snapshot.stateCode.toLowerCase() })),
  };
  for (const [stateCode, sources] of [['MD', lowercasePack], ['md', pack], ['md', lowercasePack]]) {
    const { rules } = service(t, stateCode, sources);
    assert.equal(rules.describe('2026-11-03').status, 'source_matched');
  }
});

test('loaded state sources are immutable and malformed or overlapping sources fail explicitly', (t) => {
  const { db } = service(t);
  const changed = structuredClone(pack);
  changed.snapshots[0].grossMonthlyBySize[1] += 1;
  assert.throws(() => createJurisdictionIncomeRules({ db, agencyId: 'test-demo', stateCode: 'MD', sourcePack: changed, clock }), /cannot be silently replaced/);
  const overlap = structuredClone(pack);
  overlap.snapshots.push({ ...overlap.snapshots[0], id: 'md-conflicting-version' });
  assert.throws(() => validateJurisdictionIncomeSources(overlap), /Invalid dated/);
  const unsafe = structuredClone(pack);
  unsafe.snapshots[0].sources[0].url = 'javascript:alert(1)';
  assert.throws(() => validateJurisdictionIncomeSources(unsafe), /Invalid dated/);
  assert.throws(() => createJurisdictionIncomeRules({ db, agencyId: 'test-demo', stateCode: 'AK', sourcePack: pack, clock }), /No jurisdiction income sources/);
});

test('ten stored agency contexts are host-bound and potential BBCE cases cannot receive a federal-only denial', async (t) => {
  const app = await startTestServer({ multiAgency: true, jurisdictionIncomeSources: pack });
  t.after(() => app.close());
  assert.equal(app.agencyDbs.size, 10);
  for (const profile of profiles) {
    const host = profile.hostnames[0];
    const response = await app.call('/api/agency/jurisdiction-income-rules?date=2026-11-03', { headers: { host } });
    assert.equal(response.status, 200, response.text);
    assert.equal(response.json.stateCode, profile.stateCode);
    assert.equal(response.json.snapshot.stateCode, profile.stateCode);
    assert.equal(app.agencyDbs.get(profile.agencyId).prepare('SELECT DISTINCT agency_id FROM jurisdiction_income_sources').get().agency_id, profile.agencyId);
    assert.equal(app.agencyDbs.get(profile.agencyId).prepare('SELECT count(*) AS n FROM cases').get().n, fixtures.length);
  }
  const badQuery = await app.call('/api/agency/jurisdiction-income-rules?date=2026-11-03&stateCode=PA');
  assert.equal(badQuery.status, 400);
  const network = await app.call('/api/demo/network');
  assert.equal(network.json.agencies.length, 10);
  assert.ok(network.json.agencies.every((agency) => agency.jurisdictionIncomeRulesAvailable));
  assert.doesNotMatch(JSON.stringify(network.json), /householdName|username|email|phone/i);
  const md = await app.call('/api/agency/jurisdiction-income-screen', { method: 'POST', body: scenario });
  const pa = await app.call('/api/agency/jurisdiction-income-screen', { method: 'POST', body: scenario, headers: { host: 'pennsylvania-demo.localhost' } });
  assert.equal(md.json.incomeWithinPublishedLimit, false);
  assert.equal(pa.json.incomeWithinPublishedLimit, true);
  const caseId = app.caseIdFor('4825');
  const detail = await app.call(`/api/cases/${caseId}`);
  assert.equal(detail.json.calculation, null);
  assert.match(detail.json.calculationProblem, /Review categorical eligibility/);
  assert.equal((await app.call(`/api/cases/${caseId}/evaluate`, { method: 'POST', body: {} })).status, 409);
  app.db.prepare('UPDATE cases SET applied_on=? WHERE id=?').run('2025-11-03', caseId);
  const oldCase = await app.call(`/api/cases/${caseId}`);
  assert.equal(oldCase.json.calculation, null);
  assert.match(oldCase.json.calculationProblem, /No source-checked jurisdiction income table/);
});

test('the synthetic adapter accepts only explicitly configured extra demo agencies', async () => {
  const adapter = createSyntheticSnapAdapter({ agencyIds: profiles.map((profile) => profile.agencyId) });
  for (const profile of profiles) {
    assert.equal((await adapter.readCase({ agencyId: profile.agencyId, externalCaseId: 'synthetic-case-001' })).caseStatus, 'open');
  }
  await assert.rejects(adapter.readCase({ agencyId: 'unconfigured-demo', externalCaseId: 'synthetic-case-001' }), { code: 'synthetic_case_not_found' });
});
