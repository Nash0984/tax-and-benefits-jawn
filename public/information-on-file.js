import { h } from './shared.js';

const STATUS_LABELS = { verified: 'Verified', reported: 'Reported, not verified', missing: 'Not on file' };
const STATUS_ORDER = ['verified', 'reported', 'missing'];
const REASONS = [['incomplete', 'It is incomplete'], ['inaccurate', 'It is inaccurate'],
  ['inconsistent', 'It is inconsistent with other information'], ['outdated', 'It is outdated']];
const day = (value) => new Date(`${value}T00:00:00Z`).toLocaleDateString('en-US', { dateStyle: 'medium', timeZone: 'UTC' });
const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;

export function ageInWords(date, asOf) {
  const days = Math.round((Date.parse(asOf) - Date.parse(date)) / 86400000);
  if (days <= 0) return 'today';
  if (days < 90) return `${plural(days, 'day')} ago`;
  if (days < 730) return `about ${plural(Math.round(days / 30.4), 'month')} ago`;
  return `about ${plural(Math.round(days / 365.25), 'year')} ago`;
}

export function factValue(fact, value = fact.value) {
  if (value === true) return 'Yes';
  if (value === false) return 'No';
  if (fact.choices) return fact.choices.find((choice) => choice.value === value)?.label ?? String(value);
  if (typeof value !== 'number') return String(value);
  if (fact.inCents) return (value / 100).toLocaleString('en-US', { style: 'currency', currency: 'USD' });
  return value.toLocaleString('en-US');
}

function sourceText({ source, sourceName }) {
  const named = (label) => sourceName ? `${label}: ${sourceName}` : label;
  return {
    applicant: 'Reported by the applicant',
    staff: 'Entered by agency staff',
    applicant_evidence: named('Applicant’s evidence'),
    community_partner: named('Partner record'),
    renewal: 'Renewal report',
    change_report: 'Change report',
    renewal_review: named('Medicaid renewal review'),
  }[source] ?? 'Source not recorded';
}

const dateText = (date, asOf) => date ? `${day(date)} (${ageInWords(date, asOf)})` : 'Date not recorded';
export const onFileSummary = ({ verified, reported, missing }) =>
  `${verified} verified, ${reported} reported but not verified, ${missing} not on file`;

function otherValues(fact, asOf) {
  return [
    ...(fact.pending ?? []).map((item) => h('p', { class: 'pc-on-file-note' },
      `Waiting for your review: ${factValue(fact, item.value)}. ${sourceText(item)}, ${dateText(item.date, asOf)}.`)),
    ...(fact.otherRecords ?? []).map((item) => h('p', { class: 'pc-on-file-note' },
      `Another record in this case says ${factValue(fact, item.value)}. ${sourceText(item)}, ${dateText(item.date, asOf)}.`)),
  ];
}

function factRow(fact, asOf, choices) {
  const id = `ask-${fact.name.replace(/[^a-zA-Z0-9_-]/g, '-')}`;
  const cells = [
    h('th', { scope: 'row', role: 'rowheader' }, fact.label),
    h('td', { role: 'cell', 'data-label': 'On file' }, fact.status === 'missing' ? 'Nothing yet' : h('strong', {}, factValue(fact)), otherValues(fact, asOf)),
    h('td', { role: 'cell', 'data-label': 'Source and date' }, fact.status === 'missing' ? 'None'
      : [sourceText(fact), h('span', { class: 'pc-on-file-date' }, dateText(fact.date, asOf))]),
    h('td', { role: 'cell', 'data-label': 'Status' }, h('span', { class: `pc-on-file-status pc-on-file-${fact.status}` }, STATUS_LABELS[fact.status])),
  ];
  if (!choices) return h('tr', { role: 'row' }, cells);
  const ask = h('input', { type: 'checkbox', id, 'aria-label': `Ask for ${fact.label}` });
  const reasonId = `${id}-reason`;
  const reason = fact.status === 'verified' ? h('select', { class: 'input', id: reasonId, 'aria-label': `Why ask again for ${fact.label}?` },
    h('option', { value: '' }, 'Why ask again?'), REASONS.map(([value, label]) => h('option', { value }, label))) : null;
  let household = true;
  const showReason = (fromHousehold = household) => {
    household = fromHousehold;
    if (!reason) return;
    reason.hidden = !(ask.checked && household);
    reason.required = !reason.hidden;
    if (reason.hidden) reason.value = '';
  };
  ask.addEventListener('change', () => showReason());
  showReason();
  choices.push({ name: fact.name, ask, reason, showReason });
  cells.push(h('td', { role: 'cell', 'data-label': 'Ask for this' }, h('div', { class: 'pc-on-file-ask' }, ask, reason)));
  return h('tr', { role: 'row' }, cells);
}

function factTable(onFile, choices) {
  const facts = [...onFile.facts].sort((a, b) => STATUS_ORDER.indexOf(a.status) - STATUS_ORDER.indexOf(b.status));
  // On phones each row is shown as a block, which drops the built-in table roles, so they are named here.
  return h('table', { class: 'pc-on-file-table', role: 'table' },
    h('caption', { class: 'visually-hidden' }, 'Facts in this program case, where each came from, how old it is and whether it was verified'),
    h('thead', { role: 'rowgroup' }, h('tr', { role: 'row' }, ['Fact', 'On file', 'Source and date', 'Status', ...(choices ? ['Ask for this'] : [])]
      .map((title) => h('th', { scope: 'col', role: 'columnheader' }, title)))),
    h('tbody', { role: 'rowgroup' }, facts.map((fact) => factRow(fact, onFile.asOf, choices))));
}

const field = (id, label, control, hint) => h('div', { class: 'field' },
  h('label', { for: id }, label), control, hint ? h('p', { class: 'hint', id: `${id}-hint` }, hint) : null);

function requestForm(view, actions, choices, table) {
  const items = h('textarea', { id: 'requested-items', class: 'input input-wide', maxlength: '6000', rows: '3',
    'aria-describedby': 'requested-items-hint' });
  const due = h('input', { id: 'request-due', class: 'input', type: 'date', 'aria-describedby': 'request-due-hint' });
  const responsible = h('select', { id: 'request-party', class: 'input' },
    h('option', { value: 'applicant' }, 'Applicant'), h('option', { value: 'staff' }, 'Agency staff'));
  const button = h('button', { type: 'submit', class: 'button' }, 'Request information');
  const problem = h('p', { class: 'message message-error', role: 'alert', hidden: true });
  const form = h('form', { class: 'pc-form' }, table,
    h('div', {}, h('h4', {}, 'Ask for what is missing'),
      h('p', { class: 'pc-muted' }, 'Choose facts in the list above, or write your own lines here. A request is not a denial or an eligibility determination.')),
    field('requested-items', 'Anything else needed (optional)', items, 'One item per line, 3 to 300 characters each.'),
    h('div', { class: 'pc-field-grid' }, field('request-party', 'Who needs to respond?', responsible),
      field('request-due', 'Due date (optional)', due, 'Use the applicable program deadline. No deadline is inferred.')),
    problem, h('div', { class: 'pc-actions' }, button));
  // Asking agency staff to look something up needs no reason. Asking the household again does.
  responsible.addEventListener('change', () => choices.forEach(({ showReason }) => showReason(responsible.value === 'applicant')));
  form.addEventListener('input', () => { problem.hidden = true; });
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const facts = choices.filter(({ ask }) => ask.checked)
      .map(({ name, reason }) => ({ name, ...(reason?.value ? { reason: reason.value } : {}) }));
    const lines = items.value.split('\n').map((item) => item.trim()).filter(Boolean);
    problem.hidden = Boolean(facts.length || lines.length);
    if (!problem.hidden) {
      problem.textContent = 'Choose a fact to ask for, or write what is needed.';
      return;
    }
    actions.requestInformation({ version: view.version, facts, items: lines, dueOn: due.value || null,
      responsibleParty: responsible.value }, button);
  });
  return form;
}

/** Staff see what the case already holds, then ask only for the rest. */
export function informationOnFilePanel(view, actions) {
  const onFile = view.informationOnFile;
  const pending = (view.informationRequests || []).some((item) => item.status === 'open');
  const choices = pending ? null : [];
  const table = onFile.facts.length ? factTable(onFile, choices)
    : h('p', { class: 'pc-empty' }, 'This program’s source package lists no facts for the household.');
  return h('section', { class: 'pc-panel pc-on-file', id: 'information-on-file', tabindex: '-1', 'aria-labelledby': 'information-on-file-heading' },
    h('h3', { id: 'information-on-file-heading' }, 'Information already on file'),
    h('p', {}, `Check this before you ask the household for anything. ${onFileSummary(onFile.counts)}.`),
    h('p', { class: 'pc-muted' }, 'This list covers this program’s case only. Records from the household’s other programs are not shown, because using them needs the agency’s authorization.'),
    onFile.counts.waiting ? h('p', { class: 'message message-warning' },
      `${plural(onFile.counts.waiting, 'fact')} ${onFile.counts.waiting === 1 ? 'has' : 'have'} evidence waiting for your review. Review it before you ask again.`) : null,
    onFile.files.length ? h('div', {}, h('h4', {}, 'Documents already sent'),
      h('ul', { class: 'pc-list' }, onFile.files.map((file) => h('li', {},
        `${file.type.charAt(0).toUpperCase()}${file.type.slice(1)} document, ${file.status === 'accepted' ? 'accepted' : 'waiting for your review'}, received ${dateText(file.receivedAt.slice(0, 10), onFile.asOf)}`)))) : null,
    view.residentInterview ? h('p', {}, `The signed application also holds ${plural(view.residentInterview.answers.length, 'answer')}. `,
      h('a', { href: '#filed-resident-interview' }, 'See the filed interview')) : null,
    pending ? [table, h('p', { class: 'pc-muted' }, 'A request is already open. You can ask again after the response arrives.')]
      : requestForm(view, actions, choices, table));
}

/** A short reminder beside the other places where staff can ask a household for more. */
export function onFileReminder(view) {
  if (!view?.informationOnFile) return null;
  return h('p', { class: 'message message-info pc-on-file-reminder' },
    `Already on file: ${onFileSummary(view.informationOnFile.counts)}. `,
    h('a', { href: '#information-on-file' }, 'Check it before you ask'));
}

/** What staff could see on the day they sent an earlier request. */
export function onFileWhenAsked(request, view) {
  if (!request.onFile) return null;
  const labels = new Map((view.informationOnFile?.facts ?? []).map((fact) => [fact.name, fact.label]));
  const again = request.onFile.asked.filter(({ reason }) => reason);
  return h('p', { class: 'pc-source' },
    `On file when this was sent (${day(request.onFile.asOf)}): ${onFileSummary(request.onFile.counts)}.`,
    again.length ? ` Asked again: ${again.map(({ name, reason }) => `${labels.get(name) ?? name} (${reason})`).join(', ')}.` : '');
}
