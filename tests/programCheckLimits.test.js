import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  canonical, compareCheck, packagePeriod, ruleKey, sharedLogic, sharedRecordsById,
} from '../scripts/portfolio/compareProgramChecks.js';
import { applicationProgramCatalog } from '../src/applications/applicationProgramCatalog.js';
import { staffReviewReasons } from '../src/programs/staffReviewReasons.js';
import { loadPortfolioCatalog } from '../src/rules/portfolioCatalog.js';
import { runZ3 } from '../src/rules/z3Engine.js';
import { packagePeriodLabel } from '../public/program-package-period.js';
import { startTestServer } from './helpers/startTestServer.js';

const readJson = (path) => JSON.parse(readFileSync(new URL(`../${path}`, import.meta.url), 'utf8'));
const settings = readJson('config/program-check-limits.json');
const shared = sharedRecordsById(readJson('rules/shared/manifest.json').records
  .map((entry) => ({ record: readJson(`rules/shared/${entry.path}`) })));
const catalog = loadPortfolioCatalog();
const current = catalog.list().filter((item) => item.current && !item.usesVerifiedReferences).map(({ id }) => catalog.get(id));
const packagesWith = (ruleId) => current.filter((pkg) => pkg.rules.some(({ id }) => id === ruleId));
const packageOn = (ruleId, date) => {
  const found = packagesWith(ruleId).filter((pkg) => {
    const { from, through } = packagePeriod(pkg.rules);
    return from <= date && date <= through;
  });
  assert.equal(found.length, 1, `${ruleId} on ${date}`);
  return found[0];
};
/** Whether one check is met, from the solver that decides cases. */
async function met(pkg, ruleId, values) {
  const encodings = pkg.encodings.filter(({ id }) => id === ruleId);
  const result = await runZ3({ kind: 'portfolio', facts: { values }, rules: { encodings } });
  return result.model.portfolio_check_0 === 1;
}

test('a program check that reads the same facts as its shared rule gives the same answer on every date', () => {
  const found = new Map(['same', 'different', 'different_facts'].map((status) => [status, new Set()]));
  for (const pkg of current) {
    for (const rule of pkg.rules) {
      const entry = shared.get(ruleKey(rule.id));
      if (rule.staffReviewReason || !entry) continue;
      found.get(compareCheck(rule, entry.record, packagePeriod(pkg.rules)).status)?.add(rule.id);
    }
  }
  assert.deepEqual([...found.get('different')].sort(), Object.keys(settings.knownDifferences).sort(),
    'A limit changed. Check its official source, then run: node scripts/portfolio/update-program-checks.js');
  for (const id of Object.keys(settings.checks)) assert.ok(found.get('same').has(id), id);
  // These cannot be compared by limit, because the shared rule asks for other facts. A new one needs a person to look.
  assert.deepEqual([...found.get('different_facts')].sort(), readJson('tests/fixtures/program-checks-with-other-facts.json'));
});

test('the comparison sees a different limit, a different edge and a different date, and ignores wording', () => {
  const income = (percent, op = 'le') => ({ op, args: [{ op: 'mul', args: [100, { fact: 'gross_monthly_income' }] },
    { op: 'mul', args: [percent, { fact: 'federal_poverty_level' }] }] });
  const record = (...versions) => ({ versions: versions.map(([from, to, expr]) => ({ status: 'active', effective: { from, ...(to ? { to } : {}) }, logic: { expr } })) });
  const rule = { z3Logic: '(assert (<= (* 100 monthlyGrossIncome) (* 200 federalPovertyLevel)))' };
  const period = { from: '2025-10-01', through: '9999-12-31' };
  const status = (value) => compareCheck(rule, value, period).status;
  assert.equal(status(record(['2020-01-01', null, income(200)])), 'same');
  assert.equal(status(record(['2020-01-01', null, income(165)])), 'different');
  assert.equal(status(record(['2020-01-01', null, income(200, 'lt')])), 'different');
  assert.equal(status(record(['2020-01-01', '2027-09-30', income(200)], ['2027-10-01', null, income(130)])), 'different', 'a later limit counts');
  assert.equal(status(record(['2020-01-01', '2025-09-30', income(130)], ['2025-10-01', null, income(200)])), 'same', 'an ended limit does not');
  assert.equal(status(record(['2020-01-01', null, { op: 'or', args: [{ fact: 'categorically_eligible' }, income(200)] }])), 'different_facts');
  assert.equal(canonical(['=>', 'a', 'b']), canonical(['or', 'b', ['not', 'a']]));
  assert.equal(canonical(['>=', '200', 'months']), canonical(sharedLogic({ op: 'le', args: [{ fact: 'months' }, 200] })));
});

test('every corrected check has its citation and period, and the check it replaced stays for past cases', () => {
  const ids = [...Object.keys(settings.checks), ...Object.keys(settings.staffOnly)];
  assert.ok(ids.length > 0);
  for (const id of ids) {
    const packages = packagesWith(id);
    assert.ok(packages.length, id);
    const periods = packages.map((pkg) => ({ key: `${pkg.programCode}/${pkg.jurisdictionCode}`, ...packagePeriod(pkg.rules) }))
      .sort((a, b) => (a.from < b.from ? -1 : 1));
    for (const [index, period] of periods.entries()) {
      const next = periods.slice(index + 1).find(({ key }) => key === period.key);
      if (next) assert.equal(Date.parse(next.from) - Date.parse(period.through), 86400000, `${id} has a gap or an overlap`);
    }
    const old = catalog.list().filter((item) => !item.current && item.rules.some((rule) => rule.id === id));
    assert.ok(old.some((item) => catalog.get(item.id).encodings.some((rule) => rule.id === id)), `${id}: the earlier check can still be read`);
  }
});

test('SNAP gross income limits match the USDA chart of November 2026', async () => {
  // Broad-Based Categorical Eligibility, https://www.fna.usda.gov/snap/broad-based-categorical-eligibility
  const chart = {
    fr_az_snap_gross_income_185fpl: 200, fr_az_snap_bbce_185fpl: 200, fr_ct_snap_bbce_gross_185fpl: 200, fr_fl_snap_gross_130fpl: 200,
    fr_la_snap_gross_income_130fpl: 200, fr_me_snap_bbce_185fpl: 200, fr_mn_snap_gross_income_165fpl: 200,
    fr_nc_snap_gross_income_130fpl: 200, fr_nc_snap_gross_130fpl: 200, fr_ne_snap_gross_income_130fpl: 165,
    fr_nh_snap_bbce_185fpl: 200, fr_nm_snap_gross_income_165fpl: 200, fr_or_snap_gross_income_185fpl: 200,
    fr_tx_snap_gross_130fpl: 165, fr_wv_snap_gross_income_130fpl: 200,
  };
  for (const [id, percent] of Object.entries(chart)) {
    const pkg = packageOn(id, '2026-12-26');
    const at = (income) => met(pkg, id, { monthlyGrossIncome: income, federalPovertyLevel: 2000 });
    assert.equal(await at(percent * 20), true, id);
    assert.equal(await at(percent * 20 + 1), false, id);
  }
  const pennsylvania = packagesWith('fr_pa_snap_gross_income_160fpl');
  assert.equal(pennsylvania.length, 2);
  for (const pkg of pennsylvania) assert.match(pkg.rules[0].ruleName, /200% of the federal poverty level/);
});

test('a case keeps the limit for its policy date, and a package cannot open a case outside its dates', async (t) => {
  const app = await startTestServer({ clock: () => new Date('2026-12-26T12:00:00Z') });
  t.after(() => app.close());
  const id = 'fr_az_snap_bbce_185fpl';
  const before = packageOn(id, '2026-02-28');
  const after = packageOn(id, '2026-03-01');
  assert.notEqual(before.id, after.id);
  const create = (pkg, policyDate) => app.call('/api/program-cases', { method: 'POST', body: { packageId: pkg.id, policyDate } });
  const tooLate = await create(before, '2026-03-01');
  assert.equal(tooLate.status, 409, tooLate.text);
  assert.equal(tooLate.json.error, 'program_policy_not_effective');
  assert.equal((await create(after, '2026-02-28')).status, 409);

  const evaluate = async (pkg, policyDate) => {
    const created = await create(pkg, policyDate);
    assert.equal(created.status, 201, created.text);
    const path = `/api/program-cases/${created.json.id}`;
    const saved = await app.call(`${path}/facts`, { method: 'PUT', body: { version: created.json.version,
      facts: { monthlyGrossIncome: 3800, monthlyNetIncome: 1000, federalPovertyLevel: 2000 } } });
    assert.equal(saved.status, 200, saved.text);
    const run = await app.call(`${path}/evaluate`, { method: 'POST', body: { version: saved.json.version } });
    assert.equal(run.status, 200, run.text);
    return run.json;
  };
  const income = (view) => view.history[0].ruleChecks.find(({ ruleId }) => ruleId === id).met;
  assert.equal(income(await evaluate(before, '2026-02-15')), false, '190% is over the February limit of 185%');
  const march = await evaluate(after, '2026-03-15');
  assert.equal(income(march), true, '190% is under the March limit of 200%');
  assert.match(march.staffReviewReasons[0].detail, /60 or older or has a disability can still qualify/);
  assert.deepEqual(march.history[0].staffReviewReasons, march.staffReviewReasons);
});

test('Kentucky SNAP income goes to staff with the reason, because the manual gives two limits', () => {
  const pkg = packageOn('fr_ky_snap_gross_income_130fpl', '2026-12-26');
  assert.equal(pkg.encodings.some(({ id }) => id === 'fr_ky_snap_gross_income_130fpl'), false);
  assert.equal(pkg.executionIssue, null);
  assert.match(pkg.manualRules.find(({ ruleName }) => ruleName === 'Kentucky SNAP gross income limit').reason, /MS 3160 says 130%.*MS 5200.*200%/);
  assert.equal(pkg.requiredFacts.some(({ name }) => name === 'monthlyGrossIncome'), false, 'no one is asked for a figure that no check reads');
});

test('a limit note shows on applications, renewals and reported changes, and lists name the period', () => {
  const texas = packageOn('fr_tx_snap_gross_130fpl', '2026-12-26');
  const detail = (kind) => staffReviewReasons(texas, 'tx', '2026-12-26', kind).staffReviewReasons[0].detail;
  for (const kind of ['application', 'renewal', 'change_report']) assert.match(detail(kind), /Assets must also be \$5,000 or less/);
  assert.deepEqual(staffReviewReasons({ rules: [{ id: 'x' }] }, 'tx', '2026-12-26', 'renewal'), {});

  const listed = catalog.list().filter((item) => item.current);
  const label = (date) => packagePeriodLabel(packageOn('fr_az_snap_bbce_185fpl', date), listed);
  assert.equal(label('2026-02-28'), ' · Oct 1, 2025 to Feb 28, 2026');
  assert.equal(label('2026-03-01'), ' · Mar 1, 2026 and later');
  assert.equal(packagePeriodLabel(texas, listed), '');
});

test('the application form offers the package in force on the filing date', () => {
  const rule = (percent, from, through) => ({ id: 'limit', effectiveDate: from, ...(through ? { effectiveThrough: through } : {}), percent });
  const source = (id, item) => ({ id, programCode: 'CCDF', jurisdictionCode: 'zz', current: true, rules: [item] });
  const dated = { list: () => [source('first', rule(150, '2024-03-31', '2026-04-04')), source('second', rule(135, '2026-04-05'))] };
  const offered = (policyDate) => applicationProgramCatalog({ stateCode: 'ZZ', catalog: dated, policyDate, bindings: [] });
  assert.equal(offered('2026-04-04').availablePrograms[0].packageId, 'first');
  assert.equal(offered('2026-04-05').availablePrograms[0].packageId, 'second');
  assert.match(offered('2024-01-01').unavailablePrograms[0].reason, /multiple source candidates/);
});
