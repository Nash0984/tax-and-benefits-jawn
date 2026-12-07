import assert from 'node:assert/strict';
import test from 'node:test';
import { applicationProgramCatalog } from '../src/applications/applicationProgramCatalog.js';
import { applicationFormFields } from '../src/applications/applicationFormCatalog.js';
import { applicationReportedFacts } from '../src/applications/applicationReportedFacts.js';
import { loadPortfolioCatalog } from '../src/rules/portfolioCatalog.js';
import { familyForSourceProgram } from '../src/programs/programFamilies.js';
import { normalizeDraft } from '../src/resident/benefitInterviewValidation.js';
import { caseAnswers } from '../src/resident/benefitInterviewRecords.js';
import { fieldApplies, nextInterviewStep, interviewFieldsAtStep } from '../public/application-navigation.js';

const policyDate = '2026-11-21';

test('every current source scope is represented as available or explicitly unresolved across the installed catalog', () => {
  const catalog = loadPortfolioCatalog();
  const current = catalog.list().filter(({ current: active }) => active);
  const jurisdictions = new Set(current.map(({ jurisdictionCode }) => jurisdictionCode));
  for (const stateCode of jurisdictions) {
    const { availablePrograms, unavailablePrograms } = applicationProgramCatalog({ stateCode, catalog, policyDate });
    assert.equal(new Set(availablePrograms.map(({ code }) => code.toUpperCase())).size, availablePrograms.length);
    for (const source of current.filter(({ jurisdictionCode }) => jurisdictionCode.toUpperCase() === stateCode.toUpperCase())) {
      const familyId = familyForSourceProgram(source.programCode) ?? source.programCode;
      assert.ok(availablePrograms.some(({ code }) => code.toUpperCase() === familyId.toUpperCase())
        || unavailablePrograms.some(({ programCode, reason }) => programCode.toUpperCase() === familyId.toUpperCase() && reason),
      `Source ${source.id} was omitted for ${stateCode}`);
    }
    const lower = applicationProgramCatalog({ stateCode: stateCode.toLowerCase(), catalog, policyDate });
    assert.deepEqual(lower.availablePrograms, availablePrograms, 'jurisdiction casing must not exclude valid material');
  }
  const oregon = applicationProgramCatalog({ stateCode: 'OR', catalog, policyDate });
  assert.ok(oregon.availablePrograms.some(({ code }) => code === 'MEDICAID'));
  assert.ok(oregon.availablePrograms.some(({ code }) => code === 'TANF'));
});

test('conflicting sources are not silently selected, merged, or treated as adverse decisions', () => {
  const catalog = loadPortfolioCatalog();
  const result = applicationProgramCatalog({ stateCode: 'DE', catalog, policyDate, bindings: [] });
  assert.equal(result.availablePrograms.some(({ code }) => code === 'SNAP'), false);
  assert.ok(result.unavailablePrograms.some(({ programCode, reason }) => programCode === 'SNAP' && reason));
  const expired = applicationProgramCatalog({
    stateCode: 'DE', catalog, policyDate,
    snapInterviewPolicy: { forDate: () => null },
  });
  assert.ok(expired.availablePrograms.some(({ code }) => code === 'MEDICAID'));
  assert.ok(expired.unavailablePrograms.some(({ programCode }) => programCode === 'SNAP'));
});

test('program selection precedes relevant questions, and unrelated health questions are not collected or filed', () => {
  const fields = applicationFormFields([], { get: () => null });
  const settings = { fields, steps: ['Choose programs', 'About you', 'Household', 'Income', 'Housing', 'Health', 'Questions', 'Review'],
    programSelectionStep: 0 };
  assert.equal(nextInterviewStep(settings, 0, ['SNAP']), 1);
  assert.equal(nextInterviewStep(settings, 4, ['SNAP']), 6);
  assert.equal(nextInterviewStep(settings, 4, ['MEDICAID']), 5);
  assert.equal(nextInterviewStep(settings, 5, ['MEDICAID']), 7);
  assert.equal(nextInterviewStep(settings, 7, ['MEDICAID'], -1), 5);
  assert.equal(interviewFieldsAtStep(settings, 5, ['LIHEAP']).length, 0);
  assert.equal(caseAnswers({ currentHealthInsurance: 'Yes' }, 'LIHEAP', fields).length, 0);
  assert.equal(caseAnswers({ currentHealthInsurance: 'Yes' }, 'MEDICAID', fields).length, 1);
  const childOnlyHousehold = normalizeDraft({ version: 1, step: 2,
    answers: { householdSize: '1', children: '1' }, programs: ['SNAP'], identityProofCaseId: null },
  [{ code: 'SNAP' }], fields);
  assert.equal(childOnlyHousehold.answers.children, '1');
});

test('scoped declared questions validate and preserve source identity without accepting policy parameters as answers', () => {
  const source = {
    id: 'fictional-unit-test-source', hash: 'fictional-unit-test-revision',
    programCode: 'test_childcare', jurisdictionCode: 'XX',
    requiredFacts: [
      { name: 'programHouseholdSize', type: 'Int', label: 'People applying for child care', editableByApplicant: true, minimum: 1 },
      { name: 'receivedIncome', type: 'Bool', label: 'Did anyone receive income?', editableByApplicant: true },
      { name: 'localDeduction', type: 'Int', label: 'Local deduction', editableByApplicant: false },
      { name: 'unknownUnits', type: 'Int', editableByApplicant: true },
    ],
  };
  const programs = [{ code: 'CCDF', packageId: source.id, name: 'Child-care assistance' }];
  const fields = applicationFormFields(programs, { get: () => source });
  const sizeKey = 'program:CCDF:programHouseholdSize';
  const boolKey = 'program:CCDF:receivedIncome';
  assert.equal(fields.filter(({ source: lineage }) => lineage).length, 2);
  assert.equal(fields.some(({ key }) => /localDeduction|unknownUnits/.test(key)), false);
  const body = { version: 1, step: 6, answers: { [sizeKey]: '3', [boolKey]: 'No' },
    programs: ['CCDF'], identityProofCaseId: null };
  const normalized = normalizeDraft(body, programs, fields);
  const scopedAnswers = caseAnswers(normalized.answers, 'CCDF', fields);
  assert.equal(scopedAnswers[0].source.packageHash, source.hash);
  assert.deepEqual(applicationReportedFacts(source, { answers: scopedAnswers }),
    { programHouseholdSize: 3, receivedIncome: false });
  assert.deepEqual(caseAnswers(normalized.answers, 'SNAP', fields), []);
  assert.ok(fieldApplies(fields.find(({ key }) => key === sizeKey), ['CCDF']),
    'the source program code is provenance, not the applicant selection code');
  assert.throws(() => normalizeDraft({ ...body, answers: { [sizeKey]: '0' } }, programs, fields),
    { code: 'invalid_benefit_interview' });
  assert.throws(() => normalizeDraft({ ...body, answers: { [sizeKey]: '3.5' } }, programs, fields),
    { code: 'invalid_benefit_interview' });
  assert.throws(() => normalizeDraft({ ...body, answers: { localDeduction: '100' } }, programs, fields),
    { code: 'invalid_benefit_interview' });
  assert.throws(() => applicationReportedFacts({ ...source, hash: 'changed' }, { answers: scopedAnswers }),
    { code: 'application_question_changed' });
});
