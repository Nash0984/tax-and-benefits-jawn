import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { sameCode } from '../identifiers/codeIdentity.js';

const REQUIRED_TABLES = ['grossMonthlyIncomeLimit', 'netMonthlyIncomeLimit', 'maximumAllotment'];
const REQUIRED_NUMBERS = [
  'minimumBenefit',
  'initialMonthMinimumAllotment',
  'earnedIncomeDeductionPercent',
  'householdSharePercent',
  'excessShelterHalfIncomePercent',
  'excessMedicalThreshold',
  'maximumExcessShelterDeduction',
  'processingDays',
];
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/; // accepts 2025-10-01, rejects 10/1/2025
const SIZES = [1, 2, 3, 4, 5, 6, 7, 8];
const STANDARD_DEDUCTION_SIZES = [1, 2, 3, 4, 5];

function checkEffectiveDates(ruleSet) {
  const problems = [];
  if (!DATE_PATTERN.test(ruleSet.effective?.from ?? '')) problems.push('effective.from must be YYYY-MM-DD');
  if (!DATE_PATTERN.test(ruleSet.effective?.to ?? '')) problems.push('effective.to must be YYYY-MM-DD');
  if (ruleSet.effective?.from > ruleSet.effective?.to) problems.push('effective.from is after effective.to');
  return problems;
}

function checkSizeTable(name, table, sizes) {
  const problems = [];
  for (const size of sizes) {
    if (!Number.isInteger(table?.bySize?.[String(size)])) problems.push(`${name}.bySize.${size} is missing`);
  }
  return problems;
}

function checkTables(ruleSet) {
  const problems = [];
  for (const name of REQUIRED_TABLES) {
    const table = ruleSet[name];
    if (!table || typeof table.eachAdditionalMember !== 'number') problems.push(`${name}.eachAdditionalMember is missing`);
    problems.push(...checkSizeTable(name, table, SIZES));
  }
  problems.push(...checkSizeTable('standardDeduction', ruleSet.standardDeduction, STANDARD_DEDUCTION_SIZES));
  if (!Number.isInteger(ruleSet.standardDeduction?.sixOrMoreMembers)) problems.push('standardDeduction.sixOrMoreMembers is missing');
  return problems;
}

export function validateRuleSet(ruleSet) {
  const problems = [];
  if (typeof ruleSet.id !== 'string' || ruleSet.id === '') problems.push('id is missing');
  if (!Array.isArray(ruleSet.stateCodes)
    || ruleSet.stateCodes.length === 0
    || ruleSet.stateCodes.some((code) => typeof code !== 'string' || !/^[A-Z]{2}$/.test(code))
    || new Set(ruleSet.stateCodes).size !== ruleSet.stateCodes.length) {
    problems.push('stateCodes must list unique two-letter jurisdiction codes');
  }
  problems.push(...checkEffectiveDates(ruleSet), ...checkTables(ruleSet));
  for (const name of REQUIRED_NUMBERS) {
    if (typeof ruleSet[name] !== 'number') problems.push(`${name} is missing`);
  }
  if (!ruleSet.citations || typeof ruleSet.citations !== 'object') problems.push('citations are missing');
  if (!Array.isArray(ruleSet.sources) || ruleSet.sources.length === 0) problems.push('sources are missing');
  return problems;
}

export function loadRuleSets(directory) {
  const ruleSets = [];
  for (const name of readdirSync(directory).filter((file) => file.endsWith('.json')).sort()) {
    const ruleSet = JSON.parse(readFileSync(join(directory, name), 'utf8'));
    const problems = validateRuleSet(ruleSet);
    if (problems.length > 0) throw new Error(`Rule file ${name} is invalid: ${problems.join('; ')}`);
    ruleSets.push(ruleSet);
  }
  return ruleSets;
}

// Returns the rule set whose effective dates contain the date (YYYY-MM-DD), or null.
export function findRuleSet(ruleSets, program, date) {
  return (
    ruleSets.find((ruleSet) => sameCode(ruleSet.program, program)
      && ruleSet.effective.from <= date && date <= ruleSet.effective.to) ??
    null
  );
}
