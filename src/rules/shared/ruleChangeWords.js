// Plain words for the rule changes page. The rules library names some rules with code words, and its change notes were
// written for the people who keep the library. Agency staff see neither.

import { longDate } from './dates.js';

const PROGRAM_NAMES = new Map(Object.entries({
  snap: 'SNAP', tanf: 'TANF', medicaid: 'Medicaid', chip: 'CHIP', ssi: 'SSI', wic: 'WIC', liheap: 'LIHEAP',
  'policy-parameters': 'Income tax and shared figures', 'policy-snapshot': 'Several programs', 'cross-program-enrollment': 'Several programs',
  'regulatory-constants': 'Several programs', 'all-programs-receiving-fti': 'Programs that receive federal tax information',
  'child-care-assistance-ccdf': 'Child care assistance (CCDF)', 'foster-care-and-adoption-assistance-iv-e': 'Foster care and adoption assistance (Title IV-E)',
  'child-support-iv-d': 'Child support (Title IV-D)', 'social-security-oasdi-and-ssdi': 'Social Security', 'snap-qc': 'SNAP quality control',
  'summer-ebt': 'Summer EBT', 'aca-marketplace': 'Marketplace health coverage', 'aca-premium-tax-credit': 'Premium Tax Credit',
  'section-8-housing-choice-voucher': 'Housing Choice Voucher (Section 8)', 'part-d-low-income-subsidy': 'Medicare Part D Extra Help',
  'hud-rental-assistance-all-programs-shared-income-rent-and-eligibility-rules': 'HUD rental assistance',
  'hud-homeless-assistance-and-home-mckinney-vento-esg-coc-home': 'HUD homeless assistance',
  'hud-housing-choice-voucher': 'Housing Choice Voucher (Section 8)', 'hud-public-housing': 'Public housing',
  'hud-project-based-section-8-section-202-and-section-811': 'Project-based Section 8, Section 202 and Section 811',
  'federal-poverty-guidelines-used-by-medicaid-chip-msp-lis-marketplace': 'Federal poverty guidelines',
  'earned-income-tax-credit': 'Earned Income Tax Credit', 'child-tax-credit': 'Child Tax Credit',
  'child-tax-credit-and-credit-for-other-dependents': 'Child Tax Credit',
  'american-opportunity-tax-credit': 'American Opportunity Tax Credit', 'lifetime-learning-credit': 'Lifetime Learning Credit',
  'child-and-dependent-care-credit': 'Child and Dependent Care Credit', 'medicare-savings-programs': 'Medicare Savings Programs',
  'national-school-lunch-program': 'National School Lunch Program', 'school-breakfast-program': 'School Breakfast Program',
  'summer-food-service-program': 'Summer Food Service Program', 'special-milk-program': 'Special Milk Program',
  'child-and-adult-care-food-program': 'Child and Adult Care Food Program', 'head-start-and-early-head-start': 'Head Start and Early Head Start',
  'weatherization-assistance-program': 'Weatherization Assistance Program', 'basic-health-program': 'Basic Health Program',
  'community-eligibility-provision': 'Community Eligibility Provision', 'volunteer-income-tax-assistance': 'Volunteer Income Tax Assistance (VITA)',
  'tax-pa40': 'Pennsylvania income tax', 'eitc-ctc-aotc-adoption-credit': 'Tax credits', 'tax-credits-vita': 'Tax credits',
  'refundable-tax-credits-qualified-alien-proposed-rule': 'Tax credits', 'saver-s-credit': 'Saver’s Credit',
  'saver-s-credit-and-saver-s-match': 'Saver’s Credit and Saver’s Match', 'medicaid-tanf-snap': 'Medicaid, TANF and SNAP',
  'chicago-citykey': 'Chicago CityKey', 'peco-matching-energy-assistance-fund': 'PECO Matching Energy Assistance Fund', 'philadelphia-splash-utility-assistance': 'Philadelphia SPLASH utility assistance',
  'philadelphia-city-id': 'Philadelphia City ID', csfp: 'Commodity Supplemental Food Program', tefap: 'The Emergency Food Assistance Program',
  fdpir: 'Food Distribution Program on Indian Reservations', sfmnp: 'Senior Farmers’ Market Nutrition Program',
  ship: 'State Health Insurance Assistance Program', pace: 'PACE and PACENET', ptrr: 'Property Tax/Rent Rebate',
  spbp: 'Special Pharmaceutical Benefits Program', crdp: 'Chronic Renal Disease Program', notices: 'Notices',
  'title-iv-hea-student-aid': 'Federal student aid', 'idea-part-c-early-intervention': 'Early intervention (IDEA Part C)',
  'fema-individuals-and-households-program': 'FEMA Individuals and Households Program',
}));
const PROPER = new Set(['philadelphia', 'chicago', 'colorado', 'maryland', 'pennsylvania', 'social', 'security', 'american', 'opportunity', 'medicare', 'medicaid']);
const capital = (text) => text.charAt(0).toUpperCase() + text.slice(1);
/** The dollar figures that the library holds as plain numbers. Each was read against its source, so no unit is guessed. */
const DOLLAR_RECORDS = /^workbook\.constants\.(?:eitc-ty\d{4}-(?:income|investment)-limit|fpl-(?:cy)?\d{4}-(?:additional-person|annual-single|annual-per-person|monthly-additional-person)|snap-resource-limit-elderly-disabled|sebt-benefit-per-child-monthly)\.us$/;

/** The name staff know a program by. A program without its own entry gets its library code in ordinary words. */
export function programDisplayName(code) {
  const known = PROGRAM_NAMES.get(code);
  if (known) return known;
  return capital(String(code).split('-').map((word) => (PROPER.has(word) ? capital(word)
    : /^(hud|hhs|ai|snap|tanf)$/.test(word) ? word.toUpperCase() : word)).join(' '));
}

const WORDS = new Map(Object.entries({
  hh: 'household', fpl: 'federal poverty level', fpg: 'federal poverty guidelines', bbce: 'broad-based categorical eligibility',
  hcsua: 'heating and cooling allowance', sua: 'standard utility allowance', lua: 'limited utility allowance', eid: 'earned income disregard',
  qc: 'QC', magi: 'MAGI', eitc: 'EITC', ctc: 'Child Tax Credit', actc: 'Additional Child Tax Credit', aoc: 'American Opportunity Tax Credit',
  llc: 'Lifetime Learning Credit', cdcc: 'Child and Dependent Care Credit', smi: 'state median income', ami: 'area median income', snap: 'SNAP', tanf: 'TANF',
  chip: 'CHIP', wic: 'WIC', ssi: 'SSI', ccdf: 'CCDF', liheap: 'LIHEAP', medicaid: 'Medicaid', abawd: 'ABAWD', mfj: 'married filing jointly',
  hoh: 'head of household', max: 'maximum', min: 'minimum', pct: 'percent', gte: 'at least', lte: 'at most', gt: 'more than', lt: 'less than',
  eq: 'equals', bps: '', cents: '', cent: '', default: '', phl: 'Philadelphia', fed: 'federal', ui: 'unemployment insurance', nyc: 'New York City', ty: 'tax year', us: '',
  addl: 'additional', std: 'standard', elig: 'eligibility', usd: '', loop: 'LOOP', bsrp: 'Basic Systems Repair', ccap: 'child care',
}));
const wordsOf = (code) => code.replace(/([a-z\d])([A-Z])/g, '$1 $2').split(/[\s_.]+/)
  .map((word) => (WORDS.has(word.toLowerCase()) ? WORDS.get(word.toLowerCase()) : /^[A-Z][a-z]|^[A-Z]{2,}$/.test(word) && !code.includes('_') && word !== code
    ? word.toLowerCase() : word.toLowerCase())).filter(Boolean).join(' ');
const CODE_WORD = /[A-Za-z][A-Za-z\d]*(?:[_.][A-Za-z\d]+)+|\b[a-z]+(?:[A-Z][a-z\d]*)+(?:_[a-z]+)?\b/g;

const FILERS = new Map([['mfj', 'married filing jointly'], ['hoh', 'head of household'], ['single', 'single filer'], ['other', 'other filers']]);
/** The short code in brackets after some titles, such as "mfj:b2" or "band:17500_to_20000". */
function plainQualifier(code) {
  const thousands = (digits) => Number(digits).toLocaleString('en-US');
  const parts = [];
  const tokens = code.split(':');
  for (let index = 0; index < tokens.length; index++) {
    const token = tokens[index];
    if (token === 'children' && /^\d$/.test(tokens[index + 1] ?? '')) {
      const count = Number(tokens[++index]);
      parts.push(count === 0 ? 'no children' : count === 1 ? '1 child' : `${count} children`);
    } else if (token === 'band') continue;
    else if (FILERS.has(token)) parts.push(FILERS.get(token));
    else if (/^b\d$/.test(token)) parts.push(`bracket ${token.slice(1)}`);
    else if (/^t\d[ _]\d+$/.test(token)) parts.push(`from ${thousands(token.split(/[ _]/)[1])}`);
    else if (/^\d+_to[_ ]\d+$/.test(token)) parts.push(token.split(/_to[_ ]/).map(thousands).join(' to '));
    else if (/^\d+_plus$/.test(token)) parts.push(`${thousands(token.split('_')[0])} and over`);
    else if (/^under[_ ]\d+$/.test(token)) parts.push(`under ${thousands(token.split(/[_ ]/)[1])}`);
    else parts.push(wordsOf(token));
  }
  return parts.join(', ');
}

// Tax table titles that only a tax programmer would follow.
const PLAINER = [
  [/^Federal tax bracket upper \((.+), bracket (\d)\)$/i, 'Top of tax bracket $2, $1'],
  [/^EITC completed phaseout \(credit ends\)/i, 'Income where the EITC ends'],
  [/^EITC completed phaseout\b/i, 'Income where the EITC ends'],
  [/^EITC phase ?out (?:start|begins),?/i, 'Income where the EITC starts to shrink,'],
  [/^LIS\b/, 'Extra Help'],
  [/^CTC (?=Child Tax Credit)/, ''],
  [/\bEligible Determination Gate\b/, 'eligibility'],
  [/\bTY(\d{4}) to TY(\d{4})\b/, 'tax years $1 to $2'],
  [/\bTY(\d{4})\b/g, 'tax year $1'],
  [/^(Federal Child Tax Credit) Parameters\b/, '$1 amounts'],
  [/^Tax vita 004$/i, 'VITA certification rule 4'],
  [/^Tax vita 005$/i, 'VITA certification rule 5'],
  [/^Current fiscal year$/i, 'Current federal fiscal year'],
  [/^Sebt benefit\b/i, 'Summer EBT benefit'],
];

/** Turns a library title into words. `jurisdiction` is dropped from the front because it has its own column. */
export function plainRuleTitle(title, jurisdiction) {
  let text = String(title).replace(/^(?:Retired|\[[^\]]*\]):?\s*/i, '');
  if (jurisdiction && text.startsWith(`${jurisdiction} `)) text = text.slice(jurisdiction.length + 1);
  text = text.replace(/\s*\(default\)/gi, '').replace(/\(?\bhh_size:\s*(\d+)\)?/g, 'for a household of $1')
    .replace(/\s*\((?:verified|not verified)\)/gi, '');
  // "MEDICAID medicaid.children_income_limit" names the program twice, so only the last part is kept.
  text = text.replace(/^[A-Z][A-Z\d_]* (?=[a-z]+[_.])/, '').replace(/\b[a-z]+\.(?=[a-z]+_)/g, '');
  text = text.replace(/\(([a-z\d]+(?:[:_ ][a-z\d_]+)*)\)/g, (_match, code) => `(${plainQualifier(code)})`);
  text = text.replace(CODE_WORD, (code) => (/^(?:[a-z]\.){2,}|\.(?:gov|org|com)|^U\.S/i.test(code) ? code : wordsOf(code)));
  text = text.replace(/\b(gte|lte)\b/g, (word) => WORDS.get(word)).replace(/\bhas (?=broad-based)/, '')
    .replace(/\s+([,.;:)])/g, '$1').replace(/\s{2,}/g, ' ').trim().replace(/[:,;]$/, '');
  text = text.replace(/\b(?:ssi|snap|tanf|wic|eitc|liheap|ccdf|abawd|magi|chip)\b/g, (word) => WORDS.get(word));
  for (const [pattern, words] of PLAINER) text = text.replace(pattern, words);
  return capital(text.replace(/^Tax (?=Child Tax Credit|EITC)/i, ''));
}

const dollars = (cents) => {
  const amount = cents / 100;
  // A mileage rate can hold half a cent, so a third decimal is kept when there is one.
  return `$${amount.toLocaleString('en-US', Number.isInteger(amount) ? {} : { minimumFractionDigits: 2, maximumFractionDigits: 3 })}`;
};
const PERIODS = new Map([['month', ' a month'], ['year', ' a year'], ['week', ' a week'], ['day', ' a day'], ['hour', ' an hour']]);
const shorten = (text, limit = 220) => (text.length <= limit ? text : `${text.slice(0, text.lastIndexOf(' ', limit)).replace(/[,;:.]$/, '')} …`);
const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** One figure the way a person says it, or null when it has no short form. */
export function plainFigure(value, { unit = '', period = '', key = '', id = '', inTable = false } = {}) {
  if (value === null || value === undefined) return 'not listed';
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (typeof value === 'number') {
    if (!inTable && DOLLAR_RECORDS.test(id)) return `${dollars(value * 100)}${PERIODS.get(period) ?? ''}`;
    if (unit === 'cents' || /cents/.test(key)) return `${dollars(value)}${PERIODS.get(period) ?? ''}`;
    if (/bps/.test(key) || /_bps\b/.test(unit)) return `${(value / 100).toLocaleString('en-US')}%`;
    if (unit === 'percent' || /percent|pct/.test(key)) return `${value.toLocaleString('en-US')}%`;
    if (unit === 'days' || unit === 'months') return `${value.toLocaleString('en-US')} ${value === 1 ? unit.slice(0, -1) : unit}`;
    if (/year|as_of/.test(key)) return String(value);
    // A large number with no unit could be dollars or cents. Saying that it changed is right; guessing a unit is not.
    return inTable && Math.abs(value) >= 1000 ? null : value.toLocaleString('en-US');
  }
  if (typeof value === 'string' && /^\d+(?:\.\d+)?$/.test(value) && /percent|pct/.test(key)) return `${value}%`;
  if (typeof value === 'string') return DATE.test(value) ? longDate(value) : shorten(value.replaceAll('_', ' '));
  return null;
}

const fieldName = (path) => {
  const words = path.map((part) => (/^\d+$/.test(part) ? part : wordsOf(part))).filter(Boolean);
  return capital(words.join(', '));
};

/** The entries that differ between two tables of figures, as { field, before, after } in words. */
export function changedEntries(before, after, record) {
  const text = `${record.statement ?? ''} ${(record.versions ?? []).map((version) => version.notes ?? '').join(' ')}`;
  const unit = record.unit !== 'json' ? record.unit : /\bin (?:whole )?cents\b/i.test(text) ? 'cents' : '';
  // "Percent of the poverty guideline" in the title gives the unit of every plain number in the table but ages and counts.
  // A title such as "50 percent of area median income" does not: those tables hold money.
  const percents = record.unit === 'json' && !unit && /\(percent of the (?:federal )?poverty/i.test(record.title ?? '');
  // A tax table holds its amounts in cents and its rates in percent, such as 4.25.
  const rates = record.unit === 'json' && /\btax rates\b/i.test(record.title ?? '');
  const unitFor = (path) => (rates || /^rate$/i.test(path.at(-1)) ? 'percent' : percents && !/age|year|month|size|people/.test(path.join('.')) ? 'percent' : unit);
  const leaves = (value, path = [], found = new Map()) => {
    if (value && typeof value === 'object') {
      for (const [key, child] of Object.entries(value)) {
        // The library's own list of what its keepers did not find is not a figure.
        if (!/^(?:not_found|as_of)$/.test(key)) leaves(child, [...path, Array.isArray(value) ? String(Number(key) + 1) : key], found);
      }
    }
    else found.set(JSON.stringify(path), { path, value });
    return found;
  };
  const old = leaves(before);
  const next = leaves(after);
  return [...new Set([...old.keys(), ...next.keys()])].filter((key) => old.get(key)?.value !== next.get(key)?.value)
    .map((key) => {
      const { path } = next.get(key) ?? old.get(key);
      const words = (entry) => plainFigure(entry?.value, { unit: unitFor(path), key: path.join('.'), inTable: true });
      return { field: fieldName(path), before: words(old.get(key)), after: words(next.get(key)) };
    });
}

// Notes about who asked for a change, which tool needed it or where a record was copied from say nothing to agency staff.
const LIBRARY_ONLY = /\b(?:Graham|Claude|Navigator|JAWN|Nash0984|[Tt]he website|screening tool|partner portal|owner(?:'s|’s)? (?:tools|request)|shared rules?|rules (?:library|repository)|the repository|this repository|repo|session|imported|import|first version|new (?:rule|table|record)|engine|seed\w*|loaded-rules|commit|placeholder|workbook|the screener|snake_case|JSON|this same id|twin|found while fixing|can be dropped|this constant|dates have an answer)\b/i;
const CODE_IN_TEXT = /[a-z][a-z\d]*(?:[-_][a-z\d]+)*\.[a-z][a-z\d-]*(?:[-_.][a-z\d-]+)+|\b[a-z]+_[a-z_]+\b|\b[a-z]+[A-Z][a-zA-Z]+\(/;
// A full stop ends a sentence only before a space and a capital, and never after a short form such as "Sec." or "U.S."
const SENTENCE_END = /(?<!\b(?:No|Nos|Sec|Secs|Rev|Proc|Pub|Stat|Art|vol|Dec|Nov|Oct|Sept|Aug|Jan|Feb|Mar|Apr|Inc|vs?|St|e\.g|i\.e|[A-Z]))\.\s+(?=["“(]?[A-Z\d$])/;

/** The reason a rule changed, in the library's own sentences, without the ones written for its keepers. Null when none is left. */
export function plainReason(reason) {
  const kept = [];
  let dropped = false;
  for (const part of String(reason ?? '').split(SENTENCE_END)) {
    const text = part.trim().replace(/\.$/, '');
    // "It" and "They" point back at the sentence before, so they go with it.
    dropped = !text || LIBRARY_ONLY.test(text) || CODE_IN_TEXT.test(text) || dropped && /^(?:It|They|These|Each part|So)\b/.test(text);
    if (!dropped) kept.push(`${capital(text)}.`.replace(/\b(the|most|and the) stored\b/gi, '$1 earlier'));
  }
  // A long note stops after a whole sentence, never in the middle of one.
  let told = kept.shift() ?? null;
  while (told && kept.length && told.length + kept[0].length < 320) told += ` ${kept.shift()}`;
  return told && shorten(told, 420);
}
