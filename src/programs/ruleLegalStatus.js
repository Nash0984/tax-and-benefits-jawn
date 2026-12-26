// The legal status of each check on a program case. The checks are copies of rules in the shared library, so the
// library's record of a proposal, a lawsuit or a court order is what staff see beside a result.
import { installedSharedRules } from '../rules/shared/release.js';
import { easternDay } from '../rules/shared/dates.js';

/** The two days a status needs: the one the check is for, and today. A case with no recorded date is checked as of today. */
export const legalStatusDays = (on, now) => ({ on: on ?? easternDay(now), asOf: easternDay(now) });

const statusOf = (rule, pkg, dates, release) => {
  const own = release.legalStatus(rule.id, pkg.jurisdictionCode, dates);
  return own.state === 'not_recorded' ? release.legalStatus(rule.id, 'US', dates) : own;
};

/** The status of every rule in a package, by rule id. `on` is the case's policy date, and `asOf` is today. */
export function ruleLegalStatuses(pkg, { on, asOf }, release = installedSharedRules()) {
  return Object.fromEntries((pkg?.rules ?? []).map((rule) => [rule.id, statusOf(rule, pkg, { on, asOf }, release)]));
}

/**
 * What staff must settle when a court order covers one of the checks on the day the case is for. A lawsuit alone is never
 * listed here, because it changes no answer.
 */
export function courtOrderGaps(pkg, { on, asOf }, release = installedSharedRules()) {
  return (pkg?.rules ?? []).flatMap((rule) => {
    const status = statusOf(rule, pkg, { on, asOf }, release);
    if (status.state !== 'stopped' || !status.stopsAnswer && status.covers !== 'some') return [];
    const name = rule.ruleName || rule.id;
    return [{
      criterion: status.stopsAnswer ? `A court stopped this check: ${name}.` : `A court stopped this check for some people: ${name}.`,
      detail: `${status.source.citation}, ${status.since}. ${status.note ? `${status.note} ` : ''}${status.stopsAnswer
        ? 'Do not use the result of this check. Find the rule that applies instead and record it.'
        : 'Find out whether the order covers this person before you use the result.'}`,
    }];
  });
}
