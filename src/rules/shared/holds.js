import { isDeepStrictEqual } from 'node:util';
import { ruleCode } from './errors.js';

const LEVELS = 'https://www.medicaid.gov/medicaid/national-medicaid-chip-program-information/medicaid-childrens-health-insurance-program-basic-health-program-eligibility-levels';

const CALIFORNIA = {
  reason: 'California’s 322% limit covers children up to age 19 in three counties only, and children up to age 2 statewide. Elsewhere the limit is 266%. This figure does not say which one applies, so staff must check the child’s age and county.',
  source: { citation: 'CMS, Medicaid, CHIP and Basic Health Program Eligibility Levels, California and note 6 (261% and 317% before the 5-point disregard in 42 CFR 435.603(d)(4))', url: LEVELS },
};
const NEW_MEXICO = {
  reason: 'New Mexico’s 300% limit covers children under age 6 only. From age 6 through 18 the limit is 240%. This figure does not say which one applies, so staff must check the child’s age.',
  source: { citation: 'CMS, Medicaid, CHIP and Basic Health Program Eligibility Levels, New Mexico (300%, 300% and 240%)', url: LEVELS },
};

/**
 * Shared figures that this app will not answer with, because each is right for some people and wrong for others.
 * The rules repository owns the fix. A hold matches the wrong value only, so a corrected release answers again without
 * a change here. The test for this file then fails, as the sign to remove the hold.
 */
export const RULE_HOLDS = Object.freeze([
  { id: 'workbook.chip-income-limit.fpl-pct.ca', program: 'chip', jurisdiction: 'CA', value: 322, ...CALIFORNIA },
  { id: 'register.chip-child-magi-limit-bps.default.ca', program: 'chip', jurisdiction: 'CA', value: 322, ...CALIFORNIA },
  { id: 'register.chip-child-magi-limit-bps.default.nm', program: 'chip', jurisdiction: 'NM', value: 300, ...NEW_MEXICO },
  { id: 'workbook.yaml.medicaid-children-income-limit-fpl-pct.nm', program: 'medicaid', jurisdiction: 'NM', value: 300, ...NEW_MEXICO },
]);

export function ruleHold(record, version, holds = RULE_HOLDS) {
  return holds.find((hold) => ['id', 'program', 'jurisdiction'].every((key) => ruleCode(hold[key]) === ruleCode(record[key]))
    && isDeepStrictEqual(hold.value, version.value)) ?? null;
}
