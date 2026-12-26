import { isDeepStrictEqual } from 'node:util';
import { ruleCode } from './errors.js';

const REPORT = 'This record says that a drug felony brings no SNAP disqualification.';

/**
 * Shared figures that this app will not answer with, because each is wrong for some people.
 * An entry is { id, program, jurisdiction, value, reason, source: { citation, url } }.
 * The rules repository owns the fix. A hold matches the wrong value only, so a corrected release answers again without
 * a change here. The test for this file then fails, as the sign to remove the hold.
 * `field` names the wrong entry in a table of figures. `from` is the first day the figure is wrong.
 * `place` is a jurisdiction that a wider rule answers wrongly for. The rule still answers everywhere else.
 */
export const RULE_HOLDS = Object.freeze([
  { id: 'snap.state.opt.drug-felony.pa', program: 'snap', jurisdiction: 'PA', value: 'No disqualification',
    reason: `${REPORT} Pennsylvania law sets conditions: the person must meet the court’s terms, take part in any treatment the court ordered, and be tested for drugs. Staff must check those conditions.`,
    source: { citation: '62 P.S. 432.24', url: 'https://codes.findlaw.com/pa/title-62-ps-poor-persons-and-public-welfare/pa-st-sect-62-432-24/' } },
  { id: 'snap.state.opt.drug-felony.md', program: 'snap', jurisdiction: 'MD', value: 'No disqualification',
    reason: `${REPORT} Maryland law sets limits: someone convicted of certain serious drug crimes while getting benefits cannot get SNAP for one year, and is then tested for two years. Staff must check the conviction and its date.`,
    source: { citation: 'Md. Code, Human Services 5-601(c), as amended by 2017 Md. Laws ch. 792', url: 'https://mgaleg.maryland.gov/2017rs/Chapters_noln/CH_792_sb0853t.pdf' } },
  { id: 'immigration.tanf.status-answer', program: 'tanf', jurisdiction: 'US', place: 'TX',
    reason: 'The national answer leaves out Texas’s time limits. Texas gives TANF to refugees, people granted asylum and similar groups for the first five years after they entered. Staff must check the person’s status and entry date.',
    source: { citation: 'Texas Works Handbook A-342, Chart B', url: 'https://www.hhs.texas.gov/handbooks/texas-works-handbook/a-340-qualified-alien-status-eligibility-charts' } },
]);

export function ruleHold(record, version, { on, places = [], holds = RULE_HOLDS }) {
  return holds.find((hold) => ['id', 'program', 'jurisdiction'].every((key) => ruleCode(hold[key]) === ruleCode(record[key]))
    && (!hold.from || on >= hold.from)
    && (!hold.place || places.some((place) => ruleCode(place) === ruleCode(hold.place)))
    && (hold.value === undefined || isDeepStrictEqual(hold.value, hold.field ? version.value?.[hold.field] : version.value))) ?? null;
}
