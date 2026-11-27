// The tools of the cited-rules MCP server. Every answer comes from the rule files in rules/.
// A figure with no citation in the file is refused with "I cannot confirm that".
import { calculateSnapBenefit, valueForSize, standardDeductionForSize } from '../calculation/calculateSnapBenefit.js';
import { findRuleSet } from '../calculation/snapRules.js';
import { checkMedicaidCommunityEngagement, MedicaidInputError } from '../calculation/checkMedicaidCommunityEngagement.js';

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const BOOLEAN_FACTS = ['hasElderlyOrDisabledMember', 'categoricallyEligible', 'initialMonth'];
const MONEY_FACTS = ['earnedIncome', 'unearnedIncome', 'dependentCare', 'medicalExpenses', 'shelterCosts'];
const ABAWD_TOPICS = ['age', 'dependent_child', 'hours', 'exemptions', 'removed_exemptions'];

class InputError extends Error {}

const fail = (message, extra = {}) => ({ isError: true, text: message, structured: { ruleSetId: null, citations: [], error: message, ...extra } });

function checkKeys(args, allowed) {
  for (const key of Object.keys(args)) {
    if (!allowed.includes(key)) throw new InputError(`Unknown input "${key}". Allowed inputs: ${allowed.join(', ')}.`);
  }
}

function asObject(args) {
  if (args === undefined || args === null) return {};
  if (typeof args !== 'object' || Array.isArray(args)) throw new InputError('arguments must be an object.');
  return args;
}

// Reads one named argument without indexing by a variable key.
const field = (args, name) => Object.entries(args).find(([key]) => key === name)?.[1];

function whole(args, name, low, high, fallback) {
  const given = field(args, name);
  const value = given === undefined ? fallback : given;
  if (value === undefined) throw new InputError(`${name} is required.`);
  if (!Number.isSafeInteger(value) || value < low || value > high) {
    throw new InputError(`${name} must be a whole number from ${low} to ${high}.`);
  }
  return value;
}

function flag(args, name, fallback) {
  const given = field(args, name);
  const value = given === undefined ? fallback : given;
  if (typeof value !== 'boolean') throw new InputError(`${name} must be true or false.`);
  return value;
}

function isRealDate(text) {
  const [y, m, d] = text.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
}

function dateInput(args, clock) {
  if (args.date === undefined) {
    const now = clock();
    const pad = (n) => String(n).padStart(2, '0');
    return { date: `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`, defaulted: true };
  }
  if (typeof args.date !== 'string' || !DATE_PATTERN.test(args.date) || !isRealDate(args.date)) {
    throw new InputError('date must be a real calendar date written YYYY-MM-DD.');
  }
  return { date: args.date, defaulted: false };
}

function ruleSetFor(context, date) {
  return findRuleSet(context.snapRuleSets, 'SNAP', date);
}

const noRuleSet = (date) => fail(`I cannot confirm that: no rule set covers this date (${date}).`, { date });

function snapLimits(rawArgs, context) {
  const args = asObject(rawArgs);
  checkKeys(args, ['householdSize', 'date']);
  const size = whole(args, 'householdSize', 1, Number.MAX_SAFE_INTEGER);
  const { date, defaulted } = dateInput(args, context.clock);
  const rules = ruleSetFor(context, date);
  if (!rules) return noRuleSet(date);
  const cite = rules.citations;
  const figures = {
    grossMonthlyIncomeLimit: valueForSize(rules.grossMonthlyIncomeLimit, size),
    netMonthlyIncomeLimit: valueForSize(rules.netMonthlyIncomeLimit, size),
    maximumAllotment: valueForSize(rules.maximumAllotment, size),
    standardDeduction: standardDeductionForSize(rules, size),
  };
  const citations = [
    { item: 'grossMonthlyIncomeLimit', citation: cite.grossLimit },
    { item: 'netMonthlyIncomeLimit', citation: cite.netLimit },
    { item: 'maximumAllotment', citation: cite.maximumAllotment },
    { item: 'standardDeduction', citation: cite.standardDeduction },
  ];
  const text = [
    `SNAP limits for ${size} ${size === 1 ? 'person' : 'people'} on ${date}${defaulted ? ' (today)' : ''}, rule set ${rules.id}:`,
    `- Gross monthly income limit: $${figures.grossMonthlyIncomeLimit} (${cite.grossLimit})`,
    `- Net monthly income limit: $${figures.netMonthlyIncomeLimit} (${cite.netLimit})`,
    `- Maximum monthly allotment: $${figures.maximumAllotment} (${cite.maximumAllotment})`,
    `- Standard deduction: $${figures.standardDeduction} (${cite.standardDeduction})`,
    `Effective ${rules.effective.from} to ${rules.effective.to}. Area: ${rules.area}.`,
  ].join('\n');
  return { text, structured: { ruleSetId: rules.id, date, householdSize: size, effective: rules.effective, area: rules.area, ...figures, citations } };
}

function snapBenefit(rawArgs, context) {
  const args = asObject(rawArgs);
  checkKeys(args, ['householdSize', 'date', ...MONEY_FACTS, ...BOOLEAN_FACTS]);
  const facts = {
    householdSize: whole(args, 'householdSize', 1, Number.MAX_SAFE_INTEGER),
    ...Object.fromEntries(MONEY_FACTS.map((name) => [name, whole(args, name, 0, Number.MAX_SAFE_INTEGER, 0)])),
    ...Object.fromEntries(BOOLEAN_FACTS.map((name) => [name, flag(args, name, false)])),
  };
  const { date, defaulted } = dateInput(args, context.clock);
  const rules = ruleSetFor(context, date);
  if (!rules) return noRuleSet(date);
  const result = calculateSnapBenefit(facts, rules);
  const assumptions = Object.entries(facts)
    .filter(([name]) => name !== 'householdSize' && field(args, name) === undefined)
    .map(([name, value]) => `${name} not given, used ${value}`);
  const citations = [...new Set(result.steps.map((step) => step.cite))].map((citation) => ({ citation, steps: result.steps.filter((step) => step.cite === citation).map((step) => step.number) }));
  const lines = result.steps.map((step) => `${step.number}. ${step.title} ${step.calculation} = ${step.result} [${step.cite}] Rule: ${step.rule}`);
  const text = [
    `Monthly SNAP benefit: $${result.benefit} (${result.outcome}) on ${date}${defaulted ? ' (today)' : ''}, rule set ${rules.id}.`,
    result.reason ? `Reason: ${result.reason}` : '',
    ...lines,
    assumptions.length > 0 ? `Assumptions: ${assumptions.join('; ')}.` : '',
  ].filter(Boolean).join('\n');
  return { text, structured: { ruleSetId: rules.id, date, facts, assumptions, outcome: result.outcome, reason: result.reason, eligible: result.eligible, benefit: result.benefit, grossIncome: result.grossIncome, netIncome: result.netIncome, householdShare: result.householdShare, steps: result.steps, citations } };
}

function citedEntry(entry) {
  return { code: entry.code, label: entry.label, partnerTypes: entry.partnerTypes, citation: entry.citation, verified: entry.verified === true };
}

const verifiedText = (entry) => (entry.verified ? 'citation verified' : 'citation not yet verified');
const entryLine = (entry) => `- ${entry.code}: ${entry.label} (${entry.citation}, ${verifiedText(entry)})`;

function abawdRules(rawArgs, context) {
  const args = asObject(rawArgs);
  checkKeys(args, ['topic']);
  if (args.topic !== undefined && !ABAWD_TOPICS.includes(args.topic)) {
    throw new InputError(`topic must be one of: ${ABAWD_TOPICS.join(', ')}.`);
  }
  const rules = context.abawdRules;
  const topic = args.topic;
  const want = (name) => topic === undefined || topic === name;
  const uncited = [];
  const figureEntries = [];
  const structured = { ruleSetId: rules.id, effective: rules.effective, sources: rules.sources, citations: [], uncited, figures: {} };
  const lines = [`ABAWD time-limit rules, rule set ${rules.id}, effective from ${rules.effective.from}.`];
  // A figure with no citation in the rule file is refused. A cited figure is shown with its verified flag.
  const addFigure = (key, text, value) => {
    const entry = Object.entries(rules.citations ?? {}).find(([name]) => name === key)?.[1];
    if (!entry?.citation) {
      uncited.push({ item: key, reason: 'no citation in the rule file' });
      return;
    }
    figureEntries.push([key, { value, citation: entry.citation, verified: entry.verified === true }]);
    structured.citations.push({ item: key, citation: entry.citation, verified: entry.verified === true });
    lines.push(`${text} (${entry.citation}, ${verifiedText(entry)}).`);
  };
  const addCitations = (key, entries) => {
    structured.citations.push(...entries.map((entry) => ({ item: `${key}.${entry.code}`, citation: entry.citation, verified: entry.verified === true })));
  };
  if (want('age')) {
    addFigure('ageRange', `Age band in this file: ${rules.ageRange.min} through ${rules.ageRange.max}`, rules.ageRange);
    if (rules.citations?.ageRange?.verified !== true) lines.push(`Open question: ${rules.verification?.openItems?.[0] ?? 'see the rule file'}`);
  }
  if (want('dependent_child')) {
    const child = rules.exemptions.find((entry) => entry.code === 'child_under_14');
    structured.dependentChild = { underAge: rules.dependentChildUnderAge, ...citedEntry(child) };
    structured.citations.push({ item: 'dependentChild', citation: child.citation, verified: child.verified === true });
    lines.push(`Dependent child: a person responsible for a child under ${rules.dependentChildUnderAge} is exempt (${child.citation}, ${verifiedText(child)}).`);
  }
  if (want('hours')) {
    addFigure('monthlyHoursRequired', `Required hours: ${rules.monthlyHoursRequired} a month`, rules.monthlyHoursRequired);
    structured.hourActivities = rules.hourActivities.map(citedEntry);
    addCitations('hourActivities', rules.hourActivities);
    lines.push('Activities that count toward the monthly hours:', ...rules.hourActivities.map(entryLine));
  }
  if (topic === undefined) {
    addFigure('countableMonthsAllowed', `Countable months allowed: ${rules.countableMonthsAllowed}`, rules.countableMonthsAllowed);
    addFigure('periodMonths', `Period: ${rules.periodMonths} months`, rules.periodMonths);
  }
  if (want('exemptions')) {
    structured.exemptions = rules.exemptions.map(citedEntry);
    addCitations('exemptions', rules.exemptions);
    lines.push('Exemptions:', ...rules.exemptions.map(entryLine));
  }
  if (want('removed_exemptions')) {
    structured.removedExemptions = rules.removedExemptions.map((entry) => ({ code: entry.code, label: entry.label, removedBy: entry.removedBy, verified: entry.verified === true }));
    structured.citations.push(...rules.removedExemptions.map((entry) => ({ item: `removedExemptions.${entry.code}`, citation: entry.removedBy, verified: entry.verified === true })));
    lines.push('Exemptions removed:', ...rules.removedExemptions.map((entry) => `- ${entry.code}: ${entry.label} (removed by ${entry.removedBy}, ${verifiedText(entry)})`));
  }
  for (const item of uncited) lines.push(`I cannot confirm that: ${item.item} (${item.reason}).`);
  if (structured.citations.some((entry) => entry.verified === false)) lines.push('Note: citation not yet verified for entries marked above. Check them against the statute text before relying on them.');
  structured.figures = Object.fromEntries(figureEntries);
  const answered = structured.citations.length > 0;
  if (!answered) {
    const can = 'dependent_child, hours (qualifying activities), exemptions, removed_exemptions';
    return fail(`I cannot confirm that: the rule file gives no citation for the ${topic} figures. I can answer: ${can}.`, { ruleSetId: rules.id, topic, uncited, canAnswer: can.split(', ') });
  }
  return { text: lines.join('\n'), structured };
}

function listRuleSets(rawArgs, context) {
  checkKeys(asObject(rawArgs), []);
  const snap = context.snapRuleSets.map((rules) => ({ id: rules.id, program: rules.program, area: rules.area, effective: rules.effective, sources: rules.sources }));
  const abawd = { id: context.abawdRules.id, program: context.abawdRules.program, effective: context.abawdRules.effective, sources: context.abawdRules.sources };
  const medicaidRules = context.medicaidCommunityEngagementRules;
  const medicaid = medicaidRules ? [{ id: medicaidRules.id, program: medicaidRules.program, effective: medicaidRules.effective, sources: medicaidRules.sources }] : [];
  const all = [...snap, abawd, ...medicaid];
  const text = ['Rule sets available:', ...all.map((r) => `- ${r.id}: ${r.effective.from} to ${r.effective.to}. Sources: ${r.sources.map((s) => s.title).join('; ')}`)].join('\n');
  return { text, structured: { ruleSetId: null, ruleSets: all, citations: all.flatMap((r) => r.sources.map((s) => ({ ruleSetId: r.id, citation: s.title, url: s.url }))) } };
}

const MONTH_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/;

function monthEntry(raw, rules, index) {
  const entry = asObject(raw);
  checkKeys(entry, ['month', 'hours', 'exemptions']);
  const where = `months[${index}]`;
  if (typeof entry.month !== 'string' || !MONTH_PATTERN.test(entry.month)) throw new InputError(`${where}.month must be a month written YYYY-MM.`);
  const hours = entry.hours === undefined ? 0 : entry.hours;
  if (!Number.isInteger(hours) || hours < 0 || hours > rules.maximumHoursInOneRecord) {
    throw new InputError(`${where}.hours must be a whole number from 0 to ${rules.maximumHoursInOneRecord}.`);
  }
  const codes = entry.exemptions === undefined ? [] : entry.exemptions;
  if (!Array.isArray(codes) || codes.some((code) => typeof code !== 'string')) throw new InputError(`${where}.exemptions must be a list of exemption codes.`);
  const valid = [];
  const removed = [];
  for (const code of codes) {
    const rule = rules.exemptions.find((candidate) => candidate.code === code);
    const gone = rules.removedExemptions.find((candidate) => candidate.code === code);
    if (rule) valid.push(rule);
    else if (gone) removed.push(gone);
    else throw new InputError(`${where}.exemptions has unknown code "${code}". Known codes: ${rules.exemptions.map((candidate) => candidate.code).join(', ')}.`);
  }
  return { month: entry.month, hours, valid, removed };
}

// Month-by-month ABAWD status from hours and exemption codes the caller supplies. Every status carries the rule behind it.
function abawdStatus(rawArgs, context) {
  const args = asObject(rawArgs);
  checkKeys(args, ['months', 'age']);
  const rules = context.abawdRules;
  const hoursCitation = rules.citations?.monthlyHoursRequired;
  if (!hoursCitation?.citation) return fail('I cannot confirm that: the rule file gives no citation for the monthly hours requirement.', { ruleSetId: rules.id });
  if (!Array.isArray(args.months) || args.months.length < 1 || args.months.length > rules.periodMonths) {
    throw new InputError(`months must list 1 to ${rules.periodMonths} months.`);
  }
  const age = args.age === undefined ? null : whole(args, 'age', 0, 120);
  const entries = args.months.map((raw, index) => monthEntry(raw, rules, index));
  const seen = new Set();
  for (const entry of entries) {
    if (seen.has(entry.month)) throw new InputError(`The month ${entry.month} appears twice.`);
    seen.add(entry.month);
  }
  entries.sort((a, b) => (a.month < b.month ? -1 : 1));

  const ageCitation = rules.citations?.ageRange;
  const outsideAge = age !== null && (age < rules.ageRange.min || age > rules.ageRange.max);
  const citations = new Map();
  const cite = (item, citation, verified) => citations.set(`${item}|${citation}`, { item, citation, verified: verified === true });
  const months = entries.map((entry) => {
    const base = { month: entry.month, hours: entry.hours };
    const ignoredRemoved = entry.removed.map((gone) => ({ code: gone.code, removedBy: gone.removedBy }));
    for (const gone of entry.removed) cite(`removedExemptions.${gone.code}`, gone.removedBy, gone.verified);
    if (outsideAge) {
      cite('ageRange', ageCitation?.citation ?? 'none', ageCitation?.verified);
      return { ...base, status: 'not_subject', reason: `Age ${age} is outside the ${rules.ageRange.min} to ${rules.ageRange.max} band.`, ignoredRemoved };
    }
    if (entry.valid.length > 0) {
      for (const rule of entry.valid) cite(`exemptions.${rule.code}`, rule.citation, rule.verified);
      return { ...base, status: 'exempt', exemptions: entry.valid.map((rule) => ({ code: rule.code, citation: rule.citation, verified: rule.verified === true })), ignoredRemoved };
    }
    cite('monthlyHoursRequired', hoursCitation.citation, hoursCitation.verified);
    return { ...base, status: entry.hours >= rules.monthlyHoursRequired ? 'met' : 'short', hoursRequired: rules.monthlyHoursRequired, ignoredRemoved };
  });
  const shortMonths = months.filter((item) => item.status === 'short').length;
  const notes = ['A short month counts toward the time limit only if the person received SNAP that month. The state decides that from the case file.'];
  if (age !== null && age === rules.ageRange.max + 1) notes.push(`Age ${age} is a rule-file open question: ${rules.verification?.openItems?.[0] ?? 'see the rule file'}`);
  if (months.some((item) => item.ignoredRemoved.length > 0)) notes.push('Removed exemptions were ignored. They no longer exempt anyone after Pub. L. 119-21.');
  const list = [...citations.values()];
  if (list.some((entry) => entry.verified === false)) notes.push('Citation not yet verified for entries marked in the citations list. Check them against the statute text before relying on them.');
  const label = { met: 'met the hours', short: 'short of the hours', exempt: 'exempt', not_subject: 'not subject to the time limit' };
  const text = [
    `ABAWD status for ${months.length} ${months.length === 1 ? 'month' : 'months'}, rule set ${rules.id}:`,
    ...months.map((item) => {
      const why = item.status === 'exempt' ? item.exemptions.map((x) => `${x.code} [${x.citation}]`).join('; ') : item.status === 'not_subject' ? item.reason : `${item.hours} of ${rules.monthlyHoursRequired} hours [${hoursCitation.citation}]`;
      return `- ${item.month}: ${label[item.status]} (${why})`;
    }),
    `Short months: ${shortMonths} of ${rules.countableMonthsAllowed} countable months allowed in ${rules.periodMonths} (${rules.citations?.countableMonthsAllowed?.citation ?? 'no citation'}).`,
    ...notes,
  ].join('\n');
  return { text, structured: { ruleSetId: rules.id, age, months, shortMonths, countableMonthsAllowed: rules.countableMonthsAllowed, periodMonths: rules.periodMonths, notes, citations: list } };
}

const MEDICAID_LABEL = {
  met: 'meets the requirement', not_met: 'does not meet the requirement', deemed_met: 'deemed to meet the requirement',
  excluded: 'a specified excluded individual', not_applicable: 'not an applicable individual', not_in_effect: 'the requirement is not yet in effect', unknown: 'unknown',
};

// Medicaid community engagement status. Separate rule file and checker from every SNAP tool.
function medicaidCommunityEngagementStatus(rawArgs, context) {
  const args = asObject(rawArgs);
  checkKeys(args, ['jurisdiction', 'checkType', 'applicationMonth', 'renewalMonth', 'age', 'exclusions', 'deemed',
    'releasedFromPublicInstitutionOn', 'seasonalWorker', 'sixMonthAverageIncomeCents', 'months']);
  const rules = context.medicaidCommunityEngagementRules;
  if (!rules) return fail('I cannot confirm that: no Medicaid community engagement rule file is loaded here.');
  let result;
  try {
    result = checkMedicaidCommunityEngagement(args, rules);
  } catch (error) {
    if (error instanceof MedicaidInputError) throw new InputError(error.message);
    throw error;
  }
  const reasonLines = (result.reasons ?? []).map((reason) => `- ${reason.code}${reason.category ? ` (${reason.category})` : ''} [${reason.citation}]`);
  const monthLines = (result.months ?? []).map((item) => `- ${item.month}: ${MEDICAID_LABEL[item.status]}${item.metBy ? ` by ${item.metBy}` : ''}`
    + `${item.status === 'not_met' ? `, ${item.hours} of 80 hours and $${(item.incomeShortCents / 100).toFixed(2)} under the income test` : ''}`
    + `${item.missing ? `; unknown: ${item.missing.join(', ')}` : ''}${item.citation ? ` [${item.citation}]` : ''}`);
  const holdHarmless = result.holdHarmless
    ? `Hold-harmless through ${result.holdHarmless.through}: ${result.holdHarmless.applies} (election ${result.holdHarmless.elected === null ? `not found in a primary source as of ${result.holdHarmless.asOf}` : result.holdHarmless.elected}) [${result.holdHarmless.citation}]`
    : '';
  const text = [
    `Medicaid community engagement for ${result.jurisdiction}: ${MEDICAID_LABEL[result.status]}, rule set ${result.ruleSetId}.`,
    result.startDate ? `Start date in ${result.jurisdiction}: ${result.startDate} (${result.startDateSource}).` : '',
    ...reasonLines,
    ...monthLines,
    ...(result.notes ?? []),
    holdHarmless,
    'This is not a decision. The agency decides from its own records.',
  ].filter(Boolean).join('\n');
  return { text, structured: result };
}

const READ_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };
const moneyProp = { type: 'integer', minimum: 0, maximum: Number.MAX_SAFE_INTEGER, description: 'Whole dollars per month. Default 0.' };
const MONTH_SCHEMA = '^\\d{4}-(0[1-9]|1[0-2])$';
const dateProp = { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$', description: 'YYYY-MM-DD. Default: today.' };

export const TOOLS = [
  {
    name: 'snap_limits',
    title: 'SNAP income limits and allotment',
    description: 'Gross and net monthly income limits, maximum allotment and standard deduction for a household size on a date, with regulation citations. Says "I cannot confirm that" when no rule set covers the date.',
    inputSchema: { type: 'object', properties: { householdSize: { type: 'integer', minimum: 1 }, date: dateProp }, required: ['householdSize'], additionalProperties: false },
    annotations: READ_ONLY,
    run: snapLimits,
  },
  {
    name: 'snap_benefit',
    title: 'SNAP benefit calculation',
    description: 'Monthly SNAP benefit for household facts, with every calculation step, its rule and its regulation citation. Omitted money facts default to 0 and omitted flags to false; the defaults used are listed in the answer.',
    inputSchema: {
      type: 'object',
      properties: {
        householdSize: { type: 'integer', minimum: 1 },
        date: dateProp,
        earnedIncome: moneyProp,
        unearnedIncome: moneyProp,
        dependentCare: moneyProp,
        medicalExpenses: moneyProp,
        shelterCosts: moneyProp,
        hasElderlyOrDisabledMember: { type: 'boolean', description: 'Default false.' },
        categoricallyEligible: { type: 'boolean', description: 'Default false.' },
        initialMonth: { type: 'boolean', description: 'First month of benefits. Default false.' },
      },
      required: ['householdSize'],
      additionalProperties: false,
    },
    annotations: READ_ONLY,
    run: snapBenefit,
  },
  {
    name: 'abawd_rules',
    title: 'ABAWD time-limit rules',
    description: 'Time-limit rules for able-bodied adults without dependents after Pub. L. 119-21, with each entry citation and its verified flag. Figures with no citation in the rule file are refused.',
    inputSchema: { type: 'object', properties: { topic: { type: 'string', enum: ABAWD_TOPICS } }, additionalProperties: false },
    annotations: READ_ONLY,
    run: abawdRules,
  },
  {
    name: 'abawd_status',
    title: 'ABAWD month-by-month status',
    description: 'For each month the caller lists (hours worked and exemption codes), says whether the person met the 80 hour rule, was exempt, was short, or was outside the age band, with the rule behind each result and its verified flag. It does not decide whether the person received SNAP that month.',
    inputSchema: {
      type: 'object',
      properties: {
        age: { type: 'integer', minimum: 0, maximum: 120, description: 'Optional. Outside 18 to 64 the person is not subject to the time limit.' },
        months: {
          type: 'array',
          minItems: 1,
          maxItems: 36,
          items: {
            type: 'object',
            properties: {
              month: { type: 'string', pattern: '^\\d{4}-(0[1-9]|1[0-2])$', description: 'YYYY-MM.' },
              hours: { type: 'integer', minimum: 0, maximum: 744, description: 'Qualifying hours in the month. Default 0.' },
              exemptions: { type: 'array', items: { type: 'string' }, description: 'Exemption codes that applied in the month. See abawd_rules.' },
            },
            required: ['month'],
            additionalProperties: false,
          },
        },
      },
      required: ['months'],
      additionalProperties: false,
    },
    annotations: READ_ONLY,
    run: abawdStatus,
  },
  {
    name: 'medicaid_community_engagement_status',
    title: 'Medicaid community engagement status',
    description: 'Checks the Medicaid community engagement requirement (SSA 1902(xx); 42 CFR 435.550 to 435.563) for one person in one jurisdiction: 80 hours of work, community service, work program or education, half-time school, or income of at least 80 times the federal minimum wage; exclusions, deemed months, look-back months, jurisdiction start dates and the hold-harmless period. Facts left out are unknown, and a result that depends on them is unknown.',
    inputSchema: {
      type: 'object',
      properties: {
        jurisdiction: { type: 'string', pattern: '^[A-Za-z]{2}$', description: 'Two-letter jurisdiction code, for example MD.' },
        checkType: { type: 'string', enum: ['applicant', 'renewal'] },
        applicationMonth: { type: 'string', pattern: MONTH_SCHEMA, description: 'Applicants: YYYY-MM.' },
        renewalMonth: { type: 'string', pattern: MONTH_SCHEMA, description: 'Renewals: YYYY-MM.' },
        age: { type: 'integer', minimum: 0, maximum: 130, description: 'Leave out when unknown.' },
        exclusions: { type: 'array', items: { type: 'object', properties: { code: { type: 'string' }, category: { type: 'string' } }, required: ['code'], additionalProperties: false } },
        deemed: { type: 'array', items: { type: 'string', enum: ['medicare', 'mandatory_coverage_group'] } },
        releasedFromPublicInstitutionOn: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' },
        seasonalWorker: { type: 'boolean' },
        sixMonthAverageIncomeCents: { type: 'integer', minimum: 0, maximum: 100000000 },
        months: {
          type: 'array',
          maxItems: 36,
          items: {
            type: 'object',
            properties: {
              month: { type: 'string', pattern: MONTH_SCHEMA },
              workHours: { type: 'integer', minimum: 0, maximum: 744 },
              communityServiceHours: { type: 'integer', minimum: 0, maximum: 744 },
              workProgramHours: { type: 'integer', minimum: 0, maximum: 744 },
              educationHours: { type: 'integer', minimum: 0, maximum: 744 },
              halfTimeEducation: { type: 'boolean' },
              monthlyIncomeCents: { type: 'integer', minimum: 0, maximum: 100000000 },
              hardships: { type: 'array', items: { type: 'string' } },
            },
            required: ['month'],
            additionalProperties: false,
          },
        },
      },
      required: ['jurisdiction', 'checkType'],
      additionalProperties: false,
    },
    annotations: READ_ONLY,
    run: medicaidCommunityEngagementStatus,
  },
  {
    name: 'list_rule_sets',
    title: 'Rule sets',
    description: 'Ids, effective dates and sources of every rule set the server reads.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    annotations: READ_ONLY,
    run: listRuleSets,
  },
];

export function callTool(name, args, context) {
  const tool = TOOLS.find((candidate) => candidate.name === name);
  if (!tool) return undefined;
  try {
    return tool.run(args, context);
  } catch (error) {
    if (error instanceof InputError) return fail(`Invalid input: ${error.message}`);
    throw error;
  }
}

export const toolList = () => TOOLS.map((tool) => Object.fromEntries(Object.entries(tool).filter(([key]) => key !== 'run')));
