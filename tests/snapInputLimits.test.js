import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MAXIMUM_HOUSEHOLD_SIZE, MAXIMUM_MONTHLY_DOLLARS } from '../src/calculation/snapInputLimits.js';
import { createIncomeSourceAdapterRegistry, evaluateIncomeEvidence, validateIncomeExtractionCandidate } from '../src/income/incomeEvidence.js';
import { createHandler } from '../src/mcp/server.js';
import { INTERVIEW_FIELDS } from '../src/resident/benefitInterviewFields.js';
import { normalizeDraft } from '../src/resident/benefitInterviewValidation.js';

const handler = createHandler({ clock: () => new Date(2026, 10, 9) });
const call = (name, args) => handler.handleMessage({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: { jurisdiction: 'MD', ...args } } }).result;

test('MCP SNAP tools refuse a household above the limit with a clear message', () => {
  for (const name of ['snap_limits', 'snap_benefit']) {
    const big = call(name, { householdSize: 1000 });
    assert.equal(big.isError, true, name);
    assert.match(big.content[0].text, new RegExp(`householdSize must be a whole number from 1 to ${MAXIMUM_HOUSEHOLD_SIZE}`));
    assert.equal(call(name, { householdSize: 2 ** 50 }).isError, true);
    assert.equal(call(name, { householdSize: MAXIMUM_HOUSEHOLD_SIZE }).isError, false);
  }
});

test('MCP snap_benefit refuses money above $1,000,000 a month', () => {
  const result = call('snap_benefit', { householdSize: 1, earnedIncome: MAXIMUM_MONTHLY_DOLLARS + 1 });
  assert.equal(result.isError, true);
  assert.match(result.content[0].text, /earnedIncome must be a whole number from 0 to 1000000/);
  assert.equal(call('snap_benefit', { householdSize: 1, earnedIncome: MAXIMUM_MONTHLY_DOLLARS }).isError, false);
});

test('income evidence above the limit is refused, not verified', async () => {
  const evidence = {
    program: 'SNAP', sourceAdapterId: 'sample', sourceName: 'Sample', sourceEnvironment: 'synthetic', sourceRecordId: 's-1',
    employerName: '[SAMPLE]', monthlyPay: MAXIMUM_MONTHLY_DOLLARS + 1, payFrequency: 'monthly', periodStart: '2026-10-01',
    periodEnd: '2026-10-31', sourceVerified: true, normalizationMethod: 'monthly-fixture', normalizationCitation: null,
  };
  assert.equal(evaluateIncomeEvidence({ reportedMonthlyIncome: MAXIMUM_MONTHLY_DOLLARS + 1, evidence }).status, 'unknown');
  const adapter = {
    id: 'sample-payroll', displayName: 'Sample payroll', program: 'SNAP', environment: 'synthetic',
    lookup: async () => ({ ...Object.fromEntries(Object.entries(evidence).filter(([key]) => !['program', 'sourceAdapterId', 'sourceName', 'sourceEnvironment'].includes(key))) }),
  };
  const registry = createIncomeSourceAdapterRegistry({ adapters: [adapter], bindings: [{ agencyId: 'agency-alpha', program: 'SNAP', adapterId: 'sample-payroll' }] });
  await assert.rejects(registry.lookup({ agencyId: 'agency-alpha', program: 'SNAP', applicationNumber: '1' }), /invalid or unsupported evidence/);
  assert.throws(() => validateIncomeExtractionCandidate({ schemaVersion: 'income-extraction-v1', items: [{
    documentIndex: 0, grossPayCents: MAXIMUM_MONTHLY_DOLLARS * 100 + 1, payFrequency: 'weekly', payPeriodStart: '2026-10-01',
    payPeriodEnd: '2026-10-07', payDate: null, confidence: 0.9, pageNumber: 1,
  }] }, { documentCount: 1 }), /invalid income-evidence candidate/);
});

test('the benefit interview caps household size and dollar answers', () => {
  const household = INTERVIEW_FIELDS.find((field) => field.key === 'householdSize');
  assert.equal(household.max, MAXIMUM_HOUSEHOLD_SIZE);
  const body = (answers) => ({ version: 1, step: 1, answers, programs: [], identityProofCaseId: null });
  assert.throws(() => normalizeDraft(body({ householdSize: '1000' }), []), /valid whole number/);
  assert.throws(() => normalizeDraft(body({ grossMonthlyIncome: '1000001' }), []), /valid whole number/);
  assert.equal(normalizeDraft(body({ householdSize: '30', grossMonthlyIncome: '1000000' }), []).answers.householdSize, '30');
});
