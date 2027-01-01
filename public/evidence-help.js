import { h } from './shared.js';

export function ruleEvidenceGuideLink() {
  return h('a', { class: 'text-link', href: '/rule-evidence-guide.html#review', target: '_blank', rel: 'noopener' },
    'Read the rule evidence guide (new tab)');
}

export function evidenceHelp(label, explanation) {
  return h('details', { class: 'evidence-help' },
    h('summary', {}, label), h('p', {}, explanation));
}

export function ruleCheckStatus(status) {
  if (status === 'completed' || status === 'complete') return 'Check finished';
  if (status === 'started') return 'Check started';
  return status === 'failed' ? 'Check did not finish' : 'Check status not recorded';
}

export function originalRuleResult(status) {
  if (status === 'sat') return 'The inputs and rules fit together.';
  if (status === 'unsat') return 'The inputs and rules could not fit together.';
  if (status === 'unknown') return 'The engine could not tell whether the inputs and rules fit together.';
  if (status === 'failed') return 'The engine did not finish this step.';
  return 'No result recorded for this step.';
}

export function differentRuleResult(status) {
  if (status === 'unsat') return 'No different result was possible for the values checked.';
  if (status === 'sat') return 'A different result was possible for at least one value checked.';
  if (status === 'unknown') return 'The engine could not rule out a different result.';
  return 'No result recorded for this step.';
}

export function aiAssistanceLabel(status) {
  if (status === 'completed') return 'Summary recorded';
  if (status === 'disabled') return 'Turned off';
  if (status === 'not_called') return 'Not used';
  if (status === 'pending') return 'Not finished';
  if (status === 'failed') return 'No summary completed';
  return 'Status not recorded';
}

export function snapshotMatchLabel(matches, fingerprint) {
  if (!fingerprint || typeof matches !== 'boolean') return 'No fingerprint comparison is recorded.';
  return matches ? 'The saved record matches its fingerprint.' : 'The saved record does not match its fingerprint.';
}

/** The warnings shown with any result that rests on an unreviewed rule or table, an app setting, or an earlier year's figures. */
export const reviewMarkNote = (item) => [
  item?.reviewMark ? h('p', { class: 'message message-warning' },
    'Not yet reviewed. No review is recorded for a rule or table behind this result.') : null,
  item?.settingMark ? h('p', { class: 'message message-warning' },
    'App setting. This result uses a setting an app chose. No law sets it.') : null,
  item?.figuresNote ? h('p', { class: 'message message-warning' }, item.figuresNote) : null,
];

/** What staff should know about a check that covers only part of the rules. Nothing here is a task or a result. */
export const staffNoteBoxes = (notes) => (notes ?? []).map((note) => h('details', { class: 'fold fold-alone pc-staff-note' },
  h('summary', {}, h('span', { class: 'fold-title' }, note.title)), h('div', { class: 'fold-body' }, note.paragraphs.map((text) => h('p', {}, text)),
  h('p', {}, 'Source: ', h('a', { class: 'text-link', href: note.source.url, target: '_blank', rel: 'noopener noreferrer' },
    `${note.source.label} (new tab)`), `, ${note.source.section}.`))));
