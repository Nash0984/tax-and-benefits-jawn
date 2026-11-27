// Pay read from documents goes through the same monthly conversion as payroll sources and the MCP tool: weekly pay
// times 4.3 and every-two-weeks pay times 2.15 (7 CFR 273.10(c)(2)(i)), an unknown frequency staying unknown. The
// monthly figures are suggestions only; nothing counts until a caseworker confirms the amount.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { evaluateExtractionCandidate, monthlyEquivalentsForCandidate } from '../src/income/incomeEvidence.js';
import { runZ3 } from '../src/rules/z3Engine.js';
import { startTestServer } from './helpers/startTestServer.js';

const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');
const item = (grossPayCents, payFrequency, extra = {}) => ({ documentIndex: 0, grossPayCents, payFrequency,
  payPeriodStart: '2026-10-01', payPeriodEnd: '2026-10-07', payDate: null, confidence: 0.9, pageNumber: 1, ...extra });
const candidate = (...items) => ({ schemaVersion: 'income-extraction-v1', items });
const OUTCOMES = ['verified', 'conflict', 'unknown'];

test('weekly pay is multiplied by 4.3 and every-two-weeks pay by 2.15, and each figure is unconfirmed', () => {
  const [weekly, biweekly, semimonthly, monthly] = monthlyEquivalentsForCandidate(candidate(
    item(50000, 'weekly'), item(100000, 'biweekly'), item(100000, 'semimonthly'), item(123456, 'monthly'),
  ));
  assert.equal(weekly.status, 'converted');
  assert.equal(weekly.monthlyCents, 215000);
  assert.equal(weekly.monthlyWholeDollars, 2150);
  assert.equal(weekly.method, 'federal_multipliers');
  assert.match(weekly.citation, /273\.10\(c\)\(2\)\(i\)/);
  assert.equal(biweekly.monthlyCents, 215000);
  assert.equal(semimonthly.monthlyCents, 200000);
  assert.equal(monthly.monthlyCents, 123456);
  for (const figure of [weekly, biweekly, semimonthly, monthly]) assert.equal(figure.confirmed, false);
});

test('cents stay exact: the cent and the dollar are each rounded once from the exact product', () => {
  const [odd] = monthlyEquivalentsForCandidate(candidate(item(33333, 'weekly'))); // 333.33 x 4.3 = 1433.319
  assert.equal(odd.monthlyCents, 143332);
  assert.deepEqual(odd.exactMonthlyCents, { numerator: 1433319, denominator: 10 });
  assert.equal(odd.monthlyWholeDollars, 1433);
});

test('an unknown pay frequency stays unknown, and pay too large to convert exactly is unknown, never a guess', () => {
  const [unknown, huge] = monthlyEquivalentsForCandidate(candidate(item(50000, 'unknown'), item(Number.MAX_SAFE_INTEGER, 'weekly')));
  assert.equal(unknown.status, 'unknown');
  assert.equal(unknown.monthlyCents, null);
  assert.equal(huge.status, 'unknown');
  assert.equal(huge.monthlyWholeDollars, null);
  assert.match(huge.reason, /too large/);
});

test('one weekly pay stub is compared with the report after conversion, and Z3 agrees', async () => {
  for (const [reportedMonthlyIncome, status, reasonCode] of [
    [2150, 'unknown', 'extraction_candidate_requires_human_review'],
    [2000, 'conflict', 'reported_amount_mismatch'],
  ]) {
    const facts = { reportedMonthlyIncome, candidate: candidate(item(50000, 'weekly')) };
    const reference = evaluateExtractionCandidate(facts);
    assert.equal(reference.status, status, String(reportedMonthlyIncome));
    assert.equal(reference.reasonCode, reasonCode);
    assert.equal(reference.checks.find((check) => check.id === 'reported_amount_match').passed, status !== 'conflict');
    assert.equal(reference.checks.find((check) => check.id === 'human_confirmation').passed, false);
    assert.equal(reference.monthlyEquivalents[0].monthlyWholeDollars, 2150);
    const solved = await runZ3({ kind: 'candidate', facts, rules: null });
    assert.equal(solved.status, 'sat');
    assert.equal(OUTCOMES[solved.model.outcome_code], status);
  }
});

test('a converted amount above the agency policy limit is outside policy, and Z3 agrees', async () => {
  const policy = { id: 'synthetic-income-policy', maximumMonthlyAmount: 2000 };
  for (const facts of [
    { reportedMonthlyIncome: 1500, candidate: candidate(item(50000, 'weekly')) }, // $2,150 a month after conversion
    { reportedMonthlyIncome: 1500, candidate: candidate(item(Number.MAX_SAFE_INTEGER, 'weekly')) }, // cannot be converted
  ]) {
    const reference = evaluateExtractionCandidate(facts, policy);
    assert.equal(reference.status, 'unknown');
    assert.equal(reference.reasonCode, 'income_amount_outside_policy_limit');
    const solved = await runZ3({ kind: 'candidate', facts, rules: policy });
    assert.equal(OUTCOMES[solved.model.outcome_code], 'unknown');
  }
});

test('a weekly pay stub read from a document reaches the caseworker converted, and counts only after confirmation', async (t) => {
  const adapter = {
    id: 'synthetic-vision', displayName: 'Synthetic Vision Provider', capabilities: ['vision', 'structured-output'],
    tasks: ['income_extraction'], validateModelId: (modelId) => modelId === 'synthetic-vision-v1',
    generate: async () => { throw new Error('This extraction-only adapter must not run general generation.'); },
    extractIncomeEvidence: async () => candidate(item(25582, 'weekly')), // 255.82 x 4.3 = 1100.026, so $1,100 a month
  };
  const app = await startTestServer({ signedIn: false, aiProviderAdapters: [adapter] });
  t.after(() => app.close());
  const owner = await app.signIn('tester');
  const configured = await app.call('/api/admin/ai-provider-settings', { method: 'PUT', as: owner.cookie, body: {
    revision: 0, enabled: true, clientReference: null,
    profiles: [{ profileId: 'income-vision', providerId: 'synthetic-vision', modelId: 'synthetic-vision-v1', enabled: true }],
    taskRoutes: { explanation: null, document_assistance: null, income_extraction: 'income-vision', translation: null },
  } });
  assert.equal(configured.status, 200, configured.text);
  const applicant = await app.applicantSession('4826');
  const consent = await app.incomeConsent('4826', 'uploaded_document', applicant.cookie);
  assert.equal((await app.call('/api/applications/4826/documents', { method: 'POST', as: applicant.cookie, rawBody: PNG,
    headers: { 'x-file-name': 'synthetic-test.png', 'x-income-consent-id': consent.json.consentId } })).status, 201);
  const sent = await app.call('/api/applications/4826/income', { method: 'POST', as: applicant.cookie,
    body: { method: 'pay_statement', consentId: consent.json.consentId } });
  assert.equal(sent.status, 201, sent.text);

  const caseId = app.caseIdFor('4826');
  const detail = await app.call(`/api/cases/${caseId}`, { as: owner.cookie });
  const figure = detail.json.incomeVerification.evidence.extraction.monthlyEquivalents[0];
  assert.deepEqual([figure.status, figure.monthlyCents, figure.monthlyWholeDollars, figure.confirmed], ['converted', 110003, 1100, false]);
  assert.equal(detail.json.incomeVerification.status, 'unknown');
  assert.equal(detail.json.incomeVerification.checks.find((check) => check.id === 'reported_amount_match').passed, true);
  assert.equal(detail.json.status, 'needs_confirmation');
  assert.equal(detail.json.income.foundMonthly, null, 'the converted figure is not used until a person confirms it');
  assert.equal(detail.json.calculation, null);

  const confirmed = await app.call(`/api/cases/${caseId}/income/confirm`, { method: 'POST', as: owner.cookie,
    body: { amount: 1100, periodStart: '2026-10-01', periodEnd: '2026-10-31', evidenceAttested: true } });
  assert.equal(confirmed.status, 200, confirmed.text);
  assert.equal(confirmed.json.income.foundMonthly, 1100);
  assert.equal(confirmed.json.incomeVerification.evidence.priorExtraction.monthlyEquivalents[0].monthlyWholeDollars, 1100);
});
