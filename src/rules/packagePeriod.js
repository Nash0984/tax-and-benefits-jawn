// The days a program package covers. A package whose limits change gets one version for each period.
const started = (rule, date) => !rule.effectiveDate || rule.effectiveDate <= date;
const ended = (rule, date) => Boolean(rule.effectiveThrough) && rule.effectiveThrough < date;

/** Why a package cannot be used on a date, or null when every rule in it applies that day. */
export function packageDateIssue({ rules }, date) {
  if (rules.some((rule) => !started(rule, date))) return 'not_started';
  return rules.some((rule) => ended(rule, date)) ? 'ended' : null;
}
