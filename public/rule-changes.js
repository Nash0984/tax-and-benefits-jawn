// The rule changes page. The server builds the list from the rules that were loaded, so nothing here is kept by hand.
import { legalMeaning, legalStatusMark, legalTimeline } from './legal-status.js';
import { api, applyAgencyBranding, h, requireStaff, wireSignOut } from './shared.js';

const PAGE_SIZE = 15;
const ROWS_SHOWN = 6;
const VIEWS = [
  ['dated', 'New amounts and rules', 'Amounts and rules with a new start date, newest first.'],
  ['court', 'Courts and proposals', 'Rules that an agency has only proposed, or that someone is challenging in court.'],
  ['corrections', 'Corrections', 'These rules were already in effect. This is what the app had wrong, was missing or no longer uses.'],
];
const SECTIONS = new Map([
  ['later', ['Ending later', 'The next figures are not out yet.']],
  ['corrected', ['Corrected', 'The app had these wrong.']],
  ['removed', ['No longer used', 'The app stopped using these.']],
  ['added', ['Filled in', 'Older rules the app was missing.']],
]);

const jurisdictionSelect = document.getElementById('change-jurisdiction');
const programSelect = document.getElementById('change-program');
const viewBox = document.getElementById('change-views');
const results = document.getElementById('rule-changes-results');
const status = document.getElementById('rule-changes-status');
const more = document.getElementById('rule-changes-more');
const number = (value) => value.toLocaleString('en-US');
const counted = (value, word) => `${number(value)} ${word}${value === 1 ? '' : 's'}`;
const longDate = (day) => new Date(`${day}T00:00:00Z`)
  .toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' });
const placeName = ({ id, name }) => (id === 'US' ? 'Federal' : name);
const hidden = (text) => h('span', { class: 'visually-hidden' }, text);

const filters = Object.fromEntries(new URLSearchParams(window.location.search));
let latestRequest = 0;

const link = (source) => (source?.url
  ? h('a', { href: source.url, target: '_blank', rel: 'noopener noreferrer' }, source.citation, hidden(' (opens in a new tab)'))
  : source?.citation ?? 'No source recorded');

// Two short figures sit side by side. Anything longer reads better as two sentences, one above the other.
const SHORT = 34;
const isShort = (...values) => values.every((value) => !value || value.length <= SHORT);
function figureCells(before, after, { was = '', now = '' } = {}) {
  if (isShort(before, after)) {
    return [h('td', { class: 'rc-was', 'data-label': 'Was' }, before ?? h('span', { class: 'rc-none' }, was)),
      h('td', { class: 'rc-now', 'data-label': 'Now' }, after ?? h('span', { class: 'rc-none' }, now))];
  }
  return [h('td', { class: 'rc-wide', colspan: '2' },
    before ? h('p', {}, h('b', {}, 'Was '), before) : null, after ? h('p', {}, h('b', {}, before ? 'Now ' : ''), after) : null)];
}
const wideCell = (...content) => [h('td', { class: 'rc-wide', colspan: '2' }, h('p', {}, ...content))];

const ruleName = (change) => h('th', { scope: 'row' }, h('span', { class: 'rc-rule', tabindex: '-1' }, change.title),
  (change.legalStatuses ?? []).map((item) => legalStatusMark(item)));
/** The rules that changed along with the ones listed, in one place instead of under every row. */
const otherRules = (titles) => (titles.length ? h('details', { class: 'rc-others' },
  h('summary', {}, `${counted(titles.length, 'other rule')} changed the same way`), h('ul', {}, titles.map((title) => h('li', {}, title)))) : null);

/** The table rows for one change. A table of figures gets one row for each figure that changed. */
function changeRows(change) {
  // When no figure can be shown, a list of names that "changed" says nothing.
  const entries = (change.entries ?? []).filter(({ before, after }) => before || after);
  if (entries.length) {
    return [h('tr', { class: 'rc-head' }, ruleName(change), h('td', { class: 'rc-wide', colspan: '2' })),
      ...entries.map(({ field, before, after }) => h('tr', { class: 'rc-entry' }, h('th', { scope: 'row' }, field),
        figureCells(before, after))),
      change.moreEntries ? h('tr', { class: 'rc-entry' }, h('td', { class: 'rc-rest', colspan: '3' }, `and ${counted(change.moreEntries, 'more figure')}`)) : null].filter(Boolean);
  }
  const { before, after, kind } = change;
  const cells = kind === 'ended'
    ? before && isShort(before) ? figureCells(before, null, { now: change.ends ? 'Last day' : 'Not used' })
      : wideCell(before ? [h('b', {}, 'Was '), before] : change.ends ? `Last day ${longDate(change.ends)}` : 'Not used')
    : kind === 'new' ? after ? figureCells(null, after, { was: 'Not in the app' }) : wideCell('Now in the app')
      : before || after ? figureCells(before, after) : wideCell(kind === 'test' ? 'Worked out differently' : 'Figures updated');
  return [h('tr', {}, ruleName(change), cells)];
}

/** One reason and its source on the left, and every figure it explains on the right. */
function noteRow(note, block, first) {
  const ends = [...new Set(note.changes.map((change) => (change.kind === 'ended' ? null : change.ends)))];
  const body = h('tbody', {});
  const draw = (changes) => body.append(...changes.flatMap(changeRows));
  // Hiding one or two rows would cost a click and save nothing.
  const split = note.changes.length > ROWS_SHOWN + 2 ? ROWS_SHOWN : note.changes.length;
  draw(note.changes.slice(0, split));
  const rest = note.changes.slice(split);
  const showAll = rest.length ? h('button', { type: 'button', class: 'rc-show' }, `Show ${number(rest.length)} more`) : null;
  showAll?.addEventListener('click', () => {
    const from = body.rows.length;
    draw(rest);
    showAll.remove();
    body.rows[from]?.querySelector('.rc-rule')?.focus();
  });
  return h('div', { class: 'rc-note' },
    h('div', { class: 'rc-why' },
      note.why ? h('p', {}, note.why) : null,
      h('p', { class: 'rc-source' }, link(note.source)),
      ends.length === 1 && ends[0] ? h('p', { class: 'rc-until' }, `Through ${longDate(ends[0])}`) : null),
    h('div', {}, h('table', { class: `rc-figures${first ? ' rc-first' : ''}` },
      h('caption', { class: 'visually-hidden' }, `${block.program}, ${placeName(block.jurisdiction)}`),
      h('thead', {}, h('tr', {}, ['Rule', 'Was', 'Now'].map((label) => h('th', { scope: 'col' }, label)))), body), showAll,
      otherRules(note.changes.flatMap(({ title, after, otherTitles = [] }) => otherTitles.map((other) => (after && isShort(after) ? `${other}: ${after}` : `${other}, with ${title}`))))));
}

function programBlock(block) {
  return h('article', { class: 'rc-program' },
    h('h3', {}, block.program, ' ', h('span', { class: 'rc-place' }, placeName(block.jurisdiction))),
    block.notes.map((note, index) => noteRow(note, block, index === 0)));
}

/** A rule that is proposed or in court: what it means for a case today, then how it got here. */
function standing(block) {
  return block.notes.flatMap(({ changes, why, source }) => changes.map((change) => {
    const now = change.legalStatuses?.[0] ?? { label: change.after, since: change.starts, source, steps: [] };
    const others = change.otherTitles ?? [];
    return h('article', { class: 'rc-standing', 'data-state': now.state },
      h('div', { class: 'rc-standing-what' },
        h('p', { class: 'rc-state' }, now.label),
        h('h3', {}, h('span', { class: 'rc-rule', tabindex: '-1' }, change.title.replace(/: status$/, ''))),
        h('p', { class: 'rc-place' }, `${block.program}, ${placeName(block.jurisdiction)}`),
        others.length ? h('p', { class: 'rc-also' }, 'This also covers:') : null,
        others.length ? h('ul', { class: 'rc-also' }, others.map((title) => h('li', {}, title.replace(/: status$/, '')))) : null),
      h('div', { class: 'rc-standing-how' },
        h('p', { class: 'rc-meaning' }, legalMeaning(now)),
        why && why !== now.steps?.at(-1)?.note ? h('p', {}, why) : null,
        now.steps?.length ? legalTimeline(now) : h('p', {}, link(source))));
  }));
}

function sectionFor(id, data) {
  let section = results.querySelector(`[data-section="${id}"]`);
  if (!section) {
    const [heading, note] = SECTIONS.get(id)
      ?? [longDate(id), id > data.today ? 'Coming up' : id === data.today ? 'Starts today' : null];
    section = h('section', { class: 'rc-section', 'data-section': id, 'aria-labelledby': `section-${id}` },
      h('div', { class: 'rc-spine' }, h('h2', { id: `section-${id}` }, heading), note ? h('p', {}, note) : null,
        h('p', {}, counted(data.sections.find((item) => item.id === id).count, 'change'))),
      h('div', { class: 'rc-sheet' }));
    results.append(section);
  }
  return section.querySelector('.rc-sheet');
}

function show(data, append) {
  if (!append) results.replaceChildren();
  for (const block of data.blocks) {
    if (data.view === 'court') results.append(...standing(block));
    else sectionFor(block.section, data).append(programBlock(block));
  }
  const place = data.jurisdiction ? data.jurisdiction.id === 'US' ? 'federal rules' : data.jurisdiction.name : 'every jurisdiction';
  const shown = data.offset + data.blocks.length;
  if (!data.total) {
    results.replaceChildren(h('p', { class: 'rc-empty' }, `Nothing here for ${filters.program || 'any program'} in ${place}. Choose another program or jurisdiction.`));
  }
  status.textContent = `${counted(data.total, 'change')} for ${place}.`;
  more.replaceChildren();
  if (shown < data.totalBlocks) {
    const button = h('button', { type: 'button', class: 'button button-secondary' }, 'Show more programs and dates');
    button.addEventListener('click', async () => {
      button.disabled = true;
      const before = results.querySelectorAll('article').length;
      await load(shown);
      // Keyboard and screen reader users carry on at the first new program, not back at the button.
      results.querySelectorAll('article')[before]?.querySelector('.rc-rule')?.focus();
    });
    more.append(button);
  }
}

function fillFilters(data) {
  const selected = data.jurisdiction?.id ?? 'all';
  jurisdictionSelect.replaceChildren(h('option', { value: 'all', selected: selected === 'all' }, 'All jurisdictions'),
    ...data.jurisdictions.map(({ id, name }) => h('option', { value: id, selected: id === selected }, id === 'US' ? 'Federal rules' : name)));
  const known = data.programs.some(({ name }) => name === filters.program);
  programSelect.replaceChildren(h('option', { value: '' }, 'All programs'),
    ...(filters.program && !known ? [{ name: filters.program, count: 0 }] : []).concat(data.programs)
      .map(({ name, count }) => h('option', { value: name, selected: name === filters.program }, `${name} (${number(count)})`)));
  const focused = document.activeElement?.name === 'view';
  viewBox.replaceChildren(...VIEWS.map(([value, label]) => h('label', {},
    h('input', { type: 'radio', name: 'view', value, checked: value === data.view }),
    h('span', {}, label, ' ', h('span', { class: 'rc-count' }, number(data.views[value]))))));
  if (focused) viewBox.querySelector('input:checked')?.focus();
  document.getElementById('rule-changes-about').textContent = VIEWS.find(([value]) => value === data.view)[2];
}

async function load(offset = 0) {
  const request = ++latestRequest;
  const query = new URLSearchParams(Object.entries(filters).filter(([key, value]) => ['jurisdiction', 'program', 'view'].includes(key) && value));
  history.replaceState(null, '', query.size ? `?${query}` : window.location.pathname);
  query.set('offset', offset);
  query.set('limit', PAGE_SIZE);
  try {
    const data = await api(`/api/shared-rules/changes?${query}`);
    if (request !== latestRequest) return;
    fillFilters(data);
    document.getElementById('rule-changes-updated').textContent = `Rules last updated ${longDate(data.updatedOn)}. Changes are listed from ${longDate(data.startsOn)}.${
      data.includesInstalledRules ? '' : ' Newer rules are in use, and their changes are not listed yet.'}`;
    show(data, offset > 0);
  } catch (error) {
    if (request !== latestRequest) return;
    status.textContent = '';
    more.replaceChildren();
    results.replaceChildren(h('p', { class: 'message message-error', role: 'alert' }, `The list of changes did not load. ${error.message}`));
  }
}

document.getElementById('rule-changes-filters').addEventListener('change', (event) => {
  filters[event.target.name] = event.target.value;
  // A program that has no changes in the new jurisdiction would leave an empty page, so the choice starts again.
  if (event.target.name === 'jurisdiction') filters.program = '';
  load();
});
document.getElementById('rule-changes-filters').addEventListener('submit', (event) => event.preventDefault());

const session = await requireStaff();
applyAgencyBranding(session, { pageLabel: 'Rule changes' });
document.getElementById('staff-name').textContent = session.user.displayName;
wireSignOut(document.getElementById('sign-out'));
await load();
