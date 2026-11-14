import { h } from './shared.js';

const dateTime = (value) => value ? new Date(value).toLocaleString() : 'Time not supplied';

function isCurrent(item, current) {
  return Boolean(current && item.decision === current.decision && item.note === current.note && item.at === current.at);
}

function decisionRow(item, current, applicant) {
  const entry = h('article', { class: 'pc-decision-entry' },
    h('div', { class: 'pc-panel-head' },
      h('strong', {}, `${isCurrent(item, current) ? 'Current decision' : 'Retained decision'} · ${item.decision || 'Decision not supplied'}`),
      h('span', { class: 'pc-source' }, dateTime(item.at))),
    h('p', {}, item.note || 'No reason supplied.'));
  if (applicant) return entry;
  const evidence = [
    h('dt', {}, 'Recorded by'), h('dd', {}, item.actor || 'Not supplied'),
    h('dt', {}, 'Manual rules reviewed'), h('dd', {}, item.manualRulesReviewed === true ? 'Yes' : item.manualRulesReviewed === false ? 'No' : 'Not supplied'),
    h('dt', {}, 'Evaluation run'), h('dd', {}, item.runId || 'Not supplied'),
    h('dt', {}, 'Input hash'), h('dd', {}, item.inputHash || 'Not supplied'),
    h('dt', {}, 'Rule hash'), h('dd', {}, item.ruleHash || 'Not supplied'),
  ];
  entry.append(h('dl', { class: 'pc-evidence' }, evidence));
  return entry;
}

export function decisionHistoryPanel(view, applicant) {
  if (!Array.isArray(view.decisions)) return null;
  return h('section', { class: 'pc-panel pc-decision-history' },
    h('h3', {}, 'Human decision history'),
    h('p', { class: 'pc-muted' }, 'A policy rebind can invalidate the current decision. Earlier human reasons remain retained here.'),
    view.decisions.length
      ? view.decisions.map((item) => decisionRow(item, view.decision, applicant))
      : h('p', { class: 'pc-empty' }, 'No human decisions have been recorded for this case.'));
}
