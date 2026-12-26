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

const NEVADA = {
  reason: 'This table gives 160% as Nevada’s Medicaid limit for pregnancy, which is out of date. The limit has been 200% since July 1, 2025, and was 185% from January 1, 2024. Staff must use the current limit until the table is corrected.',
  source: { citation: 'CMS approval of Nevada SPA NV-25-0006 (200%, effective July 1, 2025) and NV-23-0030 (185%, effective January 1, 2024)', url: 'https://www.medicaid.gov/medicaid/spa/downloads/NV-25-0006.pdf' },
};

/**
 * Shared figures that this app will not answer with, because each is wrong for some people.
 * The rules repository owns the fix. A hold matches the wrong value only, so a corrected release answers again without
 * a change here. The test for this file then fails, as the sign to remove the hold.
 * `field` names the wrong entry in a table of figures. `from` is the first day the figure is wrong.
 */
export const RULE_HOLDS = Object.freeze([
  { id: 'workbook.chip-income-limit.fpl-pct.ca', program: 'chip', jurisdiction: 'CA', value: 322, ...CALIFORNIA },
  { id: 'register.chip-child-magi-limit-bps.default.ca', program: 'chip', jurisdiction: 'CA', value: 322, ...CALIFORNIA },
  { id: 'register.chip-child-magi-limit-bps.default.nm', program: 'chip', jurisdiction: 'NM', value: 300, ...NEW_MEXICO },
  { id: 'workbook.yaml.medicaid-children-income-limit-fpl-pct.nm', program: 'medicaid', jurisdiction: 'NM', value: 300, ...NEW_MEXICO },
  { id: 'medicaid.magi-income-standards.nv', program: 'medicaid', jurisdiction: 'NV', field: 'medicaid_pregnant_women', value: 160,
    from: '2024-01-01', ...NEVADA },
]);

export function ruleHold(record, version, on, holds = RULE_HOLDS) {
  return holds.find((hold) => ['id', 'program', 'jurisdiction'].every((key) => ruleCode(hold[key]) === ruleCode(record[key]))
    && (!hold.from || on >= hold.from)
    && isDeepStrictEqual(hold.value, hold.field ? version.value?.[hold.field] : version.value)) ?? null;
}
