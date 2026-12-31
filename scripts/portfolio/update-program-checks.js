// Writes new program checks from the shared rules for every check in config/program-check-limits.json that fell behind.
// Run it after loading a shared rules release, or when tests/programCheckLimits.test.js says a check differs:
//   node scripts/portfolio/update-program-checks.js
// It never edits a check that a case may have used. It adds new packages, one for each period with its own limits, and
// takes the old package out of the list of current ones.
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { activeVersions, compareCheck, packagePeriod, ruleKey, sharedLogic, sharedRecordsById } from './compareProgramChecks.js';

const root = fileURLToPath(new URL('../../', import.meta.url));
const readJson = (path) => JSON.parse(readFileSync(join(root, path), 'utf8'));
const digest = (text) => createHash('sha256').update(text).digest('hex');
const writeJson = (path, value) => {
  const text = `${JSON.stringify(value, null, 2)}\n`;
  writeFileSync(join(root, path), text);
  return text;
};
const NO_END = '9999-12-31';
const dayBefore = (date) => new Date(Date.parse(`${date}T00:00:00Z`) - 86400000).toISOString().slice(0, 10);
const longDate = (date) => new Date(`${date}T00:00:00Z`).toLocaleDateString('en-US', { dateStyle: 'long', timeZone: 'UTC' });

const settings = readJson('config/program-check-limits.json');
const manifest = readJson('rules/portfolio/manifest.json');
const sharedManifest = readJson('rules/shared/manifest.json');
const shared = sharedRecordsById(sharedManifest.records.map((entry) => ({ entry, record: readJson(`rules/shared/${entry.path}`) })));

// The app's own fact names, for the shared facts these limits read.
const APP_FACTS = new Map([
  ['gross_monthly_income', 'monthlyGrossIncome'], ['federal_poverty_level', 'federalPovertyLevel'],
  ['smi_monthly', 'stateMedianIncome'], ['stateMedianIncome', 'stateMedianIncome'],
  ['tanf_countable_months', 'tanfCountableMonths'], ['gross_annual_income', 'grossAnnualIncomeCents'],
  ['annual_household_income', 'annualHouseholdIncomeCents'], ['adjusted_gross_income', 'adjustedGrossIncome'],
  ['countable_monthly_income', 'countableMonthlyIncomeCents'],
]);
const write = (tree) => (Array.isArray(tree) ? `(${tree.map(write).join(' ')})` : APP_FACTS.get(tree) ?? tree);

const MEASURES = new Map([
  ['federalPovertyLevel', 'the federal poverty level'], ['stateMedianIncome', 'state median income'], ['ami100PctCents', 'area median income'],
]);
/** The limit in words: 200% of the federal poverty level, $994, 36 months. */
function limitText(logic) {
  const [, operator, amount] = logic.match(/^\(assert \((<=|<) (.+)\)\)$/) ?? [];
  const under = operator === '<' ? 'under ' : '';
  const percent = amount?.match(/^\(\* 100 \w+\) \(\* (\d+) (\w+)\)$/);
  if (percent && MEASURES.has(percent[2])) return `${under}${percent[1]}% of ${MEASURES.get(percent[2])}`;
  const measure = amount?.match(/^\w+ (\w+)$/)?.[1];
  if (MEASURES.has(measure)) return `${under}100% of ${MEASURES.get(measure)}`;
  const [, fact, number] = amount?.match(/^(\w+) (\d+)$/) ?? [];
  if (/Months$/.test(fact)) return `${number} months`;
  if (/Days$/.test(fact)) return `${number} days`;
  if (/Income/.test(fact) && Number(number) % 100 === 0) return `$${(Number(number) / 100).toLocaleString('en-US')}`;
  throw new Error(`No wording for this limit: ${logic}`);
}

const forStart = (value, start) => (value && typeof value === 'object' ? value[start] : value);

function correctedRule(rule, version, source) {
  const { name, citation, notes = {} } = settings.checks[rule.id];
  const start = version.effective.from;
  const z3Logic = `(assert ${write(sharedLogic(version.logic.expr))})`;
  const limit = limitText(z3Logic);
  const limitNotes = Object.fromEntries(['application', 'renewal'].map((kind) => [kind, forStart(notes[kind], start)]).filter(([, text]) => text));
  const period = `It applies from ${longDate(start)}${version.effective.to ? ` through ${longDate(version.effective.to)}` : ''}.`;
  return withKey({
    id: rule.id, ...(rule.tenantId ? { tenantId: rule.tenantId } : {}),
    jurisdictionCode: rule.jurisdictionCode, programCode: rule.programCode,
    ruleName: `${name}: ${limit}`,
    description: [`The limit is ${limit}.`, period, limitNotes.application].filter(Boolean).join(' '),
    eligibilityDomain: rule.eligibilityDomain, ruleType: rule.ruleType, z3Logic, statutoryCitation: citation,
    effectiveDate: start, ...(version.effective.to ? { effectiveThrough: version.effective.to } : {}),
    ...(Object.keys(limitNotes).length ? { limitNotes } : {}),
    source,
  });
}

function staffRule(rule) {
  const { name, citation, reason } = settings.staffOnly[rule.id];
  const { key, sourceExports, z3Logic, ...rest } = rule;
  return withKey({ ...rest, ruleName: name, description: reason, statutoryCitation: citation, staffReviewReason: reason });
}

const withKey = ({ source, ...rule }) => ({ ...rule, key: digest(JSON.stringify([rule, source])).slice(0, 24), source });

function correctedPackages(pkg) {
  const plans = pkg.rules.map((rule) => {
    if (Object.hasOwn(settings.staffOnly, rule.id)) return { rule, versions: null };
    const entry = shared.get(ruleKey(rule.id));
    if (!Object.hasOwn(settings.checks, rule.id) || !entry) return { rule, versions: null };
    return { rule, versions: activeVersions(entry.record).toSorted((a, b) => (a.effective.from < b.effective.from ? -1 : 1)),
      source: { repository: sharedManifest.repository, revision: sharedManifest.revision, path: entry.entry.path, sha256: entry.entry.sha256 } };
  });
  const changing = plans.filter(({ versions }) => versions);
  const others = plans.filter(({ versions }) => !versions).map(({ rule }) => rule);
  const start = [...changing.map(({ versions }) => versions[0].effective.from),
    ...others.map((rule) => rule.effectiveDate).filter(Boolean)].sort().at(-1);
  // Each day a limit changes begins a new package.
  const starts = changing.length ? [...new Set([start, ...changing.flatMap(({ versions }) => versions.map((version) => version.effective.from))])]
    .filter((date) => date >= start).sort() : [null];
  return starts.map((from, index) => {
    const through = starts[index + 1] ? dayBefore(starts[index + 1]) : NO_END;
    const rules = plans.map(({ rule, versions, source }) => {
      if (Object.hasOwn(settings.staffOnly, rule.id)) return staffRule(rule);
      if (!versions) return rule;
      const version = versions.find((item) => item.effective.from <= through && (item.effective.to ?? NO_END) >= from);
      if (!version) throw new Error(`${rule.id} has no shared version on ${from}.`);
      return correctedRule(rule, version, source);
    });
    const body = { programCode: pkg.programCode, jurisdictionCode: pkg.jurisdictionCode, rules };
    const id = `portfolio-${digest(`shared-limits:${JSON.stringify(body)}`).slice(0, 24)}`;
    return { schemaVersion: 'portfolio-rules-v1', id, ...body, provenanceStatus: pkg.provenanceStatus,
      legalCoverage: pkg.legalCoverage };
  });
}

function fellBehind(pkg) {
  const period = packagePeriod(pkg.rules);
  return pkg.rules.some((rule) => {
    if (Object.hasOwn(settings.staffOnly, rule.id)) return !rule.staffReviewReason;
    const entry = shared.get(ruleKey(rule.id));
    return Object.hasOwn(settings.checks, rule.id) && entry && compareCheck(rule, entry.record, period).status === 'different';
  });
}

const replacedBy = new Map();
const packages = [];
for (const entry of manifest.packages) {
  packages.push(entry);
  if (!manifest.currentPackageIds.includes(entry.id)) continue;
  const pkg = readJson(`rules/portfolio/${entry.file}`);
  if (!fellBehind(pkg)) continue;
  const next = correctedPackages(pkg);
  replacedBy.set(entry.id, next.map(({ id }) => id));
  for (const value of next) {
    // Several old packages can turn into the same new one. List it once.
    if (packages.some(({ id }) => id === value.id)) continue;
    const file = `${value.id}.json`;
    packages.push({ id: value.id, file, programCode: value.programCode, jurisdictionCode: value.jurisdictionCode,
      ruleCount: value.rules.length, sha256: digest(writeJson(`rules/portfolio/${file}`, value)) });
  }
}
if (replacedBy.size) {
  writeJson('rules/portfolio/manifest.json', { ...manifest,
    currentPackageIds: [...new Set(manifest.currentPackageIds.flatMap((id) => replacedBy.get(id) ?? [id]))], packages });
  // The public application form names its package. Point it at the new one.
  const path = 'config/benefit-application-sources.json';
  let text = readFileSync(join(root, path), 'utf8');
  for (const [old, next] of replacedBy) {
    if (!text.includes(old)) continue;
    if (next.length > 1) throw new Error(`${path} names ${old}, which now has a package for each period. Choose one there.`);
    text = text.replaceAll(old, next[0]);
  }
  writeFileSync(join(root, path), text);
}
console.log(replacedBy.size
  ? [...replacedBy].map(([old, next]) => `${old} -> ${next.join(', ')}`).join('\n')
  : 'Every listed check matches the shared rules.');
