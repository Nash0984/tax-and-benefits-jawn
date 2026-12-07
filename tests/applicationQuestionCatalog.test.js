import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { extractApplicationQuestions } from '../scripts/rules/import-jawn-application-questions.mjs';
import { applicationSourceQuestions } from '../src/applications/applicationQuestionCatalog.js';
import { reportedQuestionValue } from '../src/applications/reportedQuestionValues.js';
import { applicationReportedFacts } from '../src/applications/applicationReportedFacts.js';

test('installed first-party question material retains every input and separates applicant, staff, and agency roles', () => {
  const release = JSON.parse(readFileSync(new URL('../rules/application-questions/release.json', import.meta.url)));
  assert.equal(release.extraction.records, release.questions.length + release.extraction.nonQuestionRecords);
  assert.equal(release.questions.length, 139);
  assert.equal(release.source.repository, 'Nash0984/jawnarch');
  assert.match(release.source.revision, /^[a-f0-9]{40}$/);
  for (const { recordHash, audience, ...record } of release.questions) {
    assert.equal(createHash('sha256').update(JSON.stringify(record)).digest('hex'), recordHash);
    assert.ok(['applicant_reported', 'staff_verified', 'agency_policy'].includes(audience));
  }
  const ca = applicationSourceQuestions({ code: 'MEDICAID', jurisdictionCode: 'CA' });
  assert.ok(ca.some(({ source }) => source.recordId === 'medicaid_magi_income_cents'));
  assert.ok(ca.some(({ source }) => source.recordId === 'ca_medicaid_magi_income_cents'));
  assert.equal(ca.some(({ source }) => source.jurisdictionCode === 'MD'), false);
  assert.equal(ca.some(({ source }) => source.recordId === 'medicaid_is_aca_expansion_state'), false,
    'a policy setting must not be asked of an applicant');
  assert.equal(ca.some(({ source }) => source.recordId === 'medicaid_has_continuous_coverage'), false,
    'agency-verified coverage must not be accepted as a verified applicant answer');
  assert.deepEqual(applicationSourceQuestions({ code: 'medicaid', jurisdictionCode: 'ca' })
    .map(({ source }) => source.recordId), ca.map(({ source }) => source.recordId));
});

test('typed reported currency preserves exact cents without rounding or automatic eligibility-fact assignment', () => {
  const field = applicationSourceQuestions({ code: 'SNAP', jurisdictionCode: 'DE' })
    .find(({ source }) => source.recordId === 'snap_gross_earned_income_cents');
  assert.deepEqual(reportedQuestionValue(field, '0.01'), {
    value: 1, unit: 'currency_cents', displayUnit: '$/month', verification: 'applicant_reported',
  });
  assert.equal(reportedQuestionValue(field, '100.10').value, 10010);
  const pregnancy = applicationSourceQuestions({ code: 'MEDICAID', jurisdictionCode: 'CA' })
    .find(({ source }) => source.recordId === 'medicaid_is_pregnant');
  assert.equal(reportedQuestionValue(pregnancy, 'No').value, false);
  assert.equal(reportedQuestionValue(pregnancy, 'Not sure').value, null);
  assert.equal(reportedQuestionValue(pregnancy, 'Not sure').verification, 'unknown');
  assert.throws(() => reportedQuestionValue(pregnancy, 'Unknown token'), { code: 'invalid_benefit_interview' });
  for (const text of ['0.001', '1e3', 'NaN', 'Infinity', '9007199254740992.99']) {
    assert.throws(() => reportedQuestionValue(field, text), { code: 'invalid_benefit_interview' });
  }
  assert.deepEqual(applicationReportedFacts({ requiredFacts: [] }, {
    answers: [{ value: '100.10', source: field.source }],
  }), {}, 'matching an old symbol must not silently turn applicant reports into evaluator facts');
});

test('the question importer reads literal data without executing donor code and fails on nonliteral data', () => {
  const record = { variableKey: 'test_income', variableName: 'Reported income',
    programCode: 'TEST', jurisdictionScope: 'XX', regulatoryCitation: 'Fictional test source',
    dataType: 'currency_cents', unitLabel: '$/month', isInputVariable: true,
    isOutputVariable: false, isThresholdVariable: false };
  const source = `throw new Error('Must never execute'); const TEST_VARIABLES: unknown[] = [${JSON.stringify(record)}];
    const ALL_VARIABLE_SETS = [{label: 'Fictional test', variables: TEST_VARIABLES}];`;
  const revision = 'a'.repeat(40);
  const extracted = extractApplicationQuestions(source, revision);
  assert.equal(extracted.questions.length, 1);
  assert.equal(extracted.questions[0].audience, 'needs_review', 'unreviewed records must not default to applicant questions');
  assert.throws(() => extractApplicationQuestions(
    'const ALL_VARIABLE_SETS = dangerousDatabaseCall();', revision), /unsupported expression/);
  assert.throws(() => extractApplicationQuestions(source, 'not-a-commit'), /source commit/);
});
