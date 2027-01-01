// Where a rule stands: final, proposed, challenged in court or stopped by a court. The same words are used beside case
// results and on the rule changes page.
import { h } from './shared.js';

const CHIPS = new Map([['final', 'chip-done'], ['proposed', 'chip-ready'], ['challenged', 'chip-check'], ['stopped', 'chip-stopped']]);
const MEANINGS = new Map([
  ['final', 'This rule is final.'],
  ['proposed', 'Not in effect. Keep using the current rule.'],
  ['challenged', 'Follow this rule as written. A lawsuit alone does not change it.'],
  ['stopped', 'Do not use this rule while the court’s order stands.'],
]);
const longDate = (day) => new Date(`${day}T00:00:00Z`)
  .toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' });
const hidden = (text) => h('span', { class: 'visually-hidden' }, text);
const sourceLink = ({ citation, url }) => h('a', { href: url, target: '_blank', rel: 'noopener noreferrer' }, citation, hidden(' (opens in a new tab)'));

/** What a status means for the person working a case today. */
export const legalMeaning = ({ state, covers } = {}) => (covers === 'some'
  ? 'The court’s order covers some people. Find out whether it covers this person.' : MEANINGS.get(state) ?? '');

/** Every step so far, oldest first, with the newest marked. */
export function legalTimeline({ steps = [], checkedOn } = {}) {
  return h('div', { class: 'legal-timeline' },
    h('ol', {}, steps.map((step, index) => h('li', index === steps.length - 1 ? { class: 'legal-now', 'aria-current': 'step' } : {},
      h('strong', {}, step.label), h('span', { class: 'legal-date' }, longDate(step.since)), sourceLink(step),
      step.note ? h('span', { class: 'legal-note' }, step.note) : null))),
    checkedOn ? h('p', { class: 'legal-date' }, `Last checked ${longDate(checkedOn)}`) : null);
}

/** One rule's status. A rule with none recorded says so. */
export function legalStatusMark(status) {
  if (!CHIPS.has(status?.state)) return h('p', { class: 'legal-status legal-status-none' }, `${status?.label ?? 'Legal status not recorded yet'}.`);
  return h('details', { class: 'legal-status' },
    h('summary', {}, hidden('Legal status: '), h('span', { class: `chip ${CHIPS.get(status.state)}` }, status.label), h('span', {}, `since ${longDate(status.since)}`)),
    h('p', { class: 'legal-meaning' }, legalMeaning(status)),
    legalTimeline(status));
}

/** The mark for one check in a list. The checks with nothing recorded are counted once, by legalStatusSummary. */
export const recordedStatusMark = (status) => (CHIPS.has(status?.state) ? legalStatusMark(status) : null);

/** One sentence for a list of checks, so the same "not recorded" line is not repeated under each of them. */
export function legalStatusSummary(statuses) {
  const unrecorded = statuses.filter((status) => status?.state !== 'not_linked' && !CHIPS.has(status?.state)).length;
  const untracked = statuses.filter((status) => status?.state === 'not_linked').length;
  const all = statuses.length;
  const part = (count) => (count === all ? all === 1 ? 'this check' : `any of these ${all} checks` : `${count} of these ${all} checks`);
  const sentences = [
    unrecorded ? `No legal status is recorded yet for ${part(unrecorded)}.` : null,
    untracked ? `The app does not track a legal status for ${part(untracked)}, because no library rule is linked.` : null,
  ].filter(Boolean);
  return sentences.length ? h('p', { class: 'legal-summary' }, sentences.join(' ')) : null;
}
