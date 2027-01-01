// The rule changes page: what counts as a change, the words staff read, and the list that each loaded release leaves.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compareRuleRecords, ruleChangeFileText, ruleChangeList } from '../src/rules/shared/ruleChanges.js';
import { changedEntries, plainFigure, plainReason, plainRuleTitle, programDisplayName } from '../src/rules/shared/ruleChangeWords.js';
import { listRuleChanges, loadRuleChangeHistory, RULE_CHANGE_VIEWS } from '../src/rules/shared/ruleChangeHistory.js';
import { installedSharedRules } from '../src/rules/shared/index.js';
import { navigationDestinations } from '../public/navigationDestinations.js';
import { startTestServer } from './helpers/startTestServer.js';

const source = { citation: 'Agency SNAP manual, table 4', role: 'sets', url: 'https://agency.example.gov/manual', quote: 'The amount is set here.' };
const version = (from, answer, extra = {}) => ({
  effective: { from, ...(extra.to ? { to: extra.to } : {}) }, status: extra.status ?? 'active', legal_basis: [source],
  evidence: { verified_by: 'A reviewer', verified_at: '2026-12-01' }, change: { by: 'x', at: '2026-12-01', reason: extra.reason ?? 'First version.' },
  ...(extra.notes ? { notes: extra.notes } : {}), ...(typeof answer === 'object' && answer?.expr ? { logic: answer } : { value: answer }),
});
const rule = (id, versions, extra = {}) => ({
  format: 'rule-record/1', id, title: 'Heating and cooling allowance', statement: 'An allowance.', program: 'snap', jurisdiction: 'CO',
  kind: 'parameter', unit: 'cents', period: 'month', versions, ...extra,
});
const compare = (before, after, on = '2026-12-26') => compareRuleRecords(before, after, on);

test('a new amount shows both figures, its start date, the reason and the source', () => {
  const [change, ...others] = compare(
    [rule('hcsua', [version('2025-10-01', 59400)])],
    [rule('hcsua', [version('2025-10-01', 59400, { to: '2026-09-30' }), version('2026-10-01', 61600, { reason: 'The amount changed to $616 on October 1, 2026.' })])],
  );
  assert.equal(others.length, 0);
  assert.deepEqual(change, {
    kind: 'figure', program: 'snap', jurisdiction: 'CO', title: 'Heating and cooling allowance', before: '$594 a month', after: '$616 a month',
    starts: '2026-10-01', ends: null, why: 'The amount changed to $616 on October 1, 2026.',
    source: { citation: source.citation, url: source.url }, rules: ['hcsua'],
  });
});

test('an amount that starts later is listed with its later date', () => {
  const next = version('2027-01-01', 3210000, { reason: 'The agency published the 2027 amount.' });
  const [change] = compare([rule('base', [version('2026-01-01', 3060000)])],
    [rule('base', [version('2026-01-01', 3060000, { to: '2026-12-31' }), next])]);
  assert.equal(change.starts, '2027-01-01');
  assert.equal(change.before, '$30,600 a month');
  assert.equal(change.after, '$32,100 a month');
});

test('a figure that had ended is compared with, and a figure that only carries on is not a change', () => {
  const old = [rule('hcsua', [version('2025-10-01', 32300, { to: '2026-09-30' })])];
  const next = (cents) => [rule('hcsua', [version('2025-10-01', 32300, { to: '2026-09-30' }), version('2026-10-01', cents, { reason: 'The next year was added.' })])];
  const [change] = compare(old, next(33500));
  assert.deepEqual([change.before, change.after, change.starts], ['$323 a month', '$335 a month', '2026-10-01']);
  assert.deepEqual(compare(old, next(32300)), []);
});

test('a rule that a release ends later is listed with its last day, unless another row already says so', () => {
  const [change] = compare([rule('cap', [version('2020-01-01', 5000)])],
    [rule('cap', [version('2020-01-01', 5000, { to: '2027-06-30', reason: 'The law ends this amount on June 30, 2027.' })])]);
  assert.deepEqual([change.kind, change.ends, change.starts], ['ended', '2027-06-30', null]);
  const changes = compare([rule('cap', [version('2020-01-01', 5000)])],
    [rule('cap', [version('2020-01-01', 5000, { to: '2026-12-31' }), version('2027-01-01', 6000, { to: '2027-12-31', reason: 'It rose.' })])]);
  assert.deepEqual(changes.map(({ kind, ends }) => [kind, ends]), [['figure', '2027-12-31']]);
});

test('a retired rule is listed as no longer used, with the reason it was retired', () => {
  const [change] = compare([rule('old', [version('2020-01-01', 1000)])],
    [rule('old', [version('2020-01-01', 1000, { status: 'retired', reason: 'The law has no such amount.' })])]);
  assert.equal(change.kind, 'ended');
  assert.equal(change.before, '$10 a month');
  assert.equal(change.after, null);
  assert.equal(change.why, 'The law has no such amount.');
});

test('a new spelling of a fact name or a new citation is not a change', () => {
  const logic = (fact) => ({ expr: { op: 'le', args: [{ fact }, 100] }, legal_basis: [{ citation: fact }] });
  assert.deepEqual(compare([rule('t', [version('2020-01-01', logic('grossIncome'))])], [rule('t', [version('2020-01-01', logic('gross_income'))])]), []);
  const [changed] = compare([rule('t', [version('2020-01-01', logic('grossIncome'))])],
    [rule('t', [version('2020-01-01', { expr: { op: 'lt', args: [{ fact: 'gross_income' }, 100] } }, { reason: 'Income at the limit does not pass.' })])]);
  assert.equal(changed.kind, 'test');
  assert.equal(changed.why, 'Income at the limit does not pass.');
});

test('a change to an app setting that no law sets is not listed as a rule change', () => {
  const setting = (value) => {
    const item = version('2020-01-01', value, { notes: 'No law sets this figure.' });
    delete item.evidence;
    return rule('setting', [item]);
  };
  assert.deepEqual(compare([setting(5)], [setting(6)]), []);
});

test('rules that change in the same way share a row, and the row names each one', () => {
  const three = (value, reason) => [['one', 'Approval notice'], ['two', 'Denial notice'], ['three', 'Approval notice']]
    .map(([id, title]) => rule(id, [version('2026-10-01', value, { reason })], { title }));
  const changes = compare(three(100, 'First version.'), three(200, 'The amount rose.'));
  assert.equal(changes.length, 1);
  assert.deepEqual(changes[0].rules, ['one', 'two', 'three']);
  assert.deepEqual([changes[0].title, changes[0].otherTitles], ['Approval notice', ['Denial notice']]);
});

test('an edit to the library’s own list of what it did not find is not a change', () => {
  const table = (missing) => [rule('t', [version('2026-01-01', { limit_cents: 100, not_found: missing })], { unit: 'json' })];
  assert.deepEqual(compare(table(['copay']), table([])), []);
});

test('a new lawsuit or court order is listed as a change of legal status, and a first "final" is not', () => {
  const recorded = (...steps) => [rule('r', [{ ...version('2026-01-01', 1), ...(steps.length ? { legal_status: { checked_on: '2026-12-26', steps } } : {}) }])];
  const final = { state: 'final', on: '2026-11-12', citation: '91 FR 1', url: 'https://register.example.gov/1' };
  const challenged = { state: 'challenged', on: '2026-12-20', citation: 'Court, No. 1', url: 'https://court.example.gov/1' };
  assert.deepEqual(compare(recorded(), recorded(final)), []);
  const [change, ...others] = compare(recorded(final), recorded(final, challenged));
  assert.equal(others.length, 0, 'a lawsuit changes no figure');
  assert.deepEqual([change.kind, change.before, change.after, change.starts, change.source.citation],
    ['status', 'Final', 'Challenged in court', '2026-12-20', 'Court, No. 1']);
  assert.deepEqual(compare(recorded(final), recorded({ ...final, on: '2026-12-01' })), [], 'a yearly update is final again');
  const order = (covers) => ({ state: 'stopped', on: '2026-12-22', citation: 'Order', url: 'https://court.example.gov/2', covers, note: 'Members only.' });
  assert.equal(compare(recorded(final, order('some')), recorded(final, order('everyone')))[0].kind, 'status', 'a wider order is news');
  assert.deepEqual(compare([], recorded(final, challenged)).map(({ kind }) => kind), ['status', 'new']);
  assert.deepEqual(compare([], recorded({ ...final, state: 'proposed' })).map(({ kind }) => kind), ['status']);
});

test('a table lists only the entries that differ, and never guesses the unit of a large number', () => {
  const record = { unit: 'json', title: 'Limits (percent of the poverty guideline)', statement: '', versions: [] };
  assert.deepEqual(changedEntries({ pregnant_women: 160, adult_group: 133 }, { pregnant_women: 200, adult_group: 133 }, record),
    [{ field: 'Pregnant women', before: '160%', after: '200%' }]);
  const median = { unit: 'json', title: 'HUD 50 percent of area median income limits', statement: 'Yearly limits, in cents.', versions: [] };
  assert.deepEqual(changedEntries({ four: 4195000 }, { four: 4255000 }, median), [{ field: 'Four', before: '$41,950', after: '$42,550' }]);
  const brackets = { unit: 'json', title: 'Income tax brackets', statement: 'Amounts in cents.', versions: [] };
  assert.deepEqual(changedEntries([{ up_to: 1715000, rate: 4.25 }], [{ up_to: 850000, rate: 4 }], brackets),
    [{ field: '1, up to', before: '$17,150', after: '$8,500' }, { field: '1, rate', before: '4.25%', after: '4%' }]);
  assert.equal(plainFigure(72.5, { unit: 'cents' }), '$0.725');
  const plain = { unit: 'json', title: 'Weekly benefit', statement: '', versions: [] };
  assert.deepEqual(changedEntries({ max: 44200 }, { max: 68600 }, plain), [{ field: 'Maximum', before: null, after: null }]);
  assert.deepEqual(changedEntries({ max_cents: 44200 }, { max_cents: 68600 }, plain), [{ field: 'Maximum', before: '$442', after: '$686' }]);
});

test('titles, figures and reasons are in words and not in the library’s code', () => {
  assert.equal(plainRuleTitle('MEDICAID medicaid.children_income_limit_fpl_pct'), 'Children income limit federal poverty level percent');
  assert.equal(plainRuleTitle('US max_allotment_cents (hh_size:1)', 'US'), 'Maximum allotment for a household of 1');
  assert.equal(plainRuleTitle('US fed_tax_bracket_upper_cents (mfj:b1)', 'US'), 'Top of tax bracket 1, married filing jointly');
  assert.equal(plainRuleTitle('Medicaid look-back (42 U.S.C. 1396p(c))'), 'Medicaid look-back (42 U.S.C. 1396p(c))');
  assert.equal(plainRuleTitle('EITC completed phaseout (mfj:children:1)'), 'Income where the EITC ends (married filing jointly, 1 child)');
  assert.equal(plainFigure(2106, { unit: 'percent' }), '2,106%');
  assert.equal(plainFigure(30600, { unit: 'json', key: 'workbook.constants.snap-max-allotment-1person-cents.us' }), '$306', 'the name of a figure can say that it is in cents');
  assert.equal(plainFigure(4750, { unit: 'json', id: 'workbook.constants.snap-resource-limit-elderly-disabled.us' }), '$4,750');
  assert.equal(plainFigure('10.22', { unit: 'text', key: 'max-applicable-pct' }), '10.22%');
  const long = plainReason(`The first limit was wrong. ${'The law sets another one for every year. '.repeat(20)}`);
  assert.ok(long.length <= 320 && long.endsWith('.'), 'a long reason stops after a whole sentence');
  assert.equal(plainFigure(true), 'Yes');
  assert.equal(plainFigure('2027-01-01'), 'January 1, 2027');
  assert.equal(plainReason('Imported from another repository.'), null);
  assert.equal(plainReason('First version. The limit rose in Pub. L. 119-21, Sec. 10102. The Navigator held this figure.'), 'The limit rose in Pub. L. 119-21, Sec. 10102.');
  assert.equal(plainReason('The website found a gap. It was filled.'), null, 'a sentence that points back at a dropped one goes too');
});

const history = loadRuleChangeHistory();

test('the newest list ends at the installed rules, and each list starts where the one before it ended', () => {
  assert.equal(history[0].toRevision, installedSharedRules().identity.revision,
    'Load rules with scripts/import-shared-rules.js --replace, which writes this list');
  history.slice(0, -1).forEach((list, index) => assert.equal(list.fromRevision, history[index + 1].toRevision));
});

test('every listed change reads as a finished sentence for staff', () => {
  const internal = /\b(?:Graham|Claude|Navigator|JAWN|Nash0984|the website|partner portal|shared rules|repository)\b/i;
  for (const change of history.flatMap(({ changes }) => changes)) {
    const label = `${change.jurisdiction} ${change.rules[0]}`;
    for (const text of [change.title, ...change.otherTitles ?? [], change.why ?? '', change.source?.citation ?? '']) assert.doesNotMatch(text, internal, label);
    assert.doesNotMatch(change.title, /[a-z]_[a-z]|\b[a-z]+\.[a-z]+_|undefined|null/, label);
    assert.doesNotMatch(programDisplayName(change.program), /^[a-z]|-(?:and|of|for)-/, label);
    if (change.source?.url) assert.equal(new URL(change.source.url).protocol, 'https:', label);
    if (change.before && change.after) assert.notEqual(change.before, change.after, label);
    if (change.entries) assert.ok(change.entries.length > 0, label);
    if (change.kind === 'ended') assert.equal(change.after ?? null, null, label);
    else assert.match(change.starts, /^\d{4}-\d{2}-\d{2}$/, label);
  }
});

const everyBlock = (filters) => {
  const blocks = [];
  for (let page; !page || blocks.length < page.totalBlocks;) {
    page = listRuleChanges({ ...filters, offset: blocks.length, limit: 100 });
    blocks.push(...page.blocks);
  }
  return blocks;
};
const changesIn = (blocks) => blocks.flatMap(({ notes }) => notes.flatMap(({ changes }) => changes));

test('Nevada’s pregnancy limit is listed with both figures and the approval behind it', () => {
  const notes = RULE_CHANGE_VIEWS.flatMap((view) => everyBlock({ jurisdiction: 'NV', program: 'Medicaid', view })).flatMap((block) => block.notes);
  const note = notes.find(({ changes }) => changes.some(({ rules }) => rules.includes('medicaid.magi-income-standards.nv')));
  assert.deepEqual(note.changes[0].entries, [{ field: 'Medicaid pregnant women', before: '160%', after: '200%' }]);
  assert.match(note.source.citation, /NV-25-0006/);
});

test('a jurisdiction brings its own changes, those inside it and the federal ones, and no other’s', () => {
  const places = new Set(RULE_CHANGE_VIEWS.flatMap((view) => everyBlock({ jurisdiction: 'PA', view })).map(({ jurisdiction }) => jurisdiction.id));
  assert.deepEqual([...places].sort(), ['PA', 'PHL', 'US']);
});

test('every recorded change is in one of the three views, and the counts agree', () => {
  const on = { today: '2027-01-01' };
  const page = listRuleChanges({ limit: 1 }, on);
  for (const view of RULE_CHANGE_VIEWS) {
    const { total, views, sections } = listRuleChanges({ view, limit: 1 }, on);
    assert.equal(total, page.views[view]);
    assert.deepEqual(views, page.views);
    assert.equal(sections.reduce((sum, { count }) => sum + count, 0), total);
  }
  const shown = new Set(changesIn(RULE_CHANGE_VIEWS.flatMap((view) => everyBlock({ view }))).flatMap(({ rules }) => rules));
  const titles = new Set(changesIn(RULE_CHANGE_VIEWS.flatMap((view) => everyBlock({ view }))).flatMap(({ title, otherTitles = [] }) => [title, ...otherTitles]));
  for (const change of history.flatMap(({ changes }) => changes)) {
    assert.ok(change.rules.some((id) => shown.has(id)) || titles.has(change.title), change.rules[0]);
  }
});

const madeUp = (changes, loadedOn = '2026-12-30') => [{ loadedOn, toRevision: 'f'.repeat(40), changes: changes.map((change) => ({
  program: 'snap', jurisdiction: 'US', before: null, after: null, starts: null, ends: null, why: null, source: { citation: 'The law' }, ...change })) }];
const shownOn = (view, changes) => listRuleChanges({ view, limit: 100 }, { history: madeUp(changes), today: '2027-01-01' });

test('a change goes where staff look for it: a new start date, a court case, or a correction to an older rule', () => {
  const changes = [
    { kind: 'figure', title: 'This year’s limit', before: '$1', after: '$2', starts: '2027-01-01', rules: ['a'] },
    { kind: 'figure', title: 'An old limit', before: '$3', after: '$4', starts: '1990-01-01', rules: ['b'] },
    { kind: 'new', title: 'An old rule', after: '$5', starts: '1996-08-22', rules: ['c'] },
    { kind: 'ended', title: 'A wrong rule', before: '$6', rules: ['d'] },
    { kind: 'ended', title: 'A table that runs out soon', ends: '2027-01-31', rules: ['e'] },
    { kind: 'ended', title: 'A table that runs out in summer', ends: '2027-06-30', rules: ['f'] },
    { kind: 'status', title: 'A rule in court', before: 'Final', after: 'Challenged in court', starts: '2026-12-22', rules: ['g'] },
  ];
  const sections = (view) => shownOn(view, changes).blocks.map(({ section, notes }) => [section, notes[0].changes[0].title]);
  assert.deepEqual(sections('dated'), [['2027-01-31', 'A table that runs out soon'], ['2027-01-01', 'This year’s limit'], ['later', 'A table that runs out in summer']]);
  assert.deepEqual(sections('corrections'), [['corrected', 'An old limit'], ['removed', 'A wrong rule'], ['added', 'An old rule']]);
  assert.deepEqual(sections('court').map(([, title]) => title), ['A rule in court']);
});

test('figures that changed for one reason share it, and one amount held twice is read once and still names both rules', () => {
  const why = 'The agency published the 2027 amounts.';
  const figure = (title, before, after, rules, reason = why) => ({ kind: 'figure', title, before, after, starts: '2027-01-01', why: reason, rules });
  const { blocks, total } = shownOn('dated', [
    figure('Limit for one', '$100', '$110', ['a']), figure('Limit for two', '$200', '$220', ['b']),
    figure('Limit, one person', '$100', '$110', ['c'], 'The amount rose.'),
  ]);
  assert.equal(total, 3);
  assert.equal(blocks.length, 1);
  assert.deepEqual(blocks[0].notes.map(({ why: reason, changes }) => [reason, changes.map(({ title, otherTitles }) => [title, otherTitles])]),
    [[why, [['Limit for one', ['Limit, one person']], ['Limit for two', undefined]]]]);
});

test('a court’s order comes before a lawsuit, and a proposal is never listed as a new rule', () => {
  const states = listRuleChanges({ view: 'court', limit: 100 }, { today: '2027-01-01' }).blocks.map(({ section }) => section);
  const order = ['stopped', 'challenged', 'proposed'];
  assert.deepEqual(states, [...states].sort((a, b) => order.indexOf(a) - order.indexOf(b)));
  assert.equal(states[0], 'stopped');
  const dated = changesIn(everyBlock({ view: 'dated' })).flatMap(({ rules }) => rules);
  assert.ok(!dated.includes('snap.pending-usda-proposal-to-end-broad-based-categorical-eligibility'));
});

test('a written list reads back unchanged, also when nothing changed', () => {
  const input = { fromRevision: 'a'.repeat(40), toRevision: 'b'.repeat(40), loadedAt: new Date('2026-12-26T03:00:00Z') };
  const list = ruleChangeList({ ...input, older: [rule('a', [version('2026-01-01', 1)])], newer: [rule('a', [version('2026-01-01', 2)])] });
  assert.equal(list.loadedOn, '2026-12-25', 'the day follows Eastern time');
  assert.deepEqual(JSON.parse(ruleChangeFileText(list)), JSON.parse(JSON.stringify(list)));
  assert.deepEqual(JSON.parse(ruleChangeFileText({ ...list, changes: [] })).changes, []);
});

test('signed-in staff can read the list, start at their own jurisdiction and filter it', async () => {
  const app = await startTestServer();
  try {
    const signedOut = await fetch(`${app.baseUrl}/api/shared-rules/changes`);
    assert.equal(signedOut.status, 401);
    const { cookie } = await app.signIn('worker');
    const get = async (query) => {
      const response = await fetch(`${app.baseUrl}/api/shared-rules/changes${query}`, { headers: { cookie } });
      return { status: response.status, body: await response.json() };
    };
    const first = await get('?limit=5');
    assert.equal(first.status, 200);
    assert.equal(first.body.blocks.length, 5);
    assert.equal(first.body.view, 'dated');
    assert.equal(first.body.includesInstalledRules, true);
    const colorado = await get('?jurisdiction=CO&program=SNAP&view=corrections&limit=100');
    assert.ok(colorado.body.blocks.length > 0);
    assert.ok(colorado.body.blocks.every(({ program, jurisdiction }) => program === 'SNAP' && ['CO', 'US'].includes(jurisdiction.id)));
    const everywhere = await get('?jurisdiction=all');
    assert.equal(everywhere.body.jurisdiction, null);
    assert.ok(everywhere.body.total > colorado.body.total);
    for (const query of ['?jurisdiction=ZZ', '?view=other', '?limit=500', '?offset=-1', '?owner=1']) {
      assert.equal((await get(query)).status, 400, query);
    }
  } finally { await app.close(); }
});

test('staff find the page in the menu, and residents and visitors do not', () => {
  const shown = (session) => navigationDestinations(session).some(({ id }) => id === 'rule-changes');
  assert.equal(shown({ user: { role: 'caseworker' } }), true);
  assert.equal(shown({ person: { id: 'p' } }), false);
  assert.equal(shown({}), false);
});
