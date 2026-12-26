import { isDeepStrictEqual } from 'node:util';
import { ruleCode } from './errors.js';

/**
 * Shared figures that this app will not answer with, because each is wrong for some people.
 * An entry is { id, program, jurisdiction, value, reason, source: { citation, url } }.
 * The rules repository owns the fix. A hold matches the wrong value only, so a corrected release answers again without
 * a change here. The test for this file then fails, as the sign to remove the hold.
 * `field` names the wrong entry in a table of figures. `from` is the first day the figure is wrong.
 * `place` is a jurisdiction that a wider rule answers wrongly for. The rule still answers everywhere else.
 */
export const RULE_HOLDS = Object.freeze([
  { id: 'immigration.tanf.status-answer', program: 'tanf', jurisdiction: 'US', place: 'TX',
    reason: 'Texas has its own answers for this question, and the national one is wrong for some people there. Texas gives TANF to refugees, people granted asylum and similar groups only for the first years after they entered. Staff must use the Texas records, whose ids start with immigration.tanf.status-answer and end in .tx.',
    source: { citation: 'Texas Works Handbook A-342, Chart B', url: 'https://www.hhs.texas.gov/handbooks/texas-works-handbook/a-340-qualified-alien-status-eligibility-charts' } },
]);

export function ruleHold(record, version, { on, places = [], holds = RULE_HOLDS }) {
  return holds.find((hold) => ['id', 'program', 'jurisdiction'].every((key) => ruleCode(hold[key]) === ruleCode(record[key]))
    && (!hold.from || on >= hold.from)
    && (!hold.place || places.some((place) => ruleCode(place) === ruleCode(hold.place)))
    && (hold.value === undefined || isDeepStrictEqual(hold.value, hold.field ? version.value?.[hold.field] : version.value))) ?? null;
}
