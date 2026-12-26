import { validRuleDate } from './dates.js';
import { inspectRuleSources } from './sourceEvidence.js';

export const NOT_YET_REVIEWED = 'not yet reviewed';
/** The field to add to any output that rests on a rule or table with no recorded review. */
export const reviewMark = (unreviewed) => (unreviewed ? { reviewMark: NOT_YET_REVIEWED } : {});
export const APP_SETTING = 'app setting, no law sets it';
/** The field to add to any output that rests on an app's own setting instead of a legal rule. */
export const settingMark = (appSetting) => (appSetting ? { settingMark: APP_SETTING } : {});
/** A sourced, in-date item answers whether or not a review is recorded. */
export const isUsableCurrentness = (status) => status === 'current' || status === 'not_reviewed';

export const RULE_CURRENTNESS_STATES = [
  'current', 'not_reviewed', 'app_setting', 'review_due', 'withdrawn', 'conflicting', 'unresolved', 'expired', 'future', 'retired', 'draft',
];

export function assessPolicyCurrentness({
  status: versionStatus, effective, asOf, effectiveOn = asOf, conflicting = false,
  sourceEvidenceStatus = 'incomplete', verifiedAt = null, verifiedBy = null,
  reviewDueOn = null, withdrawnOn = null, appSetting = false,
} = {}) {
  let effectiveStatus = 'unknown';
  const periodStatus = () => {
    if (!validRuleDate(effective?.from)
      || effective.to !== undefined && !validRuleDate(effective.to)) return 'unknown';
    return effective.from > effectiveOn ? 'future'
      : effective.to && effective.to < effectiveOn ? 'expired'
        : 'effective';
  };

  if (versionStatus === 'draft') effectiveStatus = 'draft';
  else if (versionStatus === 'withdrawn') {
    effectiveStatus = !validRuleDate(withdrawnOn) ? 'unknown'
      : withdrawnOn <= effectiveOn ? 'withdrawn' : periodStatus();
  } else if (versionStatus === 'retired') {
    effectiveStatus = validRuleDate(effective?.to) && validRuleDate(effective?.from) ? 'retired' : 'unknown';
  } else if (versionStatus === 'active') effectiveStatus = periodStatus();

  const reviewStatus = sourceEvidenceStatus !== 'valid' || validRuleDate(verifiedAt) && verifiedAt > asOf
    ? 'unresolved'
    : validRuleDate(reviewDueOn) && reviewDueOn <= asOf
      ? 'review_due'
      : appSetting ? 'app_setting'
        : !validRuleDate(verifiedAt) || !verifiedBy ? 'not_reviewed' : 'reviewed';

  let status;
  if (effectiveStatus === 'withdrawn') status = 'withdrawn';
  else if (effectiveStatus === 'draft') status = 'draft';
  else if (effectiveStatus === 'unknown' || reviewStatus === 'unresolved') status = 'unresolved';
  else if (conflicting) status = 'conflicting';
  else if (effectiveStatus === 'expired') status = 'expired';
  else if (effectiveStatus === 'future') status = 'future';
  else if (effectiveStatus === 'retired') status = 'retired';
  else if (reviewStatus === 'review_due') status = 'review_due';
  else if (reviewStatus === 'not_reviewed' || reviewStatus === 'app_setting') status = reviewStatus;
  else status = 'current';

  return {
    status,
    effectiveStatus,
    reviewStatus,
    conflicting,
    verifiedAt,
    verifiedBy,
    reviewDueOn,
    sourceEvidenceStatus,
    ...reviewMark(reviewStatus === 'not_reviewed'),
    ...settingMark(reviewStatus === 'app_setting'),
  };
}

export function assessRuleCurrentness(record, version, { asOf, effectiveOn = asOf, conflicting = false } = {}) {
  const evidence = inspectRuleSources(record, version);
  const currentness = assessPolicyCurrentness({
    status: version?.status,
    effective: version?.effective,
    asOf,
    effectiveOn,
    conflicting,
    sourceEvidenceStatus: evidence.status,
    verifiedAt: evidence.verifiedAt,
    verifiedBy: evidence.verifiedBy,
    reviewDueOn: evidence.reviewDueOn,
    withdrawnOn: version?.withdrawn_on,
    appSetting: evidence.appSetting,
  });
  return { ...currentness, sourceEvidence: evidence };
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
