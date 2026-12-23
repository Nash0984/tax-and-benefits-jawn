import { validRuleDate } from './dates.js';
import { inspectRuleSources } from './sourceEvidence.js';

export const RULE_CURRENTNESS_STATES = [
  'current', 'review_due', 'withdrawn', 'conflicting', 'unresolved', 'expired', 'future', 'retired', 'draft',
];

export function assessRuleCurrentness(record, version, { asOf, effectiveOn = asOf, conflicting = false } = {}) {
  const evidence = inspectRuleSources(record, version);
  const effective = version?.effective;
  let effectiveStatus = 'unknown';
  const periodStatus = () => {
    if (!validRuleDate(effective?.from)
      || effective.to !== undefined && !validRuleDate(effective.to)) return 'unknown';
    return effective.from > effectiveOn ? 'future'
      : effective.to && effective.to < effectiveOn ? 'expired'
        : 'effective';
  };

  if (version?.status === 'draft') effectiveStatus = 'draft';
  else if (version?.status === 'withdrawn') {
    effectiveStatus = !validRuleDate(version.withdrawn_on) ? 'unknown'
      : version.withdrawn_on <= effectiveOn ? 'withdrawn' : periodStatus();
  } else if (version?.status === 'retired') {
    effectiveStatus = validRuleDate(effective?.to) && validRuleDate(effective?.from) ? 'retired' : 'unknown';
  } else if (version?.status === 'active') effectiveStatus = periodStatus();

  const reviewStatus = evidence.status !== 'valid' || !validRuleDate(evidence.verifiedAt)
    || evidence.verifiedAt > asOf || !evidence.verifiedBy
    ? 'unresolved'
    : validRuleDate(evidence.reviewDueOn) && evidence.reviewDueOn <= asOf
      ? 'review_due'
      : 'reviewed';

  let status;
  if (effectiveStatus === 'withdrawn') status = 'withdrawn';
  else if (effectiveStatus === 'draft') status = 'draft';
  else if (effectiveStatus === 'unknown' || reviewStatus === 'unresolved') status = 'unresolved';
  else if (conflicting) status = 'conflicting';
  else if (effectiveStatus === 'expired') status = 'expired';
  else if (effectiveStatus === 'future') status = 'future';
  else if (effectiveStatus === 'retired') status = 'retired';
  else if (reviewStatus === 'review_due') status = 'review_due';
  else status = 'current';

  return {
    status,
    effectiveStatus,
    reviewStatus,
    conflicting,
    verifiedAt: evidence.verifiedAt,
    verifiedBy: evidence.verifiedBy,
    reviewDueOn: evidence.reviewDueOn,
    sourceEvidenceStatus: evidence.status,
    sourceEvidence: evidence,
  };
}

export function effectivePeriodsOverlap(left, right) {
  const leftFrom = left?.effective?.from;
  const rightFrom = right?.effective?.from;
  const leftTo = left?.effective?.to;
  const rightTo = right?.effective?.to;
  if (!validRuleDate(leftFrom) || !validRuleDate(rightFrom)
    || leftTo !== undefined && !validRuleDate(leftTo)
    || rightTo !== undefined && !validRuleDate(rightTo)) return false;
  return (!leftTo || leftTo >= rightFrom) && (!rightTo || rightTo >= leftFrom);
}
