import { isDeepStrictEqual } from 'node:util';
import { ruleCode } from './errors.js';

/**
 * Shared figures that this app will not answer with, because each is wrong for some people. None is held now.
 * An entry is { id, program, jurisdiction, value, reason, source: { citation, url } }.
 * The rules repository owns the fix. A hold matches the wrong value only, so a corrected release answers again without
 * a change here. The test for this file then fails, as the sign to remove the hold.
 * `field` names the wrong entry in a table of figures. `from` is the first day the figure is wrong.
 */
export const RULE_HOLDS = Object.freeze([]);

export function ruleHold(record, version, on, holds = RULE_HOLDS) {
  return holds.find((hold) => ['id', 'program', 'jurisdiction'].every((key) => ruleCode(hold[key]) === ruleCode(record[key]))
    && (!hold.from || on >= hold.from)
    && isDeepStrictEqual(hold.value, hold.field ? version.value?.[hold.field] : version.value)) ?? null;
}
