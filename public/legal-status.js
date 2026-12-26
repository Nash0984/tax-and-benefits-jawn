// Where a rule stands: final, proposed, challenged in court or stopped by a court. The same mark is used beside every
// rule answer, and a rule with no recorded status says so.
import { h } from './shared.js';

const CHIPS = new Map([['final', 'chip-done'], ['proposed', 'chip-ready'], ['challenged', 'chip-check'], ['stopped', 'chip-stopped']]);
const longDate = (day) => new Date(`${day}T00:00:00Z`)
  .toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' });

const sourceLink = ({ citation, url }) => h('a', { href: url, target: '_blank', rel: 'noopener noreferrer' }, citation,
  h('span', { class: 'visually-hidden' }, ' (opens in a new tab)'));

/** Every step so far, for a rule that has more than one. */
export function legalSteps({ steps = [] } = {}) {
  return steps.length < 2 ? null : h('details', { class: 'legal-status' }, h('summary', {}, `All ${steps.length} steps`),
    h('ol', {}, steps.map((step) => h('li', {}, `${step.label}, ${longDate(step.since)}: `, sourceLink(step), step.note ? ` ${step.note}` : null))));
}

export function legalStatusMark(status) {
  if (!CHIPS.has(status?.state)) return h('p', { class: 'legal-status legal-status-none' }, `${status?.label ?? 'Legal status not recorded yet'}.`);
  return h('div', { class: 'legal-status' },
    h('p', {}, h('span', { class: 'visually-hidden' }, 'Legal status: '), h('span', { class: `chip ${CHIPS.get(status.state)}` }, status.label),
      h('span', { class: 'legal-status-date' }, `Since ${longDate(status.since)}. Last checked ${longDate(status.checkedOn)}.`)),
    h('p', {}, sourceLink(status.source)),
    status.note ? h('p', {}, status.note) : null,
    status.state === 'challenged' ? h('p', { class: 'legal-status-date' }, 'A lawsuit alone does not change the rule.') : null,
    legalSteps(status));
}
