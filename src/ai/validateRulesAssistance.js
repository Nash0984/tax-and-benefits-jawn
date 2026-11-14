const record = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

export function validateRulesAssistance(value, ruleIds) {
  if (!record(value) || Object.keys(value).sort().join(',') !== 'flags,schemaVersion,summary'
    || value.schemaVersion !== 'rules-assistance-v1' || typeof value.summary !== 'string' || value.summary.length > 5000
    || !Array.isArray(value.flags) || value.flags.length > 20
    || value.flags.some((flag) => !record(flag) || Object.keys(flag).sort().join(',') !== 'reasonCode,ruleId'
      || !ruleIds.has(flag.ruleId) || !['missing_fact', 'conflicting_evidence', 'policy_review'].includes(flag.reasonCode))) {
    throw Object.assign(new Error('Invalid rules assistance output.'), { code: 'invalid_rules_assistance' });
  }
  return value;
}
