// Where a rule stands: final, proposed, challenged in court or stopped by a court. The same mark is used beside every
// rule answer, and a rule with no recorded status says so.
import { h } from './shared.js';

const CHIPS = new Map([['final', 'chip-done'], ['proposed', 'chip-ready'], ['challenged', 'chip-check'], ['stopped', 'chip-stopped']]);
const longDate = (day) => new Date(`${day}T00:00:00Z`)
  .toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' });

export function legalStatusMark(status) {
  if (!status || !CHIPS.has(status.state)) return h('p', { class: 'legal-status legal-status-none' }, 'Legal status not recorded yet.');
  return h('div', { class: 'legal-status' },
    h('p', {}, h('span', { class: 'visually-hidden' }, 'Legal status: '), h('span', { class: `chip ${CHIPS.get(status.state)}` }, status.label),
      h('span', { class: 'legal-status-date' }, `Since ${longDate(status.since)}`)),
    h('p', {}, h('a', { href: status.source.url, target: '_blank', rel: 'noopener noreferrer' }, status.source.citation,
      h('span', { class: 'visually-hidden' }, ' (opens in a new tab)')), `. Last checked ${longDate(status.checkedOn)}.`),
    status.note ? h('p', {}, status.note) : null);
}
