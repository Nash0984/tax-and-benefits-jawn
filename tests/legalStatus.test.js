// Where a rule stands: final, proposed, challenged in court or stopped by a court. A lawsuit is only a label. An order
// that covers everyone stops an answer from its own date, and staff decide.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { legalStatusFault, legalStatusOn } from '../src/rules/shared/legalStatus.js';
import { createSharedRuleRelease, installedSharedRules, parseJurisdictionTree } from '../src/rules/shared/index.js';
import { courtOrderGaps, ruleLegalStatuses } from '../src/programs/ruleLegalStatus.js';

const step = (state, on, extra = {}) => ({ state, on, citation: `Citation for ${state}`, url: `https://agency.example.gov/${state}`, ...extra });
const status = (...steps) => ({ checked_on: '2026-12-26', steps });
const version = (steps) => ({
  effective: { from: '2020-01-01' }, status: 'active', value: 100,
  legal_basis: [{ citation: 'Rule 1', role: 'sets', url: 'https://agency.example.gov/rule', quote: 'One hundred.' }],
  evidence: { verified_by: 'A reviewer', verified_at: '2026-12-01' }, change: { by: 'x', at: '2026-12-01', reason: 'First version.' },
  ...(steps ? { legal_status: status(...steps) } : {}),
});
const tree = parseJurisdictionTree(JSON.stringify({ jurisdictions: [
  { id: 'US', name: 'United States', type: 'federal', parents: [] }, { id: 'CO', name: 'Colorado', type: 'state', parents: ['US'] },
] }));
const release = (steps, id = 'test.limit') => createSharedRuleRelease([{ record: {
  format: 'rule-record/1', id, title: 'Limit', statement: 'A limit.', program: 'housing', jurisdiction: 'US', kind: 'parameter',
  unit: 'cents', period: 'month', versions: [version(steps)],
}, source: { repository: 'a/b', revision: 'r', path: 'rules/US/housing/limit.json', sha256: '0'.repeat(64) } }], { revision: 'r' }, tree);
const scope = (on) => ({ program: 'housing', jurisdiction: 'CO', on });

const HISTORY = [step('proposed', '2026-02-01'), step('final', '2026-11-12'), step('challenged', '2026-11-20'),
  step('stopped', '2026-12-11', { covers: 'everyone' })];

test('the status on a day is the last step on or before it', () => {
  const at = (day) => legalStatusOn(version(HISTORY), day);
  assert.equal(at('2026-01-31').state, 'not_recorded');
  assert.equal(at('2026-02-01').state, 'proposed');
  assert.equal(at('2026-11-12').state, 'final');
  assert.equal(at('2026-12-10').state, 'challenged');
  const { steps, ...stopped } = at('2026-12-11');
  assert.deepEqual(steps.map(({ label, since }) => [label, since]), [['Proposed', '2026-02-01'], ['Final', '2026-11-12'],
    ['Challenged in court', '2026-11-20'], ['Stopped by a court', '2026-12-11']]);
  assert.deepEqual(stopped, {
    state: 'stopped', label: 'Stopped by a court', since: '2026-12-11', checkedOn: '2026-12-26',
    source: { citation: 'Citation for stopped', url: 'https://agency.example.gov/stopped' }, covers: 'everyone', stopsAnswer: true,
  });
});

test('a rule with no recorded status says so and still answers', () => {
  const answer = release().resolve('test.limit', scope('2026-12-26'), '2026-12-26');
  assert.equal(answer.version.value, 100);
  assert.deepEqual(answer.legalStatus, { state: 'not_recorded', label: 'Legal status not recorded yet' });
});

test('a lawsuit changes the label and never the answer', () => {
  const answer = release(HISTORY.slice(0, 3)).resolve('test.limit', scope('2026-12-26'), '2026-12-26');
  assert.equal(answer.version.value, 100);
  assert.equal(answer.legalStatus.state, 'challenged');
});

test('an order that covers everyone stops the answer from its date, and staff review it', () => {
  const rules = release(HISTORY);
  assert.equal(rules.resolve('test.limit', scope('2026-12-10'), '2026-12-26').version.value, 100);
  assert.throws(() => rules.resolve('test.limit', scope('2026-12-11'), '2026-12-26'), (error) => {
    assert.equal(error.code, 'rule_stopped_by_court');
    assert.equal(error.details.staffReviewRequired, true);
    assert.equal(error.details.legalStatus.since, '2026-12-11');
    return true;
  });
});

test('a version written after the order answers, because it already says what applies now', () => {
  const later = { ...version(HISTORY), effective: { from: '2026-12-11' } };
  assert.equal(legalStatusOn(later, '2026-12-26').state, 'stopped');
  assert.equal(legalStatusOn(later, '2026-12-26').stopsAnswer, undefined);
});

test('an order that covers some people keeps the answer, and a lifted order brings it back', () => {
  const some = step('stopped', '2026-12-11', { covers: 'some', note: 'The order covers members of the plaintiff group.' });
  const answer = release([step('final', '2026-11-12'), some]).resolve('test.limit', scope('2026-12-26'), '2026-12-26');
  assert.equal(answer.version.value, 100);
  assert.equal(answer.legalStatus.label, 'Stopped by a court for some people');
  const lifted = release([...HISTORY, step('final', '2026-12-20')]);
  assert.equal(lifted.resolve('test.limit', scope('2026-12-26'), '2026-12-26').version.value, 100);
});

test('a status that is not well formed stops the release from loading', () => {
  const faults = [
    { checked_on: '2026-12-26', steps: [] },
    { checked_on: 'yesterday', steps: [step('final', '2026-01-01')] },
    status(step('unclear', '2026-01-01')),
    status({ ...step('final', '2026-01-01'), url: 'http://agency.example.gov' }),
    status(step('final', '2026-02-01'), step('challenged', '2026-01-01')),
    status(step('stopped', '2026-01-01')),
    status(step('stopped', '2026-01-01', { covers: 'some' })),
    status(step('final', '2026-01-01', { covers: 'everyone' })),
  ];
  for (const fault of faults) assert.ok(legalStatusFault({ legal_status: fault }), JSON.stringify(fault));
  assert.equal(legalStatusFault({}), null);
  assert.equal(legalStatusFault(version(HISTORY)), null);
  assert.throws(() => release([step('stopped', '2026-01-01')]), { code: 'release_integrity' });
});

test('the installed rules answer, stop and label as the courts left them', () => {
  const rules = installedSharedRules();
  const read = (id, program, on) => rules.resolve(id, { program, jurisdiction: 'US', on }, '2026-12-26');
  const hud = read('drive.fact-register.pending-hud-proposal-on-section-214-verification.us',
    'hud-rental-assistance-all-programs-shared-income-rent-and-eligibility-rules', '2026-12-26');
  assert.equal(hud.legalStatus.state, 'stopped');
  assert.match(hud.version.value, /not in effect/, 'the version written after the order says what applies now');
  const credit = read('federal.refundable-credits.eligible-to-receive-refunded-portion', 'eitc-ctc-aotc-adoption-credit', '2026-12-26');
  assert.equal(credit.legalStatus.state, 'challenged');
  assert.equal(credit.legalStatus.steps.filter(({ label }) => label === 'Challenged in court').length, 2);
  // A federal court set aside the first end date on September 17, 2026. USDA set a new one on November 19.
  assert.throws(() => read('snap.qc.obbb-abawd-misapplication-exclusion-end', 'snap', '2026-10-01'),
    { code: 'rule_stopped_by_court', message: /September 17, 2026/ });
  assert.equal(read('snap.qc.obbb-abawd-misapplication-exclusion-end', 'snap', '2026-12-26').version.value, '2027-04-02');
});

const pkg = { jurisdictionCode: 'CO', rules: [{ id: 'test_limit', ruleName: 'Income limit' }] };

test('a case check carries the status of the library rule it was copied from, by today’s date', () => {
  const rules = release(HISTORY, 'test-limit');
  const statuses = ruleLegalStatuses(pkg, { on: '2026-12-01', asOf: '2026-12-26' }, rules);
  assert.equal(statuses.test_limit.state, 'stopped');
  assert.deepEqual(courtOrderGaps(pkg, { on: '2026-12-01', asOf: '2026-12-26' }, rules), []);
  const [gap, ...others] = courtOrderGaps(pkg, { on: '2026-12-15', asOf: '2026-12-26' }, rules);
  assert.equal(others.length, 0);
  assert.match(gap.criterion, /A court stopped this check: Income limit/);
  assert.match(gap.detail, /Do not use the result/);

  const lifted = release([...HISTORY, step('final', '2026-12-20')], 'test-limit');
  const [past] = courtOrderGaps(pkg, { on: '2026-12-15', asOf: '2026-12-26' }, lifted);
  assert.match(past.detail, /status today is: Final/, 'a lifted order still covers a case dated inside it, as in a rule lookup');
  assert.throws(() => lifted.resolve('test-limit', scope('2026-12-15'), '2026-12-26'), { code: 'rule_stopped_by_court' });

  const some = release([step('final', '2026-11-12'), step('stopped', '2026-12-11', { covers: 'some', note: 'It covers members only.' })], 'test-limit');
  assert.deepEqual(courtOrderGaps(pkg, { on: '2026-12-01', asOf: '2026-12-26' }, some), []);
  assert.match(courtOrderGaps(pkg, { on: '2026-12-15', asOf: '2026-12-26' }, some)[0].detail, /It covers members only\. Find out whether/);
});

test('a check with no library rule says that its status is not tracked', () => {
  const statuses = ruleLegalStatuses({ jurisdictionCode: 'CO', rules: [{ id: 'app-own-check' }] }, { on: '2026-12-26', asOf: '2026-12-26' }, release(HISTORY));
  assert.equal(statuses['app-own-check'].state, 'not_linked');
});

test('every case check copied from the library finds its rule there, so none can miss a recorded status', async () => {
  const { loadPortfolioCatalog } = await import('../src/rules/portfolioCatalog.js');
  const library = new Set(installedSharedRules().list({ limit: 100_000 }).records
    .map(({ jurisdiction, id }) => `${jurisdiction}|${id}`.toLowerCase().replaceAll('_', '-')));
  for (const item of loadPortfolioCatalog().list().filter(({ current, usesVerifiedReferences }) => current && !usesVerifiedReferences)) {
    for (const rule of item.rules) {
      assert.ok([item.jurisdictionCode, 'US'].some((place) => library.has(`${place}|${rule.id}`.toLowerCase().replaceAll('_', '-'))), rule.id);
    }
  }
});

test('staff see a status for every check on a case, and the applicant’s copy of the case has none', async () => {
  const { startTestServer } = await import('./helpers/startTestServer.js');
  const { loadPortfolioCatalog } = await import('../src/rules/portfolioCatalog.js');
  const app = await startTestServer();
  try {
    const item = loadPortfolioCatalog().list().find(({ current, programCode }) => current && programCode === 'AOTC');
    const created = await app.call('/api/program-cases', { method: 'POST', body: { packageId: item.id, policyDate: '2026-11-01' } });
    assert.deepEqual(Object.keys(created.json.legalStatuses).sort(), item.rules.map(({ id }) => id).sort());
    for (const value of Object.values(created.json.legalStatuses)) assert.ok(value.label, 'a missing status is said in words');
    const issued = await app.call(`/api/program-cases/${created.json.id}/access-code`, { method: 'POST', body: {} });
    const person = { as: (await app.personSignIn(issued.json.personId, issued.json.code)).cookie };
    const own = await app.call(`/api/person/program-cases/${created.json.id}`, person);
    assert.equal(own.status, 200, own.text);
    assert.doesNotMatch(own.text, /legalStatus|staffReviewReasons/);
  } finally { await app.close(); }
});
