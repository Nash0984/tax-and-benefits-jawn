import { readFileSync } from 'node:fs';

const NUMBERS = ['monthlyHoursRequired', 'countableMonthsAllowed', 'periodMonths', 'maximumHoursInOneRecord', 'dependentChildUnderAge'];

export function validateAbawdRules(rules) {
  const problems = [];
  if (typeof rules.id !== 'string' || rules.id === '') problems.push('id is missing');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(rules.effective?.from ?? '')) problems.push('effective.from must be YYYY-MM-DD');
  for (const name of NUMBERS) {
    if (!Number.isInteger(rules[name]) || rules[name] <= 0) problems.push(`${name} must be a positive whole number`);
  }
  if (!Array.isArray(rules.partnerTypes) || rules.partnerTypes.length === 0) problems.push('partnerTypes are missing');
  for (const list of ['hourActivities', 'exemptions']) {
    if (!Array.isArray(rules[list])) {
      problems.push(`${list} are missing`);
      continue;
    }
    for (const item of rules[list]) {
      if (typeof item.code !== 'string' || typeof item.citation !== 'string') problems.push(`${list} entry needs a code and a citation`);
      for (const type of item.partnerTypes ?? []) {
        if (!rules.partnerTypes.includes(type)) problems.push(`${list}.${item.code} names unknown partner type ${type}`);
      }
    }
  }
  if (!Array.isArray(rules.sources) || rules.sources.length === 0) problems.push('sources are missing');
  return problems;
}

export function loadAbawdRules(path) {
  const rules = JSON.parse(readFileSync(path, 'utf8'));
  const problems = validateAbawdRules(rules);
  if (problems.length > 0) throw new Error(`ABAWD rule file ${path} is invalid: ${problems.join('; ')}`);
  return rules;
}
