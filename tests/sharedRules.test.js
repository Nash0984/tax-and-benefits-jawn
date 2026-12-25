import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { createSharedRuleRelease, installedSharedRules, loadSharedRuleRelease, compileSharedRules, evaluateSharedRules,
  JurisdictionTree, parseJurisdictionTree, SharedRuleError } from '../src/rules/shared/index.js';
import { startTestServer } from './helpers/startTestServer.js';
import { verifyAuditLog } from '../src/audit/auditLog.js';
import { join } from 'node:path';

const scope = { program: 'snap', jurisdiction: 'US', on: '2026-11-01' };
const facts = (earned = 172900) => ({
  hh: { value: 1, unit: 'count', period: 'none' },
  earned: { value: earned, unit: 'cents', period: 'month' },
  unearned: { value: 0, unit: 'cents', period: 'month' },
  ed: { value: false, unit: 'bool', period: 'none' },
  cat: { value: false, unit: 'bool', period: 'none' },
});
const request = (earned) => ({ scope, targets: ['snap.gross-fail'], facts: facts(earned) });
const jurisdictionTree = parseJurisdictionTree(readFileSync(new URL('../rules/shared/jurisdictions.json', import.meta.url), 'utf8'));
const sharedRulesDirectory = fileURLToPath(new URL('../rules/shared/', import.meta.url));
const testSourceEvidence = () => ({
  evidence: { tier: 3, verified_by: 'Test policy reviewer', verified_at: '2026-01-01' },
  legal_basis: [{ citation: 'Fictional compiler contract', role: 'explains' }],
});
function fixtureRelease(records) {
  return createSharedRuleRelease(records.map((record, i) => ({
    record, source: { repository: 'test', revision: 'test', path: `rules/US/snap/fixture-${i}.json`, sha256: String(i) },
  })), { revision: 'fictional-rule-shapes' }, jurisdictionTree);
}
const record = (id, expr, unit = 'cents', period = 'month') => ({
  format: 'rule-record/1', id, program: 'snap', jurisdiction: 'US', unit, period, kind: 'computation',
  statement: 'Fictional compiler contract test, not policy.', origin: [],
  versions: [{ status: 'active', effective: { from: '2020-01-01' }, logic: { expr },
    ...testSourceEvidence() }],
});

test('the pinned first-party release is local and resolves rules from its own source format', () => {
  const release = installedSharedRules();
  assert.equal(release.identity.recordCount, 6596);
  assert.equal(release.identity.versionCount, 7233);
  assert.equal(release.identity.revision, '937c67c60abddf1d1266ee86e8d5674f1fc457a1');
  assert.equal(release.identity.jurisdictionSource.revision, 'e8d2220720fe34ebe9dede295f00f7f7dd0f8f01');
  const listed = release.list({ program: 'SNAP', limit: 1 });
  assert.equal(listed.records.length, 1);
  assert.equal(listed.records[0].sourceStatus, 'valid');
  const grossLimit = release.resolve('snap.param.gross-limit', scope);
  assert.equal(grossLimit.record.jurisdiction, 'US');
  assert.equal(grossLimit.version.value['1'], 172900);
  assert.equal(grossLimit.record.agency, 'USDA Food and Nutrition Service');
  assert.ok(grossLimit.version.legal_basis.some((source) => source.role === 'sets' && source.quote));
});

test('Pennsylvania PTRR and CRDP income values retain their documented source years', () => {
  const release = installedSharedRules();
  const currentRecordDate = '2026-12-14';
  const ptrr = release.resolve('pa.ptrr.eligibility-criteria', {
    program: 'ptrr',
    jurisdiction: 'PA',
    on: currentRecordDate,
  });
  assert.equal(ptrr.version.value.claimYear, 2025);
  assert.ok(ptrr.version.legal_basis.some((source) => source.url.endsWith('/2025_pa-1000_inst.pdf')
    && source.quote.includes('$48,110 or less in 2025')));

  const crdp = release.resolve('pa.crdp.eligibility-criteria', {
    program: 'crdp',
    jurisdiction: 'PA',
    on: currentRecordDate,
  });
  assert.deepEqual(Object.keys(crdp.version.value.annualIncomeGuidelinesByYear), ['2025']);
  assert.equal(crdp.version.value.annualIncomeGuidelinesByYear['2025']
    .maximumGrossIncomePercentFederalPovertyLevel, 325);
  assert.ok(crdp.version.legal_basis.some((source) => source.citation.includes('revised 5/2025')
    && source.quote === 'Your income is at or below 325% of the federal poverty income guidelines.'));
  assert.match(crdp.version.value.incomeRequirement, /2026 ceiling/);
});

test('Pennsylvania WIC does not treat CHIP enrollment as adjunctive income eligibility', async () => {
  const ruleId = 'fr-pa-wic-chip-adjunct-eligibility';
  const evaluate = (chipEnrolled, wicIncomeEligible) => evaluateSharedRules({
    scope: { program: 'wic', jurisdiction: 'PA', on: '2025-06-23' },
    targets: [ruleId],
    facts: {
      chipEnrolled: { value: chipEnrolled, unit: 'bool', period: 'none' },
      wicIncomeEligible: { value: wicIncomeEligible, unit: 'bool', period: 'none' },
    },
  });

  const chipOnly = await evaluate(true, false);
  assert.equal(chipOnly.status, 'completed', chipOnly.message);
  assert.equal(chipOnly.values[ruleId], false);

  const independentlyIncomeEligible = await evaluate(true, true);
  assert.equal(independentlyIncomeEligible.status, 'completed', independentlyIncomeEligible.message);
  assert.equal(independentlyIncomeEligible.values[ruleId], true);

  assert.equal(chipOnly.reviewMark, 'not yet reviewed');

  const release = installedSharedRules();
  const resolved = release.resolve(ruleId, { program: 'wic', jurisdiction: 'PA', on: '2025-06-23' });
  assert.equal(resolved.record.agency, 'Pennsylvania Department of Health');
  assert.equal(resolved.version.evidence.tier, 0);
  assert.ok(resolved.version.legal_basis.some((source) => source.locator === 'Section C.5.h'
    && source.quote === 'Children’s Health Insurance Program (CHIP) does not make a participant or family adjunctively eligible.'));
});

test('NYC child care assistance (CCAP/CCDF) uses 85% SMI effective October 1, 2023', () => {
  const release = installedSharedRules();
  const ccdfScope = { program: 'child-care-assistance-ccdf', jurisdiction: 'NYC', on: '2026-06-01' };
  const basis = release.resolve('workbook.ccdf-config.income-limit-basis.nyc', ccdfScope);
  const pct = release.resolve('workbook.ccdf-config.income-limit-pct.nyc', ccdfScope);

  assert.equal(basis.version.value, 'SMI');
  assert.equal(basis.version.effective.from, '2023-10-01');
  assert.equal(basis.version.evidence.tier, 0);
  assert.ok(basis.version.legal_basis.some((source) => source.url.endsWith('/26-OCFS-INF-06.pdf')
    && source.quote.includes('85% of the SMI')));

  assert.equal(pct.version.value, 85);
  assert.equal(pct.version.effective.from, '2023-10-01');
  assert.equal(pct.version.evidence.tier, 0);
  assert.ok(pct.version.legal_basis.some((source) => source.url.endsWith('/26-OCFS-INF-06.pdf')
    && source.quote.includes('85% of the SMI')));
});

test('NYC SNAP gross income test enforces NY OTDA 200%/150%/130% FPL household tiers', async () => {
  const ruleId = 'fr-nyc-snap-bbce-flat-200fpl';
  const snapScope = { program: 'snap', jurisdiction: 'NYC', on: '2026-06-01' };
  const check = (monthlyGrossIncome, flags) => evaluateSharedRules({
    scope: snapScope,
    targets: [ruleId],
    facts: {
      federalPovertyLevel: { value: 100000, unit: 'cents', period: 'month' },
      monthlyGrossIncome: { value: monthlyGrossIncome, unit: 'cents', period: 'month' },
      hasAgedOrDisabledMember: { value: Boolean(flags.agedOrDisabled), unit: 'bool', period: 'none' },
      paysDependentCareCosts: { value: Boolean(flags.dependentCare), unit: 'bool', period: 'none' },
      hasEarnedIncome: { value: Boolean(flags.earnedIncome), unit: 'bool', period: 'none' },
      hasSanctionedOrDisqualifiedMember: { value: Boolean(flags.sanctioned), unit: 'bool', period: 'none' },
    },
  });

  // 200% FPL for aged/disabled or dependent-care households without sanction
  assert.equal((await check(200000, { agedOrDisabled: true })).values[ruleId], true);
  assert.equal((await check(200001, { dependentCare: true })).values[ruleId], false);

  // 150% FPL for earned-income households without aged/disabled, dependent care, or sanction
  assert.equal((await check(150000, { earnedIncome: true })).values[ruleId], true);
  assert.equal((await check(175000, { earnedIncome: true })).values[ruleId], false);

  // 130% FPL baseline for general households without earned income
  assert.equal((await check(130000, {})).values[ruleId], true);
  assert.equal((await check(140000, {})).values[ruleId], false);

  // Sanctioned/IPV households fall back to 130% FPL even with earned income or aged/disabled member
  assert.equal((await check(140000, { earnedIncome: true, sanctioned: true })).values[ruleId], false);
  assert.equal((await check(130000, { agedOrDisabled: true, sanctioned: true })).values[ruleId], true);
});

test('every dated first-party rule version resolves or returns an explicit, classified rule error', () => {
  const release = installedSharedRules();
  const manifest = JSON.parse(readFileSync(new URL('../rules/shared/manifest.json', import.meta.url), 'utf8'));
  const explicitErrors = new Set(['ambiguous_jurisdiction', 'ambiguous_rule', 'authority_required',
    'rule_source_invalid', 'rule_source_incomplete', 'rule_not_available']);
  let tested = 0;
  let resolved = 0;
  for (const entry of manifest.records) {
    const record = JSON.parse(readFileSync(join(sharedRulesDirectory, entry.path), 'utf8'));
    for (const version of record.versions) {
      if (!['active', 'retired'].includes(version.status)
        || typeof version.effective?.from !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(version.effective.from)) continue;
      tested++;
      try {
        release.resolve(record.id, {
          program: record.program, jurisdiction: record.jurisdiction, on: version.effective.from,
        });
        resolved++;
      } catch (error) {
        assert.ok(error instanceof SharedRuleError, `${record.id} must fail as a typed rule error`);
        assert.ok(explicitErrors.has(error.code), `${record.id} produced an unclassified error: ${error.code}`);
      }
    }
  }
  assert.ok(tested > 0, 'The installed release must contain dated rule versions.');
  assert.ok(resolved > 0, 'The shared resolver must resolve source-native records.');
});

test('New York City parameters retain their explicit geographic relationship and resolve from source records', () => {
  const release = installedSharedRules();
  const manifest = JSON.parse(readFileSync(new URL('../rules/shared/manifest.json', import.meta.url), 'utf8'));
  const date = '2026-06-01';
  const records = manifest.records
    .filter((item) => item.program.toLowerCase() === 'snap' && item.jurisdiction.toUpperCase() === 'NYC')
    .map((item) => JSON.parse(readFileSync(join(sharedRulesDirectory, item.path), 'utf8')))
    .filter((item) => item.kind === 'parameter' && item.authority?.type === 'jurisdiction_set_fna_approved'
      && item.versions.some((version) => version.status === 'active' && version.effective.from <= date
        && (!version.effective.to || version.effective.to >= date)));
  assert.ok(records.length > 0);
  assert.equal(new Set(records.map((item) => item.id)).size, records.length);
  for (const record of records) {
    const version = record.versions.find((item) => item.status === 'active' && item.effective.from <= date
      && (!item.effective.to || item.effective.to >= date));
    const source = release.inspect(record.id, { program: 'SNAP', jurisdiction: 'NYC', on: date })
      .candidates.filter((candidate) => candidate.record.jurisdiction === 'NYC');
    assert.equal(source.length, 1);
    assert.deepEqual(source[0].version.value, version.value);
    assert.equal(record.authority.type, 'jurisdiction_set_fna_approved');
    assert.equal(source[0].sourceEvidence.status, 'valid');
    assert.deepEqual(release.resolve(record.id, { program: 'SNAP', jurisdiction: 'NYC', on: date })
      .version.value, version.value);
  }
});

test('the real SNAP rule graph uses source-native records and remains separate from human decisions', async () => {
  const result = await evaluateSharedRules(request());
  assert.equal(result.status, 'completed', result.message);
  assert.deepEqual(result.values, { 'snap.gross-fail': false });
  assert.equal(result.humanDecision, null);
  assert.equal(result.evidence.release.revision, '937c67c60abddf1d1266ee86e8d5674f1fc457a1');
  const grossLimit = result.evidence.rules.find(({ record }) => record.id === 'snap.param.gross-limit');
  assert.equal(grossLimit.record.agency, 'USDA Food and Nutrition Service');
  const version = grossLimit.record.versions[grossLimit.versionIndex];
  assert.ok(version.legal_basis.some((source) => source.role === 'sets' && source.quote));
});

test('Medicaid ex parte sufficiency rule reflects 42 CFR 435.916 and keeps human decisions separate', async () => {
  const medicaidScope = { program: 'medicaid', jurisdiction: 'US', on: '2026-12-08' };
  const sufficient = await evaluateSharedRules({
    scope: medicaidScope,
    targets: ['medicaid.renewal.ex-parte-sufficiency', 'fr-fed-medicaid-ex-parte-dual-condition'],
    facts: {
      reliable_agency_information_available: { value: true, unit: 'bool', period: 'none' },
      required_factors_verified_sufficient: { value: true, unit: 'bool', period: 'none' },
      conflicting_or_stale_facts_present: { value: false, unit: 'bool', period: 'none' },
      unsupported_pathway_criteria_present: { value: false, unit: 'bool', period: 'none' },
    },
  });
  assert.equal(sufficient.status, 'completed', sufficient.message);
  assert.equal(sufficient.values['medicaid.renewal.ex-parte-sufficiency'], true);
  assert.equal(sufficient.values['fr-fed-medicaid-ex-parte-dual-condition'], true);
  assert.equal(sufficient.humanDecision, null);

  const conflicting = await evaluateSharedRules({
    scope: medicaidScope,
    targets: ['medicaid.renewal.ex-parte-sufficiency'],
    facts: {
      reliable_agency_information_available: { value: true, unit: 'bool', period: 'none' },
      required_factors_verified_sufficient: { value: true, unit: 'bool', period: 'none' },
      conflicting_or_stale_facts_present: { value: true, unit: 'bool', period: 'none' },
      unsupported_pathway_criteria_present: { value: false, unit: 'bool', period: 'none' },
    },
  });
  assert.equal(conflicting.status, 'completed');
  assert.equal(conflicting.values['medicaid.renewal.ex-parte-sufficiency'], false);
  assert.equal(conflicting.humanDecision, null);

  const unsupported = await evaluateSharedRules({
    scope: medicaidScope,
    targets: ['medicaid.renewal.ex-parte-sufficiency'],
    facts: {
      reliable_agency_information_available: { value: true, unit: 'bool', period: 'none' },
      required_factors_verified_sufficient: { value: true, unit: 'bool', period: 'none' },
      conflicting_or_stale_facts_present: { value: false, unit: 'bool', period: 'none' },
      unsupported_pathway_criteria_present: { value: true, unit: 'bool', period: 'none' },
    },
  });
  assert.equal(unsupported.status, 'completed');
  assert.equal(unsupported.values['medicaid.renewal.ex-parte-sufficiency'], false);
  assert.equal(unsupported.humanDecision, null);
});

test('wrong units, different periods, missing facts and unknown operators stay unresolved, never a policy outcome', async () => {
  const inputRule = record('input-check', { fact: 'earned' });
  const invalid = facts();
  invalid.earned.period = 'year';
  const inputRelease = fixtureRelease([inputRule]);
  const result = await evaluateSharedRules({ scope, targets: ['input-check'], facts: invalid }, { release: inputRelease });
  assert.equal(result.status, 'needs_attention'); assert.equal(result.code, 'period_mismatch'); assert.equal(result.values, null);
  assert.ok(result.evidence.rules.length > 0);
  const missing = facts(); delete missing.cat;
  const missingRule = record('missing-check', { fact: 'cat' }, 'bool', 'none');
  assert.equal((await evaluateSharedRules({ scope, targets: ['missing-check'], facts: missing },
    { release: fixtureRelease([missingRule]) })).code, 'missing_fact');
  const wrong = facts(); wrong.earned.unit = 'count';
  assert.equal((await evaluateSharedRules({ scope, targets: ['input-check'], facts: wrong },
    { release: inputRelease })).code, 'unit_mismatch');
  const release = fixtureRelease([record('shape', { op: 'execute', args: [1] })]);
  const unsupported = await evaluateSharedRules({ scope, targets: ['shape'], facts: {} }, { release });
  assert.equal(unsupported.code, 'unsupported_operator'); assert.equal(unsupported.values, null);
});

test('exact percentage rounding, division, integer table keys and failed constraints do not use JavaScript float rounding', async () => {
  const release = fixtureRelease([
    record('round', { op: 'pct', of: { fact: 'amount' }, rate: 12.5, mode: 'half-up' }),
    record('divide', { op: 'div', args: [{ fact: 'amount' }, 0] }),
    { ...record('table', null), kind: 'parameter', versions: [{ ...testSourceEvidence(),
      status: 'active', effective: { from: '2020-01-01' }, value: { '1': 100, '3': 300 } }] },
    record('lookup', { op: 'lookup', table: 'table', key: { fact: 'size' } }),
  ]);
  const rounded = await evaluateSharedRules({ scope, targets: ['round'],
    facts: { amount: { value: 1004, unit: 'cents', period: 'month' } } }, { release });
  assert.equal(rounded.status, 'completed'); assert.equal(rounded.values.round, 126);
  const divide = await evaluateSharedRules({ scope, targets: ['divide'],
    facts: { amount: { value: 1004, unit: 'cents', period: 'month' } } }, { release });
  assert.equal(divide.status, 'needs_attention'); assert.equal(divide.values, null);
  const gap = await evaluateSharedRules({ scope, targets: ['lookup'],
    facts: { size: { value: 2, unit: 'count', period: 'none' } } }, { release });
  assert.equal(gap.status, 'needs_attention'); assert.equal(gap.values, null);
});

test('ambiguous versions, cycles, replacement authority and bounds are checked from records rather than assumed by identifiers', async () => {
  const base = record('a', { ref: 'b' });
  const cycle = fixtureRelease([base, record('b', { ref: 'a' })]);
  assert.throws(() => compileSharedRules({ release: cycle, scope, targets: ['a'], facts: {} }), { code: 'rule_cycle' });
  const ambiguous = fixtureRelease([{ ...base, versions: [...base.versions, ...base.versions] }]);
  assert.throws(() => ambiguous.resolve('a', scope), { code: 'ambiguous_rule' });
  const federal = { ...record('limit', null), kind: 'parameter', limit: 'max',
    versions: [{ ...testSourceEvidence(), status: 'active', effective: { from: '2020-01-01' }, value: 100 }] };
  const state = { ...record('limit', null), jurisdiction: 'MD',
    versions: [{ ...testSourceEvidence(), status: 'active', effective: { from: '2020-01-01' }, value: 101 }] };
  const layered = { ...scope, jurisdiction: 'MD' };
  assert.throws(() => fixtureRelease([federal, state]).resolve('limit', layered), { code: 'authority_required' });
  const bounded = { ...record('state-value', null), jurisdiction: 'MD', bounded_by: 'limit',
    versions: [{ ...testSourceEvidence(), status: 'active', effective: { from: '2020-01-01' }, value: 101 }] };
  const result = await evaluateSharedRules({ scope: layered, targets: ['state-value'], facts: {} },
    { release: fixtureRelease([federal, bounded]) });
  assert.equal(result.status, 'needs_attention'); assert.equal(result.values, null);
});

test('the pinned jurisdiction graph supplies federal, state and local precedence without caller-selected layers', () => {
  const installed = installedSharedRules();
  assert.equal(installed.isJurisdictionWithin('PHL', 'PA'), true);
  assert.equal(installed.isJurisdictionWithin('PHL', 'US'), true);
  assert.equal(installed.isJurisdictionWithin('NY', 'PA'), false);
  const parameter = (jurisdiction, value, authority) => ({
    ...record('limit', null), jurisdiction, kind: 'parameter', limit: 'max',
    ...(authority ? { authority } : {}),
    versions: [{ ...testSourceEvidence(), status: 'active', effective: { from: '2020-01-01' }, value }],
  });
  const release = fixtureRelease([
    parameter('US', 100),
    parameter('PA', 101, { type: 'option', replaces: 'limit' }),
    parameter('PHL', 102, { type: 'option', replaces: 'limit' }),
  ]);
  const selected = release.resolve('limit', { program: 'snap', jurisdiction: 'phl', on: '2026-11-01' });
  assert.equal(selected.record.jurisdiction, 'PHL');
  assert.equal(selected.version.value, 102);
  assert.deepEqual(selected.history.map((item) => item.jurisdiction), ['PHL', 'PA', 'US']);
  assert.throws(() => release.resolve('limit', { program: 'snap', jurisdiction: 'PHL',
    jurisdictions: ['US', 'NY'], on: '2026-11-01' }), { code: 'invalid_scope' });
  assert.throws(() => release.resolve('limit', { program: 'snap', jurisdiction: 'unknown',
    on: '2026-11-01' }), { code: 'jurisdiction_not_available' });
});

test('the jurisdiction graph rejects competing same-level rules instead of choosing by list order', () => {
  const tree = new JurisdictionTree([
    { id: 'root', name: 'Root', type: 'federal', parents: [] },
    { id: 'left', name: 'Left', type: 'state', parents: ['root'] },
    { id: 'right', name: 'Right', type: 'state', parents: ['root'] },
    { id: 'child', name: 'Child', type: 'local', parents: ['left', 'right'] },
  ]);
  const release = createSharedRuleRelease([
    { record: { ...record('limit', null), jurisdiction: 'left', kind: 'parameter',
      versions: [{ ...testSourceEvidence(), status: 'active', effective: { from: '2020-01-01' }, value: 1 }] },
    source: { repository: 'test', revision: 'test', path: 'left.json', sha256: 'left' } },
    { record: { ...record('limit', null), jurisdiction: 'right', kind: 'parameter',
      versions: [{ ...testSourceEvidence(), status: 'active', effective: { from: '2020-01-01' }, value: 2 }] },
    source: { repository: 'test', revision: 'test', path: 'right.json', sha256: 'right' } },
  ], { revision: 'fictional-multiple-parents' }, tree);
  assert.throws(() => release.resolve('limit', { program: 'snap', jurisdiction: 'child', on: '2026-11-01' }),
    { code: 'ambiguous_jurisdiction' });
  assert.throws(() => new JurisdictionTree([
    { id: 'one', name: 'One', type: 'state', parents: ['two'] },
    { id: 'two', name: 'Two', type: 'state', parents: ['one'] },
  ]), { code: 'invalid_jurisdiction_tree' });
});

test('unused former identifiers are not an active compatibility layer', () => {
  const base = { ...record('current', 1), former_ids: ['unused'] };
  const release = fixtureRelease([base]);
  assert.throws(() => release.resolve('unused', scope), { code: 'rule_not_available' });
  assert.throws(() => { release.resolve('current', scope).record.versions[0].logic.expr = 99; }, TypeError);
  const retired = record('historic', 123);
  retired.versions[0].status = 'retired'; retired.versions[0].effective.to = '2025-12-31';
  const historical = fixtureRelease([retired]);
  assert.equal(historical.resolve('historic', { ...scope, on: '2025-01-01' }).record.id, 'historic');
  assert.throws(() => historical.resolve('historic', scope), { code: 'rule_not_available' });
});

test('rule currentness marks missing reviews, blocks passed due dates, distinguishes withdrawal, and keeps prior releases', () => {
  const dated = record('dated-review', 10);
  dated.versions[0].effective = { from: '2026-01-01', to: '2026-12-31' };
  dated.versions[0].evidence.verified_at = '2025-01-01';
  dated.versions[0].evidence.review_due_on = '2026-12-23';
  const reviewedRelease = fixtureRelease([dated]);
  const policyScope = { program: 'snap', jurisdiction: 'US', on: '2026-12-31' };
  assert.equal(reviewedRelease.currentness({ asOf: '2026-01-01', status: 'current' }).records[0].status, 'current');
  assert.equal(reviewedRelease.currentness({ asOf: '2025-12-31', status: 'future' }).records[0].effectiveStatus, 'future');
  assert.equal(reviewedRelease.currentness({ asOf: '2026-12-22', status: 'current' }).records[0].effectiveStatus, 'effective');
  assert.equal(reviewedRelease.currentness({ asOf: '2026-12-23', status: 'review_due' }).records[0].reviewStatus, 'review_due');
  assert.equal(reviewedRelease.currentness({ asOf: '2027-01-01', status: 'expired' }).records[0].effectiveStatus, 'expired');
  assert.equal(reviewedRelease.resolve('dated-review', policyScope, '2026-12-22').version.logic.expr, 10);
  assert.throws(() => reviewedRelease.resolve('dated-review', policyScope, '2026-12-23'), { code: 'rule_review_due' });
  assert.throws(() => reviewedRelease.resolve('dated-review', { ...policyScope, on: '2027-01-01' }, '2026-12-22'),
    { code: 'rule_expired' });

  const unverified = record('unverified', 20);
  delete unverified.versions[0].evidence.verified_at;
  delete unverified.versions[0].evidence.verified_by;
  const unverifiedRelease = fixtureRelease([unverified]);
  assert.equal(unverifiedRelease.inspect('unverified', scope).candidates[0].currentness.status, 'not_reviewed');
  assert.equal(unverifiedRelease.resolve('unverified', scope).reviewMark, 'not yet reviewed');
  const unsourced = record('unsourced', 21);
  unsourced.versions[0].legal_basis = [];
  assert.throws(() => fixtureRelease([unsourced]).resolve('unsourced', scope), { code: 'rule_source_incomplete' });

  const withdrawn = record('withdrawn', 30);
  withdrawn.versions[0].status = 'withdrawn';
  withdrawn.versions[0].effective = { from: '2020-01-01', to: '2026-12-31' };
  withdrawn.versions[0].withdrawn_on = '2026-05-01';
  const withdrawnRelease = fixtureRelease([withdrawn]);
  assert.equal(withdrawnRelease.resolve('withdrawn', { ...scope, on: '2026-04-30' }, '2026-12-23').version.logic.expr, 30);
  assert.throws(() => withdrawnRelease.resolve('withdrawn', { ...scope, on: '2026-05-01' }, '2026-05-01'),
    { code: 'rule_withdrawn' });
  assert.equal(withdrawnRelease.currentness({ asOf: '2026-05-01', status: 'withdrawn' }).records[0].withdrawnOn, '2026-05-01');
  const withdrawalWithoutDate = record('withdrawal-without-date', 31);
  withdrawalWithoutDate.versions[0].status = 'withdrawn';
  const unresolvedWithdrawal = fixtureRelease([withdrawalWithoutDate]);
  assert.equal(unresolvedWithdrawal.currentness({ status: 'unresolved' }).records[0].status, 'unresolved');
  assert.throws(() => unresolvedWithdrawal.resolve('withdrawal-without-date', scope), { code: 'rule_withdrawal_unresolved' });

  const conflict = record('overlap', 40);
  conflict.versions.push(structuredClone(conflict.versions[0]));
  const conflictRelease = fixtureRelease([conflict]);
  assert.equal(conflictRelease.currentness({ asOf: '2026-11-06', status: 'conflicting' }).records.length, 2);
  assert.equal(conflictRelease.inspect('overlap', scope).candidates
    .every(({ currentness }) => currentness.status === 'conflicting'), true);
  assert.throws(() => conflictRelease.resolve('overlap', scope), { code: 'ambiguous_rule' });

  const futureReview = record('future-review', 41);
  futureReview.versions[0].evidence.verified_at = '2027-01-01';
  const futureReviewRelease = fixtureRelease([futureReview]);
  assert.equal(futureReviewRelease.currentness({ asOf: '2026-12-23' }).records[0].status, 'unresolved');
  assert.throws(() => futureReviewRelease.resolve('future-review', scope, '2026-12-23'),
    { code: 'rule_source_incomplete' });

  const previous = fixtureRelease([record('released-value', 1)]);
  const next = previous.withReplacements({
    programs: ['snap'],
    jurisdictions: ['US'],
    entries: [{ record: record('released-value', 2),
      source: { repository: 'test', revision: 'next-reviewed-release', path: 'rules/US/snap/next.json', sha256: 'next' } }],
    provenance: { release: 'next-reviewed-release' },
  });
  assert.equal(previous.resolve('released-value', scope).version.logic.expr, 1);
  assert.equal(next.resolve('released-value', scope).version.logic.expr, 2);
});

test('typed solver results retain negative integers, exact percentages and literal Unicode text without solver injection', async () => {
  const text = 'A \"quoted\" \\\\u{61} 😃';
  const release = fixtureRelease([
    record('negative', { op: 'sub', args: [0, 1] }, 'count', 'none'),
    record('percentage', 1.25, 'percent', 'none'),
    record('text', { fact: 'label' }, 'text', 'none'),
    record('count-rounding', { op: 'pct', of: { fact: 'population' }, rate: 12.5, mode: 'ceil' }, 'count', 'none'),
  ]);
  const result = await evaluateSharedRules({ scope, targets: ['negative', 'percentage', 'text', 'count-rounding'],
    facts: { label: { value: text, unit: 'text', period: 'none' },
      population: { value: 101, unit: 'count', period: 'none' } } }, { release });
  assert.equal(result.status, 'completed', JSON.stringify({ code: result.code, solver: result.evidence?.solver }));
  assert.equal(result.values.negative, -1);
  assert.deepEqual(result.values.percentage, { exact: '5/4' });
  assert.equal(result.values.text, text);
  assert.equal(result.values['count-rounding'], 13);
});

test('the shared format preserves agency labels without inventing issuer or administrator roles', () => {
  const namedAgency = { ...record('source-native-agency', 1), agency: 'Fictional administering agency' };
  const release = fixtureRelease([namedAgency]);
  const inspected = release.inspect('source-native-agency', scope).candidates[0];
  assert.equal(inspected.sourceEvidence.status, 'valid');
  assert.equal(inspected.sourceEvidence.agency, 'Fictional administering agency');
  assert.deepEqual(inspected.sourceEvidence.sourceRoles, ['explains']);

  const missingQuote = { ...record('primary-source-quote', 1), agency: 'Fictional agency' };
  missingQuote.versions[0].evidence.tier = 0;
  assert.throws(() => fixtureRelease([missingQuote]).resolve('primary-source-quote', scope),
    { code: 'rule_source_incomplete' });

  const quotedWithoutHash = { ...record('primary-source-quoted', 1), agency: 'Fictional agency' };
  quotedWithoutHash.versions[0].evidence.tier = 0;
  quotedWithoutHash.versions[0].legal_basis[0].quote = 'Primary statutory text quoted directly.';
  const quotedInspected = fixtureRelease([quotedWithoutHash]).inspect('primary-source-quoted', scope).candidates[0];
  assert.equal(quotedInspected.sourceEvidence.status, 'valid');
  assert.equal(quotedInspected.sourceEvidence.hasPrimaryQuote, true);

  const blankQuote = { ...record('primary-source-blank-quote', 1), agency: 'Fictional agency' };
  blankQuote.versions[0].evidence.tier = 0;
  blankQuote.versions[0].legal_basis[0].quote = '   ';
  assert.throws(() => fixtureRelease([blankQuote]).resolve('primary-source-blank-quote', scope),
    { code: 'rule_source_invalid' });

  const invalidSource = { ...record('invalid-source', 1) };
  invalidSource.versions[0].legal_basis[0].role = 'issuer';
  assert.throws(() => fixtureRelease([invalidSource]).resolve('invalid-source', scope),
    { code: 'rule_source_invalid' });
});

test('HTTP and platform MCP use the same agency-scoped service, retain evidence, and cannot create a case decision', async (t) => {
  const app = await startTestServer({ multiAgency: true });
  t.after(() => app.close());
  const call = (url, options) => app.call(url, options);
  assert.equal((await call('/api/shared-rules?program=SNAP', { anonymous: true })).status, 401);
  const listed = await call('/api/shared-rules?program=SNAP&limit=2');
  assert.equal(listed.status, 200, listed.text); assert.equal(listed.json.records.length, 2);
  assert.equal(listed.json.release.recordCount, 6596);
  assert.equal(listed.json.records[0].sourceStatus, 'valid');
  const read = await call('/api/shared-rules/resolve', { method: 'POST',
    body: { ruleId: 'snap.gross-fail', scope } });
  assert.equal(read.status, 200, read.text);
  assert.equal(read.json.record.id, 'snap.gross-fail');
  assert.equal(read.json.legalCoverageVerified, false);
  const evaluated = await call('/api/shared-rules/policy-tests', { method: 'POST', body: request() });
  assert.equal(evaluated.status, 201, evaluated.text);
  assert.equal(evaluated.json.result.status, 'completed');
  assert.deepEqual(evaluated.json.result.values, { 'snap.gross-fail': false });
  assert.equal(evaluated.json.purpose, 'policy-test');
  assert.equal(evaluated.json.result.evidence.release.jurisdictionSource.revision, 'e8d2220720fe34ebe9dede295f00f7f7dd0f8f01');
  assert.equal((await call('/api/shared-rules/policy-tests', { method: 'POST',
    body: { ...request(), scope: { ...scope, jurisdictions: ['US', 'MD'] } } })).status, 400);
  const id = evaluated.json.id;
  assert.equal((await call(`/api/shared-rules/policy-tests/${id}`)).json.result.evidence.ruleHash,
    evaluated.json.result.evidence.ruleHash);
  assert.equal(app.db.prepare('SELECT count(*) AS n FROM program_case_decisions').get().n, 0);
  const otherHost = app.tenants[1].hostnames[0];
  const other = (await app.signIn('tester', undefined, otherHost)).cookie;
  assert.equal((await call(`/api/shared-rules/policy-tests/${id}`, { as: other, headers: { host: otherHost } })).status, 404);
  const rpc = await call('/api/mcp', { method: 'POST', body: { jsonrpc: '2.0', id: 1, method: 'tools/call',
    params: { name: 'read_shared_rule_test', arguments: { runId: id } } } });
  assert.equal(rpc.json.result.structuredContent.id, id);
  assert.equal((await call('/api/admin/staff/tester/program-access', { method: 'PATCH',
    body: { programCode: 'SNAP', granted: false } })).status, 200);
  assert.equal((await call(`/api/shared-rules/policy-tests/${id}`)).status, 403);
  assert.equal(verifyAuditLog(app.db).ok, true);
});

test('loadSharedRuleRelease verifies lockfile, manifest, jurisdictions, rule digests, duplicates, and unlisted files', () => {
  const hashBytes = (text) => createHash('sha256').update(Buffer.from(text, 'utf8')).digest('hex');
  const revision = 'a'.repeat(40);
  const jurisdictionRevision = 'b'.repeat(40);
  const ruleRelPath = 'rules/US/snap/fixture-rule.json';
  const ruleText = JSON.stringify(record('fixture-rule', 1), null, 2);
  const jurisdictionsText = JSON.stringify({
    jurisdictions: [{ id: 'US', name: 'United States', type: 'federal', parents: [] }],
  }, null, 2);

  function createTempRelease({ extraLockKey = false, duplicateEntry = false, strayFile = false } = {}) {
    const dir = mkdtempSync(join(tmpdir(), 'shared-release-'));
    mkdirSync(join(dir, 'rules/US/snap'), { recursive: true });
    writeFileSync(join(dir, ruleRelPath), ruleText);
    writeFileSync(join(dir, 'jurisdictions.json'), jurisdictionsText);
    const entry = {
      path: ruleRelPath,
      sha256: hashBytes(ruleText),
      id: 'fixture-rule',
      program: 'snap',
      jurisdiction: 'US',
      versions: 1,
    };
    const manifestText = JSON.stringify({
      format: 'jawn-shared-rule-release/1',
      repository: 'example/rules',
      revision,
      records: duplicateEntry ? [entry, { ...entry }] : [entry],
    }, null, 2);
    writeFileSync(join(dir, 'manifest.json'), manifestText);
    const lock = {
      repository: 'example/rules',
      revision,
      manifestSha256: hashBytes(manifestText),
      jurisdictionSource: {
        repository: 'example/jurisdictions',
        revision: jurisdictionRevision,
        path: 'reference_data/jurisdictions.json',
        sha256: hashBytes(jurisdictionsText),
      },
      ...(extraLockKey ? { unexpected: true } : {}),
    };
    writeFileSync(join(dir, 'release-lock.json'), JSON.stringify(lock, null, 2));
    if (strayFile) {
      writeFileSync(join(dir, 'rules/US/snap/unlisted.json'), ruleText);
    }
    return dir;
  }

  const validDir = createTempRelease();
  try {
    const loaded = loadSharedRuleRelease(validDir);
    assert.equal(loaded.identity.recordCount, 1);

    // Tampering with a rule file fails closed
    writeFileSync(join(validDir, ruleRelPath), `${ruleText}\n`);
    assert.throws(() => loadSharedRuleRelease(validDir), { code: 'release_integrity' });
    writeFileSync(join(validDir, ruleRelPath), ruleText);

    // Tampering with jurisdictions.json fails closed
    writeFileSync(join(validDir, 'jurisdictions.json'), `${jurisdictionsText}\n`);
    assert.throws(() => loadSharedRuleRelease(validDir), { code: 'release_integrity' });
    writeFileSync(join(validDir, 'jurisdictions.json'), jurisdictionsText);

    // Tampering with manifest.json fails closed
    writeFileSync(join(validDir, 'manifest.json'), `${readFileSync(join(validDir, 'manifest.json'), 'utf8')}\n`);
    assert.throws(() => loadSharedRuleRelease(validDir), { code: 'release_integrity' });
  } finally {
    rmSync(validDir, { recursive: true, force: true });
  }

  for (const opts of [{ extraLockKey: true }, { duplicateEntry: true }, { strayFile: true }]) {
    const dir = createTempRelease(opts);
    try {
      assert.throws(() => loadSharedRuleRelease(dir), { code: 'release_integrity' });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

// A state option and the federal rule it replaces, each with its own end date.
function layered({ federalTo, stateTo, stateStatus = 'active', withdrawnOn }) {
  const federal = record('layered', 1);
  federal.versions[0].effective = { from: '2020-01-01', ...(federalTo ? { to: federalTo } : {}) };
  const state = { ...record('layered', 2), jurisdiction: 'PA', authority: { type: 'option', replaces: 'layered' } };
  state.versions[0].effective = { from: '2020-01-01', ...(stateTo ? { to: stateTo } : {}) };
  state.versions[0].status = stateStatus;
  if (withdrawnOn) state.versions[0].withdrawn_on = withdrawnOn;
  return fixtureRelease([federal, state]);
}
const pennsylvania = { ...scope, jurisdiction: 'PA' };

test('an expired or withdrawn rule at one level does not block a current rule at another', () => {
  const stateExpired = layered({ stateTo: '2025-12-31' }).resolve('layered', pennsylvania);
  assert.equal(stateExpired.version.logic.expr, 1);
  assert.deepEqual(stateExpired.history.map(({ jurisdiction }) => jurisdiction), ['US']);
  const federalExpired = layered({ federalTo: '2025-12-31' }).resolve('layered', pennsylvania);
  assert.equal(federalExpired.version.logic.expr, 2);
  assert.deepEqual(federalExpired.history.map(({ jurisdiction }) => jurisdiction), ['PA']);
  const stateWithdrawn = layered({ stateStatus: 'withdrawn', withdrawnOn: '2026-01-01' })
    .resolve('layered', pennsylvania);
  assert.equal(stateWithdrawn.version.logic.expr, 1);
});

test('a rule is refused when no level has a current one', () => {
  assert.throws(() => layered({ federalTo: '2025-12-31', stateTo: '2025-12-31' }).resolve('layered', pennsylvania),
    (error) => error.code === 'rule_expired' && error.details.jurisdiction === 'PA');
  assert.throws(() => layered({ federalTo: '2025-12-31', stateStatus: 'withdrawn', withdrawnOn: '2026-01-01' })
    .resolve('layered', pennsylvania), { code: 'rule_withdrawn' });
});

test('a withdrawal with no date still refuses, because the rule may still be in force', () => {
  assert.throws(() => layered({ stateStatus: 'withdrawn' }).resolve('layered', pennsylvania),
    { code: 'rule_withdrawal_unresolved' });
});
