// Checks the ABAWD time-limit rule file. The caller reads the JSON; this only validates it.
export function validateAbawdRules(rules) {
  const problems = [];
  if (typeof rules.id !== 'string' || rules.id === '') problems.push('id is missing');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(rules.effective?.from ?? '')) problems.push('effective.from must be YYYY-MM-DD');
  const numbers = {
    monthlyHoursRequired: rules.monthlyHoursRequired,
    countableMonthsAllowed: rules.countableMonthsAllowed,
    periodMonths: rules.periodMonths,
    maximumHoursInOneRecord: rules.maximumHoursInOneRecord,
    dependentChildUnderAge: rules.dependentChildUnderAge,
  };
  for (const [name, value] of Object.entries(numbers)) {
    if (!Number.isInteger(value) || value <= 0) problems.push(`${name} must be a positive whole number`);
  }
  const partnerTypes = Array.isArray(rules.partnerTypes) ? rules.partnerTypes : [];
  if (partnerTypes.length === 0) problems.push('partnerTypes are missing');
  for (const [list, items] of [
    ['hourActivities', rules.hourActivities],
    ['exemptions', rules.exemptions],
  ]) {
    if (!Array.isArray(items)) {
      problems.push(`${list} are missing`);
      continue;
    }
    for (const item of items) {
      if (typeof item.code !== 'string' || typeof item.citation !== 'string') problems.push(`${list} entry needs a code and a citation`);
      for (const type of item.partnerTypes ?? []) {
        if (!partnerTypes.includes(type)) problems.push(`${list}.${item.code} names unknown partner type ${type}`);
      }
    }
  }
  if (!Array.isArray(rules.sources) || rules.sources.length === 0) problems.push('sources are missing');
  return problems;
}

// Returns the rules unchanged when they are valid, and throws with every problem when they are not.
export function checkAbawdRules(rules, label = 'ABAWD rule file') {
  const problems = validateAbawdRules(rules);
  if (problems.length > 0) throw new Error(`${label} is invalid: ${problems.join('; ')}`);
  return rules;
}
