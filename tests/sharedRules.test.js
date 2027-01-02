import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { createSharedRuleRelease, installedSharedRules, loadSharedRuleRelease, compileSharedRules, evaluateSharedRules,
  JurisdictionTree, parseJurisdictionTree, SharedRuleError } from '../src/rules/shared/index.js';
import { RULE_HOLDS, ruleHold } from '../src/rules/shared/holds.js';
import { unsettledFields } from '../src/rules/shared/unsettledFields.js';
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
  jurisdiction_code: { value: 'US', unit: 'code', period: 'none' },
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
  assert.equal(release.identity.recordCount, 7812);
  assert.equal(release.identity.versionCount, 9918);
  assert.equal(release.identity.revision, 'c11c49ca5a0b1c4fec2210df5255674b7296d47b');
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
  assert.deepEqual(chipOnly.notYetReviewed, [], 'this rule was read against its source on December 25, 2026');

  const independentlyIncomeEligible = await evaluate(true, true);
  assert.equal(independentlyIncomeEligible.status, 'completed', independentlyIncomeEligible.message);
  assert.equal(independentlyIncomeEligible.values[ruleId], true);

  assert.equal(chipOnly.reviewMark, undefined);

  const release = installedSharedRules();
  const resolved = release.resolve(ruleId, { program: 'wic', jurisdiction: 'PA', on: '2025-06-23' });
  assert.equal(resolved.record.agency, 'Pennsylvania Department of Health');
  assert.ok(resolved.version.legal_basis.some((source) => source.locator === 'C.5.h'
    && source.quote === 'Children’s Health Insurance Program (CHIP) does not make a participant or family adjunctively eligible.'));
});

test('NYC child care assistance (CCAP/CCDF) uses 85% SMI effective October 1, 2023', () => {
  const release = installedSharedRules();
  const ccdfScope = { program: 'child-care-assistance-ccdf', jurisdiction: 'NYC', on: '2026-06-01' };
  const basis = release.resolve('workbook.ccdf-config.income-limit-basis.nyc', ccdfScope);
  const pct = release.resolve('workbook.ccdf-config.income-limit-pct.nyc', ccdfScope);

  assert.equal(basis.version.value, 'SMI');
  assert.equal(basis.version.effective.from, '2023-10-01');
  assert.equal(basis.version.evidence.verified_at, '2026-12-15');
  assert.ok(basis.version.legal_basis.some((source) => source.url.endsWith('/26-OCFS-INF-06.pdf')
    && source.quote.includes('85% of the SMI')));

  assert.equal(pct.version.value, 85);
  assert.equal(pct.version.effective.from, '2023-10-01');
  assert.equal(pct.version.evidence.verified_at, '2026-12-15');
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
      federal_poverty_level: { value: 100000, unit: 'cents', period: 'month' },
      gross_monthly_income: { value: monthlyGrossIncome, unit: 'cents', period: 'month' },
      elderly_or_disabled: { value: Boolean(flags.agedOrDisabled), unit: 'bool', period: 'none' },
      dependent_care_costs: { value: flags.dependentCare ? 20000 : 0, unit: 'cents', period: 'month' },
      hh_has_earned_income: { value: Boolean(flags.earnedIncome), unit: 'bool', period: 'none' },
      sanctioned_or_disqualified_member: { value: Boolean(flags.sanctioned), unit: 'bool', period: 'none' },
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

  // Sanctioned/IPV households fall back to 130% FPL even with earned income
  assert.equal((await check(140000, { earnedIncome: true, sanctioned: true })).values[ruleId], false);
  assert.equal((await check(130000, { earnedIncome: true, sanctioned: true })).values[ruleId], true);

  // A household with an aged or disabled member has no gross income test (7 CFR 273.9(a)),
  // so a sanctioned member does not add one.
  assert.equal((await check(300000, { agedOrDisabled: true, sanctioned: true })).values[ruleId], true);
});

test('every dated first-party rule version resolves, except the known unresolved ones', () => {
  const release = installedSharedRules();
  const manifest = JSON.parse(readFileSync(new URL('../rules/shared/manifest.json', import.meta.url), 'utf8'));
  // Counts belong to the pinned release. An unresolved rule cannot be used in a determination,
  // so a new release must account for every one.
  const outcomes = {};
  for (const entry of manifest.records) {
    const record = JSON.parse(readFileSync(join(sharedRulesDirectory, entry.path), 'utf8'));
    for (const version of record.versions) {
      if (!['active', 'retired'].includes(version.status)
        || typeof version.effective?.from !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(version.effective.from)) continue;
      let outcome = 'resolved';
      try {
        const found = release.resolve(record.id, {
          program: record.program, jurisdiction: record.jurisdiction, on: version.effective.from,
        });
        assert.equal(found.record.id, record.id);
      } catch (error) {
        assert.ok(error instanceof SharedRuleError, `${record.id} must fail as a typed rule error`);
        outcome = error.code;
      }
      const key = `${version.status} ${outcome}`;
      outcomes[key] = (outcomes[key] ?? 0) + 1;
    }
  }
  assert.deepEqual(outcomes, {
    'active resolved': 9455, 'active authority_required': 9, 'retired rule_not_available': 405, 'retired rule_expired': 2,
  });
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
  assert.equal(result.evidence.release.revision, 'c11c49ca5a0b1c4fec2210df5255674b7296d47b');
  const grossLimit = result.evidence.rules.find(({ record }) => record.id === 'snap.param.gross-limit');
  assert.equal(grossLimit.record.agency, 'USDA Food and Nutrition Service');
  const version = grossLimit.record.versions[grossLimit.versionIndex];
  assert.ok(version.legal_basis.some((source) => source.role === 'sets' && source.quote));
});

test('SNAP limits outside the 48 States use that place\u2019s own figures, and an unlisted place gets no answer', async () => {
  const release = installedSharedRules();
  const value = (raw, unit) => ({ value: raw, unit, period: 'none' });
  const run = (target, given) => evaluateSharedRules({ scope: { ...scope, on: '2026-12-01' }, targets: [target], facts: given });
  // The expected amounts are the worked examples that the release carries with each rule.
  let checked = 0;
  for (const target of ['snap.l10', 'snap.l13', 'snap.l31']) {
    const { record: rule } = release.resolve(target, scope);
    for (const example of rule.tests) {
      const { hh, jurisdiction_code: place } = example.facts;
      const result = await evaluateSharedRules({ scope: { ...scope, on: example.on }, targets: [target],
        facts: { hh: value(hh, 'count'), jurisdiction_code: value(place, 'code') } });
      assert.equal(result.status, 'completed', `${target} ${example.name}: ${result.message}`);
      assert.equal(result.values[target], example.expect, `${target} ${example.name}`);
      checked++;
    }
  }
  assert.ok(checked >= 15, `${checked} worked examples`);

  const grossTest = (place) => run('snap.gross-fail', { ...facts(200000), jurisdiction_code: value(place, 'code') });
  assert.equal((await grossTest('PA')).values['snap.gross-fail'], true, '$2,000 is over $1,729 for one person');
  assert.equal((await grossTest('AK')).values['snap.gross-fail'], false, '$2,000 is under $2,162 for one person in Alaska');
  assert.equal((await grossTest('GU')).values['snap.gross-fail'], true, 'Guam uses the 48-State limit');

  const unlisted = await grossTest('ZZ');
  assert.equal(unlisted.status, 'needs_attention');
  assert.equal(unlisted.code, 'place_not_covered');
  assert.equal(unlisted.values, null);

  const { jurisdiction_code: _place, ...noPlace } = facts();
  const missing = await run('snap.gross-fail', noPlace);
  assert.equal(missing.code, 'missing_fact');
  assert.equal(missing.values, null);
});

test('a place lookup without a named place at every level is refused', async () => {
  const table = { ...record('by-place', null), kind: 'parameter', unit: 'json',
    versions: [{ ...testSourceEvidence(), status: 'active', effective: { from: '2020-01-01' }, value: { AK: 200, HI: { '1': 5 } } }] };
  const lookup = { op: 'geoLookup', table: 'by-place', levels: ['state'], keys: { state: { fact: 'place' } } };
  const release = fixtureRelease([table, record('figure', lookup), record('people', { op: 'mul', args: [{ fact: 'size' }, lookup] }),
    record('no-key', { op: 'geoLookup', table: 'by-place', levels: ['state'] }), record('typed-in', { ...lookup, keys: { state: 'AK' } })]);
  const place = { place: { value: 'AK', unit: 'code', period: 'none' } };
  const size = { size: { value: 3, unit: 'count', period: 'none' } };
  const run = (target, given) => evaluateSharedRules({ scope, targets: [target], facts: given }, { release });
  assert.equal((await run('figure', place)).values.figure, 200);
  assert.equal((await run('people', { ...place, ...size })).values.people, 600);
  assert.equal((await run('no-key', {})).code, 'unsupported_expression');
  assert.equal((await run('typed-in', {})).code, 'unsupported_lookup');
  assert.equal((await run('figure', { place: { value: 'toString', unit: 'code', period: 'none' } })).code, 'place_not_covered');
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
  const ended = record('historic', 123);
  ended.versions[0].effective.to = '2025-12-31';
  const historical = fixtureRelease([ended]);
  assert.equal(historical.resolve('historic', { ...scope, on: '2025-01-01' }).record.id, 'historic');
  assert.throws(() => historical.resolve('historic', scope), { code: 'rule_expired' });
});

test('a retired rule never answers, even inside its own period', async () => {
  const release = installedSharedRules();
  // The $464 heating and cooling allowance was one jurisdiction's amount and was retired as a default.
  for (const jurisdiction of ['US', 'IL', 'CA', 'TX']) {
    assert.throws(() => release.resolve('register.hcsua-cents.default.us', { program: 'snap', jurisdiction, on: '2026-11-01' }),
      { code: 'rule_not_available' }, jurisdiction);
  }
  const retired = record('withdrawn-default', 46400);
  retired.versions[0].status = 'retired';
  const fixture = fixtureRelease([retired]);
  assert.throws(() => fixture.resolve('withdrawn-default', scope), { code: 'rule_not_available' });
  const result = await evaluateSharedRules({ scope, targets: ['withdrawn-default'], facts: {} }, { release: fixture });
  assert.equal(result.status, 'needs_attention'); assert.equal(result.code, 'rule_not_available'); assert.equal(result.values, null);
});

test('a figure that is wrong for some people is held for staff, with the reason', async () => {
  const release = installedSharedRules();
  for (const hold of RULE_HOLDS) {
    const heldScope = { program: hold.program, jurisdiction: hold.place ?? hold.jurisdiction, on: '2026-12-26' };
    // If this fails after a new release, the figure was corrected or removed, so remove its hold.
    assert.throws(() => release.resolve(hold.id, heldScope), (error) => {
      assert.equal(error.code, 'rule_on_hold', hold.id);
      assert.equal(error.message, hold.reason);
      assert.equal(error.details.staffReviewRequired, true);
      assert.match(error.details.source.url, /^https:\/\//);
      return true;
    });
    const result = await evaluateSharedRules({ scope: heldScope, targets: [hold.id], facts: {} });
    assert.equal(result.status, 'needs_attention'); assert.equal(result.code, 'rule_on_hold');
    assert.equal(result.message, hold.reason); assert.equal(result.values, null);
  }
});

test('a hold matches one wrong figure from its first wrong day, and a corrected figure answers', () => {
  const hold = { id: 'limits', program: 'medicaid', jurisdiction: 'NV', field: 'pregnancy', value: 160, from: '2024-01-01' };
  const held = (value, on, changes = {}) => ruleHold({ id: 'limits', program: 'medicaid', jurisdiction: 'NV', ...changes },
    { value: { pregnancy: value } }, { on, holds: [hold] });
  assert.equal(held(160, '2023-12-31'), null);
  assert.equal(held(160, '2024-01-01'), hold);
  assert.equal(held(200, '2026-12-26'), null);
  assert.equal(held(160, '2026-12-26', { jurisdiction: 'AZ' }), null);
});

test('the national TANF immigration answer is held for Texas, where the Texas records answer', () => {
  const release = installedSharedRules();
  const id = 'immigration.tanf.status-answer';
  const at = (jurisdiction) => ({ program: 'tanf', jurisdiction, on: '2026-12-26' });
  assert.throws(() => release.resolve(id, at('TX')), (error) => error.code === 'rule_on_hold' && /first years after they entered/.test(error.message));
  assert.ok(release.resolve(id, at('US')).version.logic);
  assert.ok(release.resolve(id, at('AZ')).version.logic);
  const answer = (record, status) => release.resolve(record, at('TX')).version.logic.cases
    .find(({ when }) => when.args[1] === status).then;
  assert.equal(answer(`${id}-lprh-and-7-more.tx`, 'ref'), 'S');
  assert.equal(answer(`${id}-cofa.tx`, 'cofa'), 'U');
});

test('the business mileage rate follows the day the miles were driven, and has its own 2027 rate', () => {
  const release = installedSharedRules();
  const id = 'federal.standard-mileage-rate.business-use';
  const on = (day) => ({ program: 'self-employment-tax', jurisdiction: 'US', on: day });
  assert.equal(release.resolve(id, on('2026-06-30')).version.value.cents_per_mile, 72.5);
  assert.equal(release.resolve(id, on('2026-07-01')).version.value.cents_per_mile, 76);
  assert.equal(release.resolve(id, on('2027-01-01')).version.value.cents_per_mile, 76.5);
  assert.throws(() => release.resolve(id, on('2028-01-01')), { code: 'rule_expired' });
});

test('a lawsuit never changes the answer, and a court order that covers everyone stops it from its own date', () => {
  const release = installedSharedRules();
  const id = 'snap.qc.obbb-abawd-misapplication-exclusion-end';
  const on = (day) => release.resolve(id, { program: 'snap', jurisdiction: 'US', on: day }).version;
  // The court set the first end date aside on September 17, 2026. USDA set the next one on November 19.
  assert.equal(on('2026-09-16').value, '2025-11-01');
  assert.deepEqual(on('2026-09-16').legal_status.steps.map(({ state }) => state), ['final', 'challenged', 'stopped']);
  for (const day of ['2026-09-17', '2026-11-18']) assert.throws(() => on(day), { code: 'rule_stopped_by_court' });
  assert.equal(on('2026-11-19').value, '2027-04-02');
  const rule = (...steps) => {
    const plain = record('limit', { op: 'add', args: [100, 50] }, 'count', 'none');
    if (steps.length) plain.versions[0].legal_status = { checked_on: '2026-12-26', steps };
    return compileSharedRules({ release: fixtureRelease([plain]), scope, targets: ['limit'], facts: {} }).smtlib;
  };
  const step = (state, extra) => ({ state, on: '2020-01-01', citation: 'Order 1', url: 'https://court.example.gov/1', ...extra });
  assert.equal(rule(step('final'), step('challenged')), rule());
  assert.throws(() => rule(step('stopped', { on: scope.on, covers: 'everyone' })), { code: 'rule_stopped_by_court' });
});

test('Nevada’s Medicaid pregnancy limit follows CMS’s approvals, before the 5 point disregard', () => {
  const release = installedSharedRules();
  const on = (day) => ({ program: 'medicaid', jurisdiction: 'NV', on: day });
  const limit = (day) => release.resolve('medicaid.magi-income-standards.nv', on(day)).version.value.medicaid_pregnant_women;
  assert.deepEqual(['2023-12-31', '2024-01-01', '2025-06-30', '2025-07-01', '2026-12-26'].map(limit), [160, 185, 185, 200, 200]);
  // The table holds the limit alone. The income test is the one place that adds the disregard.
  const incomeTest = release.resolve('medicaid.magi-income-at-or-under-standard', on('2026-12-26')).version.logic;
  const disregard = { op: 'if', args: [{ fact: 'group_has_highest_income_standard' }, 5, 0] };
  assert.equal(JSON.stringify(incomeTest).split(JSON.stringify(disregard)).length - 1, 1);
});

test('the pregnancy programs beyond Medicaid say which parts their sources leave open', () => {
  const release = installedSharedRules();
  const read = (jurisdiction) => {
    const { record, version } = release.resolve(`pregnancy.coverage-beyond-medicaid.${jurisdiction.toLowerCase()}`,
      { program: 'chip', jurisdiction, on: '2026-12-26' });
    return unsettledFields(record, version);
  };
  assert.deepEqual(read('AL'), [{ field: 'programs[0].immigration_status_rule', state: 'sources disagree' }]);
  assert.deepEqual(read('KY'), [{ field: 'programs[0].cost', state: 'unknown' }]);
  assert.deepEqual(read('OK'), []);
  const table = release.resolve('medicaid.magi-income-standards.nv', { program: 'medicaid', jurisdiction: 'NV', on: '2026-12-26' });
  assert.equal(table.version.value.chip_pregnant_women, null);
  assert.deepEqual(unsettledFields(table.record, table.version), [], 'in this table a null means the group is not covered');
});

test('a children’s limit that depends on age or county gives the right figure, or says which facts are missing', async () => {
  const release = installedSharedRules();
  const mcap = 'born_to_a_mother_in_the_medi_cal_access_program';
  const fact = { age: (value) => ({ value, unit: 'count', period: 'none' }), county_fips: (value) => ({ value, unit: 'code', period: 'none' }),
    [mcap]: (value) => ({ value, unit: 'bool', period: 'none' }) };
  const california = [
    [{ age: 7, county_fips: '06037' }, 266], [{ age: 7, county_fips: '06081' }, 322], [{ age: 18, county_fips: '06075' }, 322],
    [{ age: 1, county_fips: '06085' }, 322], [{ age: 1, county_fips: '06037', [mcap]: true }, 322],
    [{ age: 1, county_fips: '06037', [mcap]: false }, 266], [{ age: 2, county_fips: '06037' }, 266],
    [{}, ['age', mcap, 'county_fips']], [{ age: 7 }, [mcap, 'county_fips']], [{ age: 1, county_fips: '06037' }, [mcap]],
  ];
  const newMexico = [[{ age: 5 }, 300], [{ age: 6 }, 240], [{ age: 18 }, 240], [{}, ['age']]];
  for (const [id, program, jurisdiction, cases] of [
    ['register.chip-child-magi-limit-bps.default.ca', 'chip', 'CA', california],
    ['workbook.chip-income-limit.fpl-pct.ca', 'chip', 'CA', california],
    ['register.chip-child-magi-limit-bps.default.nm', 'chip', 'NM', newMexico],
    ['workbook.yaml.medicaid-children-income-limit-fpl-pct.nm', 'medicaid', 'NM', newMexico],
    ['workbook.yaml.medicaid-children-income-limit-fpl-pct.fl', 'medicaid', 'FL', [[{ age: 0 }, 206], [{ age: 1 }, 210], [{}, ['age']]]],
    ['workbook.yaml.medicaid-children-income-limit-fpl-pct.mn', 'medicaid', 'MN', [[{ age: 1 }, 288], [{ age: 2 }, 280], [{}, ['age']]]],
  ]) {
    const limitScope = { program, jurisdiction, on: '2026-12-26' };
    assert.equal(Object.hasOwn(release.resolve(id, limitScope).version, 'value'), false, `${id} has no one figure`);
    for (const [given, expected] of cases) {
      const facts = Object.fromEntries(Object.entries(given).map(([name, item]) => [name, fact[name](item)]));
      const result = await evaluateSharedRules({ scope: limitScope, targets: [id], facts });
      const label = `${id} ${JSON.stringify(given)}`;
      if (Array.isArray(expected)) {
        assert.equal(result.code, 'missing_fact', label); assert.equal(result.values, null, label);
        assert.equal(result.details.staffReviewRequired, true, label);
        assert.deepEqual(result.details.missing.map((item) => item.fact).sort(), expected, label);
      } else {
        assert.equal(result.status, 'completed', `${label} ${result.message}`);
        assert.equal(Number(result.values[id].exact), expected, label);
      }
    }
  }
});

test('a fact is skipped only when the others settle the condition it belongs to', async () => {
  const under2 = { op: 'lt', args: [{ fact: 'age' }, 2] };
  const release = fixtureRelease([
    record('limit', { op: 'if', args: [{ op: 'and', args: [under2, { fact: 'newborn' }] }, 322, 266] }, 'percent', 'none'),
    record('either', { op: 'if', args: [{ op: 'or', args: [under2, { fact: 'newborn' }] }, 322, 266] }, 'percent', 'none'),
    record('gate', { op: 'and', args: [under2, { fact: 'newborn' }] }, 'bool', 'none'),
  ]);
  const age = (value) => ({ age: { value, unit: 'count', period: 'none' } });
  const run = (id, facts) => evaluateSharedRules({ scope, targets: [id], facts }, { release });
  assert.equal(Number((await run('limit', age(7))).values.limit.exact), 266);
  assert.equal((await run('limit', age(1))).code, 'missing_fact');
  assert.equal(Number((await run('either', age(1))).values.either.exact), 322);
  assert.equal((await run('either', age(7))).code, 'missing_fact');
  assert.equal((await run('gate', age(7))).code, 'missing_fact', 'an eligibility answer always needs every fact');
});

test('the overall Medicaid test lists every fact it still needs, status and Social Security number included', async () => {
  const medicaid = { program: 'medicaid', jurisdiction: 'US', on: '2026-12-26' };
  const facts = Object.fromEntries(['medicaid_category_ok', 'medicaid_income_ok', 'medicaid_residency_ok']
    .map((name) => [name, { value: true, unit: 'bool', period: 'none' }]));
  const result = await evaluateSharedRules({ scope: medicaid, targets: ['fr-us-medicaid-overall-eligible-gate'], facts });
  assert.equal(result.code, 'missing_fact'); assert.equal(result.values, null);
  const missing = result.details.missing.map(({ fact }) => fact);
  for (const name of ['us_citizen_or_national', 'citizenship_or_immigration_status_is_verified', 'social_security_number_furnished']) {
    assert.ok(missing.includes(name), name);
  }
  assert.equal(missing.includes('medicaid_income_ok'), false, 'a supplied fact is not listed');
});

test('Oklahoma child care amounts and Texas Medicaid disregards stop until new ones are published', () => {
  const release = installedSharedRules();
  const sizes = ['1', '2', '3', '4', '5', '6', '7', '8'].map((size) => `hh-size-${size}`);
  for (const [id, program, jurisdiction, last, first] of [
    ['ccdf.income-and-copayment-standards.ok', 'child-care-assistance-ccdf', 'OK', '2027-01-31', '2027-02-01'],
    ...[...sizes, 'each-additional'].map((size) =>
      [`register.medicaid-magi-disregard-cents.${size}.tx`, 'medicaid', 'TX', '2027-02-28', '2027-03-01']),
  ]) {
    assert.ok(release.resolve(id, { program, jurisdiction, on: last }).version.value, id);
    assert.throws(() => release.resolve(id, { program, jurisdiction, on: first }), { code: 'rule_expired' }, id);
  }
});

test('an unemployment amount that ended with 2026 is refused in 2027 until a new one is published', () => {
  const release = installedSharedRules();
  for (const [jurisdiction, figure] of [['IL', 'maximum-weekly-benefit-amount'], ['NE', 'maximum-weekly-benefit-amount'],
    ['TN', 'taxable-wage-base-employer-ui-tax']]) {
    const id = `drive.fact-register.${figure}.${jurisdiction.toLowerCase()}`;
    const on = (day) => ({ program: 'unemployment-insurance', jurisdiction, on: day });
    assert.ok(release.resolve(id, on('2026-12-31')).version.value, `${jurisdiction} has a 2026 figure`);
    assert.throws(() => release.resolve(id, on('2027-01-01')), { code: 'rule_expired' }, jurisdiction);
  }
  const utah = release.resolve('drive.fact-register.maximum-weekly-benefit-amount.ut',
    { program: 'unemployment-insurance', jurisdiction: 'UT', on: '2027-01-01' });
  assert.equal(utah.version.value, 83800, 'Utah published its 2027 figure');
  const nm = release.resolve('drive.fact-register.taxable-wage-base-employer-ui-tax.nm',
    { program: 'unemployment-insurance', jurisdiction: 'NM', on: '2027-01-01' });
  assert.equal(nm.version.value, 3600000, 'New Mexico published its 2027 figure');
});

test('an expired rule at one jurisdiction level does not block a current rule at another', () => {
  const at = (jurisdiction, value, effective, authority) => ({
    ...record('limit', value), jurisdiction, kind: 'parameter', ...(authority ? { authority } : {}),
    versions: [{ ...testSourceEvidence(), status: 'active', effective, value }],
  });
  const ended = { from: '2020-01-01', to: '2025-09-30' };
  const open = { from: '2020-01-01' };
  const option = { type: 'option', replaces: 'limit' };
  const release = (...records) => createSharedRuleRelease(records.map((row, i) => ({
    record: row, source: { repository: 'test', revision: 'test', path: `level-${i}.json`, sha256: String(i) },
  })), { revision: 'fictional-levels' }, jurisdictionTree);
  const pennsylvaniaScope = { program: 'snap', jurisdiction: 'PA', on: '2026-11-01' };
  assert.equal(release(at('US', 1, ended), at('PA', 2, open, option)).resolve('limit', pennsylvaniaScope).version.value, 2);
  assert.equal(release(at('US', 1, open), at('PA', 2, ended, option)).resolve('limit', pennsylvaniaScope).version.value, 1);
  assert.throws(() => release(at('US', 1, ended), at('PA', 2, ended, option)).resolve('limit', pennsylvaniaScope),
    (error) => error.code === 'rule_expired' && error.details.jurisdiction === 'PA');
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
  assert.equal(unverifiedRelease.resolve('unverified', scope).version.logic.expr, 20);
  const overdue = record('overdue', 21);
  delete overdue.versions[0].evidence.verified_at;
  delete overdue.versions[0].evidence.verified_by;
  overdue.versions[0].evidence.review_due_on = '2026-01-01';
  assert.throws(() => fixtureRelease([overdue]).resolve('overdue', scope, '2026-12-23'), { code: 'rule_review_due' });
  const ended = record('ended', 22);
  delete ended.versions[0].evidence.verified_at;
  ended.versions[0].effective = { from: '2020-01-01', to: '2025-12-31' };
  assert.throws(() => fixtureRelease([ended]).resolve('ended', scope), { code: 'rule_expired' });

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
  assert.equal(listed.json.release.recordCount, 7812);
  assert.equal(listed.json.records[0].sourceStatus, 'valid');
  const read = await call('/api/shared-rules/resolve', { method: 'POST',
    body: { ruleId: 'snap.gross-fail', scope } });
  assert.equal(read.status, 200, read.text);
  assert.equal(read.json.record.id, 'snap.gross-fail');
  assert.equal(read.json.legalCoverageVerified, false);
  assert.equal(read.json.needsFacts.code, 'facts_required');
  const figure = await call('/api/shared-rules/resolve', { method: 'POST',
    body: { ruleId: 'snap.param.gross-limit', scope } });
  assert.equal(figure.json.needsFacts, undefined, 'a plain figure needs no facts');
  assert.equal(figure.json.unsettled, undefined);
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
