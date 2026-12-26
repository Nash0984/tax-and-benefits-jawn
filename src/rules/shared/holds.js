import { isDeepStrictEqual } from 'node:util';
import { ruleCode } from './errors.js';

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
  { id: 'medicaid.magi-income-standards.nv', program: 'medicaid', jurisdiction: 'NV', field: 'medicaid_pregnant_women', value: 160,
    from: '2024-01-01', ...NEVADA },
]);

export function ruleHold(record, version, on, holds = RULE_HOLDS) {
  return holds.find((hold) => ['id', 'program', 'jurisdiction'].every((key) => ruleCode(hold[key]) === ruleCode(record[key]))
    && (!hold.from || on >= hold.from)
    && isDeepStrictEqual(hold.value, hold.field ? version.value?.[hold.field] : version.value)) ?? null;
}
