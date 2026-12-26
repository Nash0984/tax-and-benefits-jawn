import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { hasResidentWords, residentFactLabel, residentFactLine, residentFactRequest } from '../public/residentFactWords.js';
import { buildMedicaidRenewalNoticeDraft, residentRenewalRequest } from '../src/programs/medicaidExParteRenewal.js';
import { isMedicaidProgramCode } from '../src/programs/communityEngagementNotice.js';
import { loadPortfolioCatalog } from '../src/rules/portfolioCatalog.js';
import { installedSharedRules } from '../src/rules/shared/release.js';

const packages = loadPortfolioCatalog().list();
const medicaidPackages = packages.filter((item) => isMedicaidProgramCode(item.programCode));
const packageFacts = (items) => items.flatMap((item) => item.requiredFacts).filter((fact) => fact.role !== 'policy_parameter');
const nonMagiFacts = (records) => records
  .filter((record) => record.program === 'medicaid' && record.renewalApplicability?.pathway === 'non_magi')
  .flatMap((record) => record.inputs.map((input) => ({ name: input.fact })));
const releasedFacts = nonMagiFacts(installedSharedRules().list({ program: 'medicaid', renewalPathway: 'non_magi', limit: 1000 }).records);
const databaseFacts = nonMagiFacts(JSON.parse(readFileSync(new URL('../src/database/medicaidRenewalRuleSeed.json', import.meta.url), 'utf8')).records);
const looksLikeCode = (text) => /[a-z][A-Z]|[a-z]_[a-z]/.test(text);

test('every fact a Medicaid renewal can use has resident wording or is marked as an internal check', () => {
  assert.ok(medicaidPackages.length > 50);
  assert.ok(databaseFacts.length >= 10);
  assert.ok(releasedFacts.length >= 20);
  for (const { name } of [...packageFacts(medicaidPackages), ...releasedFacts, ...databaseFacts]) {
    assert.ok(hasResidentWords(name), `${name} needs an entry in public/residentFactWords.js`);
    for (const text of [residentFactRequest(name), residentFactLine(name, true)]) {
      assert.equal(looksLikeCode(text ?? ''), false, `${name}: ${text}`);
    }
  }
});

test('every fact a resident can fill in, for any program, has a plain label', () => {
  const editable = packageFacts(packages).filter((fact) => fact.editableByApplicant);
  assert.ok(editable.length > 500);
  for (const fact of editable) {
    const label = residentFactLabel(fact);
    assert.ok(hasResidentWords(fact.name), fact.name);
    assert.equal(looksLikeCode(label), false, label);
    assert.equal(/cents\)|Cents/.test(fact.name), label.includes('in cents'), `${fact.name} says which unit it takes`);
  }
  assert.equal(residentFactLabel({ name: 'someNew_fact' }), 'Some new fact');
  assert.equal(residentFactLabel({ name: 'someNewFact', label: 'A label from the rule' }), 'A label from the rule');
});

test('a renewal request groups what is needed by why it is needed', () => {
  assert.equal(residentRenewalRequest([
    { item: 'magiIncome', reason: 'conflicting' },
    { item: 'programHouseholdSize', reason: 'missing' },
    { item: 'age', reason: 'missing' },
    { item: 'age', reason: 'invalid_value' },
  ]), [
    'We need some information to finish your Medicaid renewal. Please send us only what is listed here.',
    'We need to know:\n- the people in your household\n- the date of birth of the person renewing',
    'Our records do not match on:\n- your household’s current income',
  ].join('\n\n'));
});

test('a renewal request leaves out what only the agency can settle', () => {
  assert.equal(residentRenewalRequest([
    { item: 'No encoded renewal rule for this group.', reason: 'unsupported_pathway_criteria' },
    { item: 'ssi', reason: 'pathway_rule_not_satisfied' },
    { item: 'otherwiseMandatoryMedicaid', reason: 'missing' },
    { item: 'medicaid_ssi_eligible', reason: 'unverified' },
    { item: 'a_fact_with_no_words_yet', reason: 'missing' },
  ]), null);
});

test('the longest possible renewal request fits in the message box', () => {
  for (const item of medicaidPackages) {
    const text = residentRenewalRequest(packageFacts([item]).map((fact) => ({ item: fact.name, reason: 'missing' })));
    assert.ok((text ?? '').length <= 1000, `${item.programCode}: ${text?.length}`);
  }
});

test('a renewal notice draft gives plain words, even for a review saved before they existed', () => {
  const fact = (factName, value) => ({ factName, value, sourceName: 'your last tax return', observedOn: '2026-12-01',
    verificationStatus: 'verified', reliable: true });
  const draft = buildMedicaidRenewalNoticeDraft({
    pathway: 'magi', effectiveOn: '2026-12-08',
    factProvenance: [fact('annualMagiIncomeCents', 2450000), fact('isPregnant', false), fact('compatThresholdPercent', 10),
      { ...fact('age', 34), verificationStatus: 'unverified' }],
    noticeBasis: {
      verifiedFactsSummary: ['annualMagiIncomeCents: 2450000 (source: your last tax return, observed 2026-12-01)'],
      ruleCitation: '42 CFR § 435.916', ruleReleaseRevision: '0123456789abcdef',
      correctionInstructions: 'Contact your agency.', deliveryBoundary: 'This notice is in your online account only.',
    },
  }, { decision: 'approve' });
  assert.equal(draft.title, 'Your Medicaid is renewed starting December 8, 2026');
  assert.equal(draft.body, [
    'We reviewed your Medicaid renewal and approved it. Your coverage continues from December 8, 2026.', '',
    'Why we approved it:',
    '- Your household’s yearly income, counted by tax-based (MAGI) rules: $24,500.00 (from your last tax return, December 1, 2026)',
    '- Pregnant: No (from your last tax return, December 1, 2026)',
    'The rules we used: 42 CFR § 435.916.', '',
    'If something here is wrong:', 'Contact your agency.', '',
    'Where to find this notice:', 'This notice is in your online account only.',
  ].join('\n'));
  assert.equal(buildMedicaidRenewalNoticeDraft(null, { decision: 'approve' }), null);
});
