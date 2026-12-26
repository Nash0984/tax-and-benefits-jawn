// The rule changes page. The server builds the list from the rules that were loaded, so nothing here is kept by hand.
import { legalStatusMark, legalSteps } from './legal-status.js';
import { api, applyAgencyBranding, h, requireStaff, wireSignOut } from './shared.js';

const PAGE_SIZE = 25;
const KINDS = [
  ['', 'All changes'],
  ['status', 'Legal status'],
  ['figure', 'Amounts and limits'],
  ['test', 'Tests and calculations'],
  ['new', 'New rules'],
  ['ended', 'No longer used'],
];
// What to say when a change has no single figure to show.
const WITHOUT_FIGURE = new Map([
  ['figure', 'The figures were added or corrected.'],
  ['test', 'The way this is worked out changed.'],
  ['new', 'New rule.'],
  ['ended', 'This rule stops.'],
]);
const WITHOUT_REASON = new Map([
  ['new', 'This rule was not in the system before.'],
  ['ended', 'No reason was recorded. Check the source before you rely on the old rule.'],
]);

const jurisdictionSelect = document.getElementById('change-jurisdiction');
const programSelect = document.getElementById('change-program');
const kindBox = document.getElementById('change-kinds');
const results = document.getElementById('rule-changes-results');
const status = document.getElementById('rule-changes-status');
const more = document.getElementById('rule-changes-more');
const count = (number) => number.toLocaleString('en-US');
const longDate = (day) => new Date(`${day}T00:00:00Z`)
  .toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' });

const filters = Object.fromEntries(new URLSearchParams(window.location.search));
let latestRequest = 0;

function figures(before, after) {
  if (before && after && before.length + after.length > 60) {
    return h('p', {}, h('span', { class: 'change-was' }, `Was: ${before}`), h('span', { class: 'change-was' }, h('strong', {}, 'Now: '), after));
  }
  if (after && after.length > 60) return h('p', {}, after);
  if (before && after) {
    return h('p', { class: 'change-figures' },
      h('span', { class: 'change-before' }, h('span', { class: 'visually-hidden' }, 'From '), before),
      h('span', { class: 'change-arrow', 'aria-hidden': 'true' }, '→'),
      h('strong', {}, h('span', { class: 'visually-hidden' }, 'to '), after));
  }
  if (after) return h('p', { class: 'change-figures' }, h('strong', {}, after));
  return before ? h('p', before.length > 60 ? {} : { class: 'change-figures' }, h('span', { class: 'change-before' }, `Was ${before}`)) : null;
}

function entryText({ before, after }) {
  if (!before || !after) return 'changed';
  // Two sentences side by side are hard to compare, so long text goes on its own lines.
  if (before.length + after.length > 60) return [h('span', { class: 'change-was' }, `Was: ${before}`), h('span', { class: 'change-was' }, h('strong', {}, 'Now: '), after)];
  return [before, h('span', { 'aria-hidden': 'true' }, ' → '), h('span', { class: 'visually-hidden' }, ' to '), h('strong', {}, after)];
}

function whatChanged(change, today) {
  const entries = (change.entries ?? []).map((entry) => h('li', {}, h('span', { class: 'change-field' }, `${entry.field}: `), entryText(entry)));
  const shown = entries.length
    ? [h('ul', { class: 'change-entries' }, entries), change.moreEntries ? h('p', { class: 'section-note' }, `${count(change.moreEntries)} more figures changed.`) : null]
    : figures(change.before, change.after) ?? h('p', {}, WITHOUT_FIGURE.get(change.kind));
  const kind = change.kind === 'ended'
    ? change.ends && change.ends >= today ? h('span', { class: 'chip chip-check' }, `Last day ${longDate(change.ends)}`)
      : h('span', { class: 'chip chip-waiting' }, 'No longer used')
    : change.kind === 'new' ? h('span', { class: 'chip chip-ready' }, 'New') : null;
  const through = change.ends ? ` through ${longDate(change.ends)}` : '';
  const starts = change.kind === 'status' ? h('span', { class: 'change-date' }, `Since ${longDate(change.starts)}`) : change.starts
    ? change.starts > today ? [h('span', { class: 'chip chip-check' }, `Starts ${longDate(change.starts)}`), through ? h('span', { class: 'change-date' }, `Runs${through}`) : null]
      : h('span', { class: 'change-date' }, `In effect since ${longDate(change.starts)}${through && `,${through}`}`) : null;
  const others = change.otherTitles?.length
    ? h('details', { class: 'change-others' }, h('summary', {}, `Same change in ${count(change.otherTitles.length)} more ${change.otherTitles.length === 1 ? 'rule' : 'rules'}`),
      h('ul', {}, change.otherTitles.map((title) => h('li', {}, title)))) : null;
  // Case results say when no status is recorded. Repeating that on every row here would bury the changes.
  const standing = (change.legalStatuses ?? []).map(change.kind === 'status' ? legalSteps : legalStatusMark);
  return [h('h3', { class: 'change-title' }, change.title), shown, kind || starts ? h('p', { class: 'change-marks' }, kind, starts) : null, others, standing];
}

const STEP_MEANING = new Map([
  ['Proposed', 'The agency proposed this rule. It is not in effect.'],
  ['Final', 'The rule was published as final.'],
  ['Challenged in court', 'A lawsuit asks a court to set this rule aside. A lawsuit alone does not change the rule.'],
  ['Stopped by a court', 'A court order stopped this rule.'],
]);

function why(change) {
  const source = change.source;
  return [
    h('p', {}, change.why ?? STEP_MEANING.get(change.kind === 'status' ? change.after : '') ?? WITHOUT_REASON.get(change.kind) ?? 'No reason was recorded. Read the source for the details.'),
    h('p', { class: 'change-source' }, 'Source: ', source?.url
      ? h('a', { href: source.url, target: '_blank', rel: 'noopener noreferrer' }, source.citation, h('span', { class: 'visually-hidden' }, ' (opens in a new tab)'))
      : source?.citation ?? 'none recorded'),
  ];
}

function row(change, today) {
  return h('tr', {},
    h('th', { scope: 'row', 'data-label': 'Program and jurisdiction' },
      h('span', { class: 'change-program' }, change.program), h('span', { class: 'change-place' }, change.jurisdiction.id === 'US' ? 'Federal' : change.jurisdiction.name)),
    h('td', { 'data-label': 'What changed' }, whatChanged(change, today)),
    h('td', { 'data-label': 'Why' }, why(change)));
}

function show(data, append) {
  if (!append) results.replaceChildren();
  for (const change of data.changes) {
    let body = results.querySelector(`tbody[data-day="${change.date}"]`);
    if (!body) {
      const total = data.days.find(({ date }) => date === change.date).count;
      body = h('tbody', { 'data-day': change.date });
      results.append(h('section', { class: 'change-day', 'aria-labelledby': `day-${change.date}` },
        h('h2', { id: `day-${change.date}` }, longDate(change.date), h('span', { class: 'change-day-count' }, `${count(total)} ${total === 1 ? 'change' : 'changes'}`)),
        h('table', { class: 'sheet change-table', 'aria-labelledby': `day-${change.date}` },
          h('thead', {}, h('tr', {}, ['Program and jurisdiction', 'What changed', 'Why'].map((label) => h('th', { scope: 'col' }, label)))),
          body)));
    }
    body.append(row(change, data.today));
  }
  const shown = data.offset + data.changes.length;
  status.textContent = data.total === 0 ? 'No changes match. Choose another program, jurisdiction or kind of change.'
    : `Showing ${count(shown)} of ${count(data.total)} ${data.total === 1 ? 'change' : 'changes'}${data.jurisdiction
      ? data.jurisdiction.id === 'US' ? ' to federal rules and every jurisdiction' : ` that apply in ${data.jurisdiction.name}, federal rules included` : ''}.`;
  more.replaceChildren();
  if (shown < data.total) {
    const button = h('button', { type: 'button', class: 'button button-secondary' }, `Show ${count(Math.min(PAGE_SIZE, data.total - shown))} more`);
    button.addEventListener('click', async () => {
      button.disabled = true;
      const rows = results.querySelectorAll('tbody tr').length;
      await load(shown);
      // Keyboard and screen reader users carry on at the first new row, not back at the button.
      const next = results.querySelectorAll('tbody tr')[rows]?.querySelector('h3');
      if (next) { next.tabIndex = -1; next.focus(); }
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
      .map(({ name, count: total }) => h('option', { value: name, selected: name === filters.program }, `${name} (${count(total)})`)));
  const total = Object.values(data.kinds).reduce((sum, value) => sum + value, 0);
  const focused = document.activeElement?.name === 'kind';
  kindBox.replaceChildren(...KINDS.filter(([value]) => value !== 'status' || data.kinds.status || filters.kind === 'status').map(([value, label]) => h('label', { class: 'change-kind' },
    h('input', { type: 'radio', name: 'kind', value, checked: value === (filters.kind ?? '') }),
    h('span', { class: 'change-kind-count' }, count(value ? data.kinds[value] : total)), h('span', {}, label))));
  if (focused) kindBox.querySelector('input:checked')?.focus();
}

async function load(offset = 0) {
  const request = ++latestRequest;
  const query = new URLSearchParams(Object.entries(filters).filter(([key, value]) => ['jurisdiction', 'program', 'kind'].includes(key) && value));
  history.replaceState(null, '', query.size ? `?${query}` : window.location.pathname);
  query.set('offset', offset);
  query.set('limit', PAGE_SIZE);
  try {
    const data = await api(`/api/shared-rules/changes?${query}`);
    if (request !== latestRequest) return;
    fillFilters(data);
    document.getElementById('rule-changes-updated').textContent = `Last updated ${longDate(data.updatedOn)}. The list starts with the rules loaded on ${longDate(data.startsOn)}.${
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
  if (event.target.name === 'jurisdiction') { filters.program = ''; filters.kind = ''; }
  load();
});
document.getElementById('rule-changes-filters').addEventListener('submit', (event) => event.preventDefault());

const session = await requireStaff();
applyAgencyBranding(session, { pageLabel: 'Rule changes' });
document.getElementById('staff-name').textContent = session.user.displayName;
wireSignOut(document.getElementById('sign-out'));
await load();
