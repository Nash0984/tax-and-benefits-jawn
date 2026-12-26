import { communityEngagementGap } from './communityEngagementNotice.js';

/**
 * What staff must check themselves on an application, a renewal or a reported change, because this app's check does
 * not cover it. A limit can cover only some households, or only a first application. Its note says so.
 * @param {'application' | 'renewal' | 'change_report'} kind
 */
export function staffReviewReasons(pkg, jurisdiction, effectiveOn, kind) {
  // A household that reports a change is already in the program, as at a renewal.
  const noteFor = (rule) => rule.limitNotes?.[kind === 'application' ? 'application' : 'renewal'];
  const limits = (pkg?.rules ?? []).filter(noteFor)
    .map((rule) => ({ criterion: `${rule.ruleName}.`, detail: noteFor(rule) }));
  const engagement = kind === 'change_report' ? null : communityEngagementGap(pkg, jurisdiction, effectiveOn, kind);
  const reasons = engagement ? [engagement, ...limits] : limits;
  return reasons.length ? { staffReviewReasons: reasons } : {};
}
