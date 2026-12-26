// The legal status of each check on a program case. The checks are copies of rules in the shared library, so the
// library's record of a proposal, a lawsuit or a court order is what staff see beside a result.
import { installedSharedRules } from '../rules/shared/release.js';
import { easternDay, longDate } from '../rules/shared/dates.js';
import { LEGAL_STATUS_LABELS } from '../rules/shared/legalStatus.js';

/** The two days a status needs: the one the check is for, and today. A case with no recorded date is checked as of today. */
export const legalStatusDays = (on, now) => ({ on: on ?? easternDay(now), asOf: easternDay(now) });

const NOT_LINKED = Object.freeze({ state: 'not_linked', label: LEGAL_STATUS_LABELS.not_linked });
const statusOf = (rule, pkg, dates, release) => release.legalStatus(rule.id, pkg.jurisdictionCode, dates)
  ?? release.legalStatus(rule.id, 'US', dates) ?? NOT_LINKED;

/** The status of every rule in a package, by rule id. `on` is the case's policy date, and `asOf` is today. */
export function ruleLegalStatuses(pkg, dates, release = installedSharedRules()) {
  return Object.fromEntries((pkg?.rules ?? []).map((rule) => {
    const { orderOnDay, ...status } = statusOf(rule, pkg, dates, release);
    return [rule.id, status];
  }));
}

/**
 * What staff must settle when a court order covers one of the checks on the day the case is for, the same day that the
 * shared rules go by. A lawsuit alone is never listed here, because it changes no answer.
 */
export function courtOrderGaps(pkg, dates, release = installedSharedRules()) {
  return (pkg?.rules ?? []).flatMap((rule) => {
    const { orderOnDay: order, ...today } = statusOf(rule, pkg, dates, release);
    if (!order) return [];
    const name = rule.ruleName || rule.id;
    return [{
      criterion: order.stopsAnswer ? `A court stopped this check: ${name}.` : `A court stopped this check for some people: ${name}.`,
      detail: [`${order.source.citation}, ${longDate(order.since)}.`, order.note,
        today.state === 'stopped' ? null : `The rule’s status today is: ${today.label}.`,
        order.stopsAnswer ? 'Do not use the result of this check. Find the rule that applies instead and record it.'
          : 'Find out whether the order covers this person before you use the result.'].filter(Boolean).join(' '),
    }];
  });
}
