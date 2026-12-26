import { validRuleDate } from './dates.js';

/** The field on a rule version that the rules library fills in. */
export const LEGAL_STATUS_FIELD = 'legal_status';
export const LEGAL_STATUS_LABELS = Object.freeze({
  proposed: 'Proposed',
  final: 'Final',
  challenged: 'Challenged in court',
  stopped: 'Stopped by a court',
  not_recorded: 'Legal status not recorded yet',
  // For a check that this app wrote itself from published figures, so no library rule carries its status.
  not_linked: 'Legal status not tracked, because no library rule is linked to this check',
});
const STATES = ['proposed', 'final', 'challenged', 'stopped'];
const STEP_FIELDS = ['state', 'on', 'citation', 'url', 'covers', 'note'];
const text = (value, limit) => typeof value === 'string' && value.trim().length > 0 && value.length <= limit;
const only = (value, keys) => Boolean(value) && typeof value === 'object' && !Array.isArray(value)
  && Object.keys(value).every((key) => keys.includes(key));
const officialPage = (value) => {
  try { return typeof value === 'string' && new URL(value).protocol === 'https:'; } catch { return false; }
};

/** What is wrong with a recorded status, in words, or null when it is missing or well formed. */
export function legalStatusFault(version) {
  const recorded = version?.[LEGAL_STATUS_FIELD];
  if (recorded === undefined) return null;
  if (!only(recorded, ['checked_on', 'steps']) || !validRuleDate(recorded.checked_on)
    || !Array.isArray(recorded.steps) || !recorded.steps.length) return 'it needs the day it was checked and at least one step';
  for (const [index, step] of recorded.steps.entries()) {
    if (!only(step, STEP_FIELDS) || !STATES.includes(step.state) || !validRuleDate(step.on)
      || !text(step.citation, 2000) || !officialPage(step.url)) return 'each step needs a listed state, a date, a citation and an https link';
    if (step.note !== undefined && !text(step.note, 1000)) return 'a note must be a sentence';
    if (index && recorded.steps[index - 1].on > step.on) return 'the steps must be in date order';
    if (step.state === 'stopped' ? !['everyone', 'some'].includes(step.covers) : step.covers !== undefined) {
      return 'an order that stops a rule, and no other step, says whether it covers everyone or some';
    }
    if (step.covers === 'some' && step.note === undefined) return 'an order that covers some people must say whom';
  }
  return null;
}

/**
 * Where a rule stands on a day: proposed, final, challenged in court or stopped by a court, with the date, the source,
 * every step so far and the day someone last checked. A lawsuit is only a label. Only an order that covers everyone stops
 * an answer, and only the answer of a version that began before the order: the library gives a rule a new version when it
 * writes down what applies after one.
 */
export function legalStatusOn(version, on) {
  const recorded = version?.[LEGAL_STATUS_FIELD];
  const steps = recorded?.steps.filter((item) => item.on <= on) ?? [];
  const step = steps.at(-1);
  if (!step) return { state: 'not_recorded', label: LEGAL_STATUS_LABELS.not_recorded };
  return {
    state: step.state,
    label: step.covers === 'some' ? 'Stopped by a court for some people' : LEGAL_STATUS_LABELS[step.state],
    since: step.on, checkedOn: recorded.checked_on, source: { citation: step.citation, url: step.url },
    ...(step.covers ? { covers: step.covers } : {}), ...(step.note ? { note: step.note } : {}),
    steps: steps.map(({ state, on: since, citation, url, note }) => ({ label: LEGAL_STATUS_LABELS[state], since, citation, url, ...(note ? { note } : {}) })),
    ...(step.covers === 'everyone' && version.effective?.from < step.on ? { stopsAnswer: true } : {}),
  };
}

/** A status that staff must weigh before they rely on a result. */
export const needsStaffAttention = (status) => ['proposed', 'challenged', 'stopped'].includes(status?.state);
