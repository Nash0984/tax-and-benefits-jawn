import assert from 'node:assert/strict';
import test from 'node:test';
import { loadPortfolioCatalog } from '../src/rules/portfolioCatalog.js';
import { communityEngagementGap } from '../src/programs/communityEngagementNotice.js';
import { startTestServer } from './helpers/startTestServer.js';

const catalog = loadPortfolioCatalog();
const packages = catalog.list().filter(({ current }) => current).map(({ id }) => catalog.get(id));
const toldOn = (kind, date) => [...new Set(packages
  .filter((pkg) => communityEngagementGap(pkg, pkg.jurisdictionCode, date, kind))
  .map((pkg) => pkg.jurisdictionCode.toUpperCase()))].sort();

test('staff are told from the day each jurisdiction began, for applications and for renewals', () => {
  for (const [date, application, renewal = application] of [
    ['2023-06-30', []], ['2023-07-01', ['GA']],
    ['2026-04-30', ['GA']], ['2026-05-01', ['GA', 'NE']],
    ['2026-06-30', ['GA', 'NE']], ['2026-07-01', ['GA', 'MT', 'NE']],
    ['2026-11-30', ['GA', 'MT', 'NE']], ['2026-12-01', ['GA', 'IA', 'MT', 'NE'], ['GA', 'MT', 'NE']],
    ['2026-12-31', ['GA', 'IA', 'MT', 'NE'], ['GA', 'MT', 'NE']],
  ]) {
    assert.deepEqual(toldOn('application', date), application, `applications ${date}`);
    assert.deepEqual(toldOn('renewal', date), renewal, `renewals ${date}`);
  }
  const from2027 = toldOn('application', '2027-01-01');
  assert.equal(from2027.length, 45);
  assert.deepEqual(toldOn('renewal', '2027-01-01'), from2027);
  assert.deepEqual(toldOn('application', null), from2027, 'a missing date is never a reason to stay silent');
  for (const childOrParentOnly of ['AL', 'FL', 'KS', 'MS', 'SC', 'TN', 'TX']) assert.equal(from2027.includes(childOrParentOnly), false);
});

test('the notice names the application or renewal and the source of its date', () => {
  const pkg = (code) => packages.find((item) => item.jurisdictionCode.toUpperCase() === code && /medicaid$/i.test(item.programCode));
  const detail = (code, date, kind) => communityEngagementGap(pkg(code), code, date, kind);
  assert.equal(detail('IA', '2026-12-01', 'application').criterion,
    'The community engagement requirement has not been checked for this IA application.');
  assert.match(detail('IA', '2026-12-01', 'application').detail, /December 1, 2026 \(Iowa HHS/);
  assert.match(detail('NE', '2026-05-01', 'renewal').detail, /NE-26-0002/);
  assert.match(detail('MT', '2026-07-01', 'renewal').detail, /MT-26-0008.*before October 1, 2026/);
  assert.match(detail('GA', '2026-12-01', 'application').detail, /80 hours/);
  for (const code of ['GA', 'IA', 'NE', 'NY']) {
    assert.match(detail(code, '2027-01-01', 'application').detail, /verify at application .*42 CFR § 435\.557\(c\)/);
  }
});

test('an adult Medicaid application shows staff the notice before they decide, and never shows it to the applicant', async (t) => {
  const app = await startTestServer(); t.after(() => app.close());
  const post = async (path, body, options = {}) => {
    const response = await app.call(path, { method: 'POST', body, ...options });
    assert.ok([200, 201].includes(response.status), response.text);
    return response.json;
  };
  const pkg = packages.find((item) => item.programCode === 'nm_medicaid');
  const open = async (policyDate) => {
    const created = await post('/api/program-cases', { packageId: pkg.id, policyDate });
    const saved = await app.call(`/api/program-cases/${created.id}/facts`, { method: 'PUT',
      body: { version: created.version, facts: { federalPovertyLevel: 100000, magiIncome: 50000 } } });
    assert.equal(saved.status, 200, saved.text);
    return post(`/api/program-cases/${created.id}/evaluate`, { version: saved.json.version });
  };
  const before = await open('2026-12-31');
  assert.equal(before.staffReviewReasons, undefined);
  assert.equal(before.history[0].staffReviewReasons, undefined);
  const after = await open('2027-01-01');
  assert.equal(after.history[0].ruleChecks.every(({ met }) => met), true, 'income alone still passes');
  assert.equal(after.staffReviewReasons.length, 1);
  assert.equal(after.staffReviewReasons[0].criterion,
    'The community engagement requirement has not been checked for this NM application.');
  assert.deepEqual(after.history[0].staffReviewReasons, after.staffReviewReasons, 'the rule check record keeps what staff were told');
  const issued = await post(`/api/program-cases/${after.id}/access-code`, {}, { as: (await app.signIn('tester')).cookie });
  const person = await app.personSignIn(issued.personId, issued.code);
  const own = await app.call(`/api/person/program-cases/${after.id}`, { as: person.cookie });
  assert.equal(own.status, 200, own.text);
  assert.equal(own.json.staffReviewReasons, undefined);
  assert.doesNotMatch(own.text, /community engagement requirement has not been checked/);
});
