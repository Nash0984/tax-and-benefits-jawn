import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  canonical, compareCheck, packagePeriod, ruleKey, sharedLogic, sharedRecordsById,
} from '../scripts/portfolio/compareProgramChecks.js';
import { applicationProgramCatalog } from '../src/applications/applicationProgramCatalog.js';
import { staffReviewReasons } from '../src/programs/staffReviewReasons.js';
import { loadPortfolioCatalog } from '../src/rules/portfolioCatalog.js';
import { inspectPortfolioExpression } from '../src/rules/portfolioExpressions.js';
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

/**
 * Checks each limit at its edge: met at the limit, not met one step over. One solver run takes up to 30 checks, so the
 * facts of each check get names of their own and share a run.
 */
async function assertLimits(limits) {
  for (let start = 0; start < limits.length; start += 15) {
    const batch = limits.slice(start, start + 15);
    const values = {};
    const encodings = batch.flatMap(({ id, date = '2026-12-26', fact, limit, others = {} }, index) => [limit, limit + 1].map((value, step) => {
      const rule = packageOn(id, date).encodings.find((item) => item.id === id);
      const own = (name) => `${name}_${index}_${step}`;
      for (const [name, amount] of Object.entries({ ...others, [fact]: value })) values[own(name)] = amount;
      return { z3Logic: inspectPortfolioExpression(rule.z3Logic).requiredFacts
        .reduce((logic, { name }) => logic.replaceAll(new RegExp(`\\b${name}\\b`, 'g'), own(name)), rule.z3Logic) };
    }));
    const { model } = await runZ3({ kind: 'portfolio', facts: { values }, rules: { encodings } });
    for (const [index, { id, date }] of batch.entries()) {
      assert.deepEqual([model[`portfolio_check_${index * 2}`], model[`portfolio_check_${index * 2 + 1}`]], [1, 0], `${id} on ${date}`);
    }
  }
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
  // New Mexico and Oregon say "less than", so a household at exactly the limit does not meet it.
  const under = new Set(['fr_nm_snap_gross_income_165fpl', 'fr_or_snap_gross_income_185fpl']);
  await assertLimits(Object.entries(chart).map(([id, percent]) => ({
    id, fact: 'monthlyGrossIncome', limit: percent * 20 - (under.has(id) ? 1 : 0), others: { federalPovertyLevel: 2000 } })));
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

test('cash assistance time limits match each jurisdiction’s law or plan', async () => {
  const months = {
    fr_co_tanf_lifetime_limit: 60, // 9 CCR 2503-6, 3.606.6
    fr_ct_tanf_state_21month_limit: 36, // Conn. Gen. Stat. 17b-112(a)
    fr_de_tanf_lifetime_limit: 36, // Delaware TANF State Plan, October 1, 2026
    fr_de_tanf_48_month_limit: 36,
    fr_ga_tanf_lifetime_limit: 48, // Ga. Comp. R. & Regs. 290-2-28-.11
    fr_mo_tanf_lifetime_limit: 45, // Mo. Rev. Stat. 208.040.5(5)
    fr_ri_tanf_48_month_limit: 60, // R.I. Gen. Laws 40-5.2-10(h)
    fr_wi_tanf_lifetime_limit: 48, // Wis. Stat. 49.145(2)(n)
  };
  await assertLimits(Object.entries(months).map(([id, limit]) => {
    const rule = packageOn(id, '2026-12-26').encodings.find((item) => item.id === id);
    return { id, fact: inspectPortfolioExpression(rule.z3Logic).requiredFacts[0].name, limit };
  }));
});

test('dollar limits change on the day the law changes them', async () => {
  const cases = [
    // Social Security Administration notices: 90 FR 49047 and 91 FR 67380. Income equal to the rate gets no payment
    // (20 CFR 416.1323), so the last amount that passes is one cent under it.
    ['fr_fed_ssi_individual_fbr_fy2025', '2026-12-31', { countableMonthlyIncomeCents: 99399 }],
    ['fr_fed_ssi_individual_fbr_fy2025', '2027-01-01', { countableMonthlyIncomeCents: 102899 }],
    ['fr_fed_ssi_couple_fbr_fy2025', '2026-12-31', { countableMonthlyIncomeCouple: 149099 }],
    ['fr_fed_ssi_couple_fbr_fy2025', '2027-01-01', { countableMonthlyIncomeCouple: 154399 }],
    // IRS Notices 2024-80, 2025-67 and 2026-66.
    ['fr_tax_savers_credit_agi_ceiling', '2025-12-31', { adjustedGrossIncome: 7900000 }],
    ['fr_tax_savers_credit_agi_ceiling', '2026-01-01', { adjustedGrossIncome: 8050000 }],
    ['fr_tax_savers_credit_agi_ceiling', '2027-01-01', { adjustedGrossIncome: 8300000 }],
    // 35 ILCS 200/15-172(a), as amended by P.A. 104-852.
    ['fr_cook_senior_freeze_income_cap', '2025-12-31', { annualHouseholdIncomeCents: 6500000 }],
    ['fr_cook_senior_freeze_income_cap', '2026-01-01', { annualHouseholdIncomeCents: 7500000 }],
    ['fr_chi_cook_senior_freeze_income', '2027-01-01', { grossAnnualIncomeCents: 7700000 }],
    ['fr_chi_cook_senior_freeze_income', '2028-01-01', { grossAnnualIncomeCents: 7900000 }],
  ];
  await assertLimits(cases.map(([id, date, values]) => {
    const [[fact, limit]] = Object.entries(values);
    return { id, date, fact, limit };
  }));
});

test('local and first-application income limits use the measure in force on the date', async () => {
  // Municipal Code of Chicago 11-12-545(d)(1) follows Illinois LIHEAP: 60% of state median income, then 300% of poverty.
  const chicago = 'fr_chi_ubr_income_400fpl';
  assert.equal(await met(packageOn(chicago, '2026-09-30'), chicago, { monthlyGrossIncome: 6000, stateMedianIncome: 10000 }), true);
  assert.equal(await met(packageOn(chicago, '2026-09-30'), chicago, { monthlyGrossIncome: 6001, stateMedianIncome: 10000 }), false);
  assert.equal(await met(packageOn(chicago, '2026-10-01'), chicago, { monthlyGrossIncome: 6000, federalPovertyLevel: 2000 }), true);
  assert.equal(await met(packageOn(chicago, '2026-10-01'), chicago, { monthlyGrossIncome: 6001, federalPovertyLevel: 2000 }), false);
  // Philadelphia City Council Resolution 250955, adopted December 11, 2025.
  const repairs = 'fr_phl_bsrp_income_ami80';
  const income = { grossAnnualIncomeCents: 10000000, ami100PctCents: 10000000 };
  assert.equal(await met(packageOn(repairs, '2025-12-10'), repairs, income), false);
  assert.equal(await met(packageOn(repairs, '2025-12-11'), repairs, income), true);
  // Nevada Eligibility and Payments Manual A-650.2. The limit is for applicants, not for families in the program.
  const nevada = 'fr_nv_tanf_income_37fpl';
  const pkg = packageOn(nevada, '2026-12-26');
  assert.equal(await met(pkg, nevada, { monthlyGrossIncome: 2600, federalPovertyLevel: 2000 }), true);
  assert.equal(await met(pkg, nevada, { monthlyGrossIncome: 2601, federalPovertyLevel: 2000 }), false);
  assert.match(staffReviewReasons(pkg, 'nv', '2026-12-26', 'renewal').staffReviewReasons[0].detail, /Do not use its result for a family that already receives TANF/);
  // 55 Pa. Code 601.104(a) says 2 months. July 1 to September 1 is 62 days.
  const bill = 'fr_pa_doc_utility_bill_60d';
  assert.equal(await met(packageOn(bill, '2026-12-26'), bill, { documentAgeDays: 62 }), true);
  assert.equal(await met(packageOn(bill, '2026-12-26'), bill, { documentAgeDays: 63 }), false);
});

test('child care and CHIP income limits match each jurisdiction’s table, on both sides of a change', async () => {
  const limits = [
    ['fr_az_ccdf_100fpl', '2026-12-26', 165, 'federalPovertyLevel'], // A.R.S. 46-803(D)
    ['fr_az_ccdf_100fpl_full', '2026-12-26', 165, 'federalPovertyLevel'],
    ['fr_ca_ccdf_70smi', '2026-12-26', 85, 'stateMedianIncome'], // Cal. Welf. & Inst. Code 10271.5
    ['fr_dc_ccdf_400fpl', '2026-12-26', 300, 'federalPovertyLevel'], // OSSE sliding fee scale, October 25, 2024
    ['fr_de_ccdf_185fpl', '2026-09-30', 200, 'federalPovertyLevel'], // Delaware Purchase of Care income limits
    ['fr_de_ccdf_185fpl', '2026-10-01', 225, 'federalPovertyLevel'],
    ['fr_de_ccdf_185fpl_full', '2026-10-01', 225, 'federalPovertyLevel'],
    ['fr_ga_ccdf_85smi', '2025-10-05', 30, 'stateMedianIncome'], // Georgia CAPS letters and Appendix A
    ['fr_ga_ccdf_85smi', '2026-03-01', 40, 'stateMedianIncome'],
    ['fr_ga_ccdf_85smi', '2026-03-02', 50, 'stateMedianIncome'],
    ['fr_ga_ccdf_85smi_full', '2026-12-26', 50, 'stateMedianIncome'],
    ['fr_il_ccdf_185fpl', '2026-12-26', 225, 'federalPovertyLevel'], // Illinois CCAP Policy Manual 01.02.01
    ['fr_in_ccdf_127fpl', '2026-04-04', 150, 'federalPovertyLevel'], // Indiana FSSA, effective April 5, 2026
    ['fr_in_ccdf_127fpl', '2026-04-05', 135, 'federalPovertyLevel'],
    ['fr_md_ccdf_60smi', '2026-12-26', 75, 'stateMedianIncome'], // MSDE, June 12, 2026
    ['fr_mi_ccdf_150fpl', '2026-12-26', 200, 'federalPovertyLevel'], // Michigan RFT 270, October 1, 2026
    ['fr_pa_ccdf_235fpl', '2026-12-26', 200, 'federalPovertyLevel'], // 55 Pa. Code 3042.31(a)
    ['fr_az_chip_income_200fpl', '2026-12-26', 225, 'federalPovertyLevel'], // AHCCCS, February 1, 2026
    ['fr_pa_chip_income_300fpl', '2026-12-26', 314, 'federalPovertyLevel'], // Pennsylvania CHIP handbook 1.1
  ];
  await assertLimits(limits.map(([id, date, percent, measure]) => ({
    id, date, fact: 'monthlyGrossIncome', limit: percent * 50, others: { [measure]: 5000 } })));
});

test('a child care renewal says that the first-application limit is not the renewal limit', () => {
  const renewal = (id) => staffReviewReasons(packageOn(id, '2026-12-26'), 'zz', '2026-12-26', 'renewal').staffReviewReasons[0].detail;
  assert.match(renewal('fr_pa_ccdf_235fpl'), /At renewal the limit is 235% of the poverty level or 85% of state median income/);
  assert.match(renewal('fr_dc_ccdf_400fpl'), /up to 85% of state median income/);
  const application = staffReviewReasons(packageOn('fr_pa_ccdf_235fpl', '2026-12-26'), 'pa', '2026-12-26', 'application');
  assert.deepEqual(application, {});
});

test('the Pennsylvania application form files CHIP under the corrected limit', () => {
  const offered = applicationProgramCatalog({ stateCode: 'PA', catalog, policyDate: '2026-12-26' }).availablePrograms;
  const chip = catalog.get(offered.find(({ code }) => code === 'CHIP').packageId);
  assert.match(chip.rules[0].ruleName, /314% of the federal poverty level/);
});

test('Kansas cash income and the Marketplace floor go to staff with the reason', () => {
  const kansas = packageOn('fr_ks_tanf_income_38fpl', '2026-12-26');
  assert.equal(kansas.encodings.some(({ id }) => id === 'fr_ks_tanf_income_38fpl'), false);
  assert.match(kansas.manualRules[0].reason, /compare countable income with the need standard/);
  const marketplace = packageOn('fr_fed_cross_marketplace_min_pct', '2026-12-26');
  assert.equal(marketplace.encodings.some(({ id }) => id === 'fr_fed_cross_marketplace_min_pct'), false);
  assert.match(marketplace.manualRules[0].reason, /Enter 138 where Medicaid covers adults and 100 elsewhere/);
  assert.ok(marketplace.requiredFacts.some(({ name }) => name === 'marketplaceMinPct'), 'staff still enter the floor');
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
