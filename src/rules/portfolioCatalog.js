import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { inspectPortfolioExpression } from './portfolioExpressions.js';
import { portfolioFactMetadata } from './portfolioFactSchema.js';
import { hasReviewedReplacement, reviewedReplacementRuleIds, REVIEWED_PORTFOLIO_WORKFLOWS } from './portfolioReferenceWorkflows.js';
import { sameCode } from '../identifiers/codeIdentity.js';

const directory = fileURLToPath(new URL('../../rules/portfolio/', import.meta.url));
let cached;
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
  const packages = [...imported, ...REVIEWED_PORTFOLIO_WORKFLOWS].map((value) => {
    const fields = new Map();
    const encodings = [];
    const manualRules = [];
    const replacedRules = [];
    let executionIssue = null;
    const replacedIds = value.referenceWorkflow ? new Set() : reviewedReplacementRuleIds(value);
    const replaced = !value.referenceWorkflow && hasReviewedReplacement(value);
    for (const rule of value.rules) {
      // A reviewed workflow owns this check. Keep the source rule for history,
      // but do not run it beside the other rules still in force.
      if (!replaced && replacedIds.has(rule.id)) {
        replacedRules.push({ key: rule.key, ruleName: rule.ruleName });
        continue;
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
    if (manualRules.length) traceabilityIssues.add(`${manualRules.length} rule${manualRules.length === 1 ? '' : 's'} need staff review because the expression could not be inspected.`);
    if (!factDefinitions.length) traceabilityIssues.add('No typed case facts are connected to this package.');
    for (const rule of value.rules) {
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
    return Object.freeze({ ...value, scopeIssue, lifecycleStatus, traceability, current: value.current && !replaced,
      sourceRevision: value.rules[0]?.source.revision ?? null,
      requiredFacts: factDefinitions.sort((a, b) => a.name.localeCompare(b.name)),
      ...(value.referenceWorkflow ? { solverFactNames: [...fields.keys()] } : {}),
      encodings, manualRules, replacedRules, executionIssue });
  });
  const byId = new Map(packages.map((item) => [item.id, item]));
  cached = Object.freeze({
    manifest,
    list: () => packages.map(({ rules, encodings, referenceWorkflow, solverFactNames, ...item }) => ({ ...item,
      ...(referenceWorkflow ? { usesVerifiedReferences: true } : {}), ruleCount: rules.length,
      rules: rules.map(({ key, id, ruleName, description, statutoryCitation, effectiveDate, source }) => ({ key, id, ruleName, description, statutoryCitation, effectiveDate, source })) })),
    get: (id) => byId.get(id) ?? null,
  });
  return cached;
}
