import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { inspectPortfolioExpression } from './portfolioExpressions.js';
import { portfolioFactMetadata } from './portfolioFactSchema.js';
import { EARLIER_PORTFOLIO_WORKFLOWS, hasReviewedReplacement, REVIEWED_PORTFOLIO_WORKFLOWS } from './portfolioReferenceWorkflows.js';
import { sameCode } from '../identifiers/codeIdentity.js';
import { installedSharedRules } from './shared/release.js';

const directory = fileURLToPath(new URL('../../rules/portfolio/', import.meta.url));
const sharedDirectory = fileURLToPath(new URL('../../rules/shared/', import.meta.url));
let cached;

const isIsoDate = (value) => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
  && Number.isFinite(Date.parse(`${value}T00:00:00Z`))
  && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;
const normalizedRuleId = (value) => String(value).toLowerCase().replaceAll('_', '-');

function loadVerifiedMedicaidSourceDates(packages, manifest) {
  const requiredIds = new Set(packages
    .filter((pkg) => manifest.currentPackageIds?.includes(pkg.id) && /medicaid$/i.test(pkg.programCode))
    .flatMap((pkg) => pkg.rules
      .filter((rule) => !rule.effectiveDate && rule.ruleType === 'eligibility_test'
        && rule.eligibilityDomain === 'income')
      .map((rule) => normalizedRuleId(rule.id))));
  if (!requiredIds.size) return new Map();

  const lock = JSON.parse(readFileSync(join(sharedDirectory, 'release-lock.json'), 'utf8'));
  const manifestBytes = readFileSync(join(sharedDirectory, 'manifest.json'));
  const manifestHash = createHash('sha256').update(manifestBytes).digest('hex');
  if (manifestHash !== lock.manifestSha256) throw new Error('Shared Medicaid source-date release integrity check failed.');
  const sharedManifest = JSON.parse(manifestBytes.toString('utf8'));
  if (sharedManifest.format !== 'jawn-shared-rule-release/1'
    || sharedManifest.repository !== lock.repository || sharedManifest.revision !== lock.revision
    || !Array.isArray(sharedManifest.records)) {
    throw new Error('Shared Medicaid source-date release identity is invalid.');
  }

  const matches = sharedManifest.records.filter((entry) => requiredIds.has(normalizedRuleId(entry.id)));
  const dates = new Map();
  for (const entry of matches) {
    if (!/^rules\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+\.json$/.test(entry.path)
      || entry.path.split('/').some((part) => ['.', '..'].includes(part))) {
      throw new Error('Shared Medicaid source-date record path is invalid.');
    }
    const bytes = readFileSync(join(sharedDirectory, entry.path));
    const recordHash = createHash('sha256').update(bytes).digest('hex');
    if (recordHash !== entry.sha256) throw new Error('Shared Medicaid source-date record integrity check failed.');
    const record = JSON.parse(bytes.toString('utf8'));
    if (record.id !== entry.id || record.program !== entry.program || record.jurisdiction !== entry.jurisdiction
      || record.versions?.length !== entry.versions) {
      throw new Error('Shared Medicaid source-date record identity is invalid.');
    }
    if (record.program !== 'medicaid') continue;
    const versions = record.versions.filter((version) => version.status === 'active'
      && isIsoDate(version.effective?.from));
    if (versions.length !== 1) continue;
    const version = versions[0];
    if (![0, undefined].includes(version.evidence?.tier) || !isIsoDate(version.evidence.verified_at)
      || !version.evidence.verified_by?.trim()) continue;
    const verifiedSources = (version.legal_basis ?? []).filter((source) => source?.role === 'sets'
      && typeof source.url === 'string' && /^https?:\/\//.test(source.url)
      && typeof source.quote === 'string' && source.quote.trim()
      && /^[a-f0-9]{64}$/.test(source.quote_sha256 ?? '')
      && createHash('sha256').update(source.quote).digest('hex') === source.quote_sha256);
    if (!verifiedSources.length) continue;
    dates.set(normalizedRuleId(record.id), {
      jurisdictionCode: record.jurisdiction,
      effectiveDate: version.effective.from,
      effectiveDateEvidence: {
        sharedRuleId: record.id,
        verifiedAt: version.evidence.verified_at,
        authoritySources: verifiedSources.map(({ url, quote_sha256 }) => ({ url, quoteSha256: quote_sha256 })),
      },
    });
  }
  return dates;
}
/**
 * A check this app copied from an older source, which the shared rules have since retired because no law supports it.
 * It stops running and becomes a staff item with the reason. When a package has no other check, it still runs, because
 * an application and a staff decision both need one, and staff are told not to use its result.
 */
function retirementReason(rule) {
  const reason = installedSharedRules().retirementReason(rule.id);
  if (reason === null) return null;
  // Leave out sentences that only point to another rule file. Staff cannot use them.
  const plain = reason.split(/(?<=[a-z0-9)"]\.)\s+(?=[A-Z])/)
    .filter((sentence) => !/\b[a-z]+(?:[-.][a-z0-9]+){2,}\b|\b(?:snapshot|repository|this package|its notes?)\b/.test(sentence));
  return plain.join(' ');
}

export function loadPortfolioCatalog() {
  if (cached) return cached;
  const manifest = JSON.parse(readFileSync(join(directory, 'manifest.json'), 'utf8'));
  if (manifest.schemaVersion !== 'portfolio-manifest-v1' || !Array.isArray(manifest.packages)) throw new Error('Invalid portfolio manifest.');
  const imported = manifest.packages.map((entry) => {
    if (!/^portfolio-[a-f0-9]{24}\.json$/.test(entry.file)) throw new Error('Invalid portfolio package path.');
    const text = readFileSync(join(directory, entry.file), 'utf8');
    const hash = createHash('sha256').update(text).digest('hex');
    if (hash !== entry.sha256) throw new Error('Portfolio package integrity check failed.');
    const value = JSON.parse(text);
    if (value.id !== entry.id || value.rules.length !== entry.ruleCount
      || value.programCode !== entry.programCode || value.jurisdictionCode !== entry.jurisdictionCode) {
      throw new Error('Portfolio manifest disagrees with package identity or scope.');
    }
    return { ...value, hash, current: !manifest.currentPackageIds || manifest.currentPackageIds.includes(value.id) };
  });
  const verifiedSourceDates = loadVerifiedMedicaidSourceDates(imported, manifest);
  const packages = [...imported, ...REVIEWED_PORTFOLIO_WORKFLOWS, ...EARLIER_PORTFOLIO_WORKFLOWS].map((value) => {
    const rules = value.rules.map((rule) => {
      if (rule.effectiveDate || !value.current) return rule;
      const verified = verifiedSourceDates.get(normalizedRuleId(rule.id));
      if (verified && !sameCode(verified.jurisdictionCode, value.jurisdictionCode)) return rule;
      return verified ? { ...rule, ...verified } : rule;
    });
    const fields = new Map();
    const encodings = [];
    const manualRules = [];
    let executionIssue = null;
    const retired = new Map(value.current && !value.referenceWorkflow
      ? rules.map((rule) => [rule, retirementReason(rule)]).filter(([, reason]) => reason !== null) : []);
    const stopRetired = retired.size < rules.length;
    for (const rule of rules) {
      // The official sources do not settle this check, so staff decide it.
      if (rule.staffReviewReason) {
        manualRules.push({ key: rule.key, ruleName: rule.ruleName, reason: rule.staffReviewReason });
        continue;
      }
      if (retired.has(rule)) {
        manualRules.push({ key: rule.key, ruleName: rule.ruleName, reason: `The shared rules removed this check${stopRetired
          ? ', so it no longer runs.' : '. Do not use its result.'} ${retired.get(rule)}`.trim() });
        if (stopRetired) continue;
      }
      try {
        const inspected = inspectPortfolioExpression(rule.z3Logic);
        for (const field of inspected.requiredFacts) {
          if (fields.has(field.name) && fields.get(field.name).type !== field.type) throw new Error('Fact types conflict across source encodings.');
        }
        inspected.requiredFacts.forEach((field) => fields.set(field.name, field));
        encodings.push(rule);
      } catch (error) { manualRules.push({ key: rule.key, ruleName: rule.ruleName, reason: error.message }); }
    }
    if (!encodings.length) executionIssue = 'This package has no directly executable assertions; source requirements remain available for staff review.';
    if (encodings.length > 30) executionIssue = 'This package needs an explicit bounded execution adapter.';
    const replaced = !value.referenceWorkflow && hasReviewedReplacement(value);
    if (replaced) executionIssue = 'A reviewed dated workflow replaces this source check. The original source and prior case history remain available.';
    const scopeIssue = sameCode(value.programCode, 'UNMAPPED') || sameCode(value.jurisdictionCode, 'UNMAPPED')
      ? 'Source scope needs an explicit program/jurisdiction mapping; retained for review, not a jurisdiction-specific determination.' : null;
    const caseFields = new Map([...fields].filter(([name]) => !value.referenceWorkflow || !name.startsWith('reference')));
    for (const [name, type, label] of value.referenceWorkflow?.facts ?? []) {
      if (caseFields.has(name) && type !== caseFields.get(name).type) throw new TypeError(`Fact type conflicts for ${name}.`);
      caseFields.set(name, { name, type, label });
    }
    const factDefinitions = [...caseFields.values()].map((field) => ({ ...field, ...portfolioFactMetadata(field.name) }));
    const traceabilityIssues = new Set();
    if (scopeIssue) traceabilityIssues.add('Program or jurisdiction mapping needs review.');
    if (manualRules.length) traceabilityIssues.add(`${manualRules.length} rule${manualRules.length === 1 ? '' : 's'} need staff review because the app cannot settle ${manualRules.length === 1 ? 'it' : 'them'}.`);
    if (!factDefinitions.length) traceabilityIssues.add('No typed case facts are connected to this package.');
    for (const rule of rules) {
      if (!rule.description?.trim()) traceabilityIssues.add(`${rule.ruleName || rule.id}: human-readable explanation is missing.`);
      if (!rule.statutoryCitation?.trim()) traceabilityIssues.add(`${rule.ruleName || rule.id}: authority citation is missing.`);
      if (!rule.source?.repository || !rule.source?.revision) {
        traceabilityIssues.add(`${rule.ruleName || rule.id}: source repository or revision is missing.`);
      } else if (!value.referenceWorkflow && (!rule.source.path || !rule.source.sha256)) {
        traceabilityIssues.add(`${rule.ruleName || rule.id}: source artifact path or fingerprint is missing.`);
      }
      if (!rule.effectiveDate && !value.referenceWorkflow) {
        traceabilityIssues.add(`${rule.ruleName || rule.id}: effective period is missing.`);
      }
    }
    const lifecycleStatus = replaced ? 'replaced' : value.current ? 'active' : 'historical';
    const traceability = Object.freeze({
      status: traceabilityIssues.size ? 'review_required' : 'traceable',
      issues: [...traceabilityIssues],
    });
    return Object.freeze({ ...value, rules, scopeIssue, lifecycleStatus, traceability, current: value.current && !replaced,
      sourceRevision: value.rules[0]?.source.revision ?? null,
      requiredFacts: factDefinitions.sort((a, b) => a.name.localeCompare(b.name)),
      ...(value.referenceWorkflow ? { solverFactNames: [...fields.keys()] } : {}),
      encodings, manualRules, executionIssue });
  });
  const byId = new Map(packages.map((item) => [item.id, item]));
  cached = Object.freeze({
    manifest,
    list: () => packages.map(({ rules, encodings, referenceWorkflow, solverFactNames, ...item }) => ({ ...item,
      ...(referenceWorkflow ? { usesVerifiedReferences: true } : {}), ruleCount: rules.length,
      rules: rules.map(({ key, id, ruleName, description, statutoryCitation, effectiveDate, effectiveThrough, effectiveDateEvidence, source }) =>
        ({ key, id, ruleName, description, statutoryCitation, effectiveDate, effectiveThrough, effectiveDateEvidence, source })) })),
    get: (id) => byId.get(id) ?? null,
  });
  return cached;
}
