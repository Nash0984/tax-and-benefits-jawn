// No regulation caps SNAP household size or income. Large real values are evaluated against the dated policy:
// households of 18 or more reach the capped maximum allotment, and high income fails the income tests.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { convertIncomeToMonthly } from '../src/income/convertIncomeToMonthly.js';
import { createIncomeSourceAdapterRegistry, validateIncomeExtractionCandidate } from '../src/income/incomeEvidence.js';
import { createHandler } from '../src/mcp/server.js';
import { normalizeDraft } from '../src/resident/benefitInterviewValidation.js';

const handler = createHandler({ clock: () => new Date(2026, 10, 9) }); // 2026-11-09, fiscal year 2027
const call = (name, args) => handler.handleMessage({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: { jurisdiction: 'MD', ...args } } }).result;

test('a household of 31 is accepted and gets the capped maximum allotment', () => {
  const limits = call('snap_limits', { householdSize: 31 });
  assert.equal(limits.isError, false);
  assert.equal(limits.structuredContent.maximumAllotment, 3887);
  const benefit = call('snap_benefit', { householdSize: 31 });
  assert.equal(benefit.isError, false);
  assert.equal(benefit.structuredContent.benefit, 3887);
});

test('a household of 1,000 gets the capped amount, not a per-person increase', () => {
  assert.equal(call('snap_limits', { householdSize: 1000 }).structuredContent.maximumAllotment, 3887);
  const benefit = call('snap_benefit', { householdSize: 1000 });
  assert.equal(benefit.isError, false);
  assert.equal(benefit.structuredContent.benefit, 3887);
});

test('the MCP schemas set no upper limit on household size or dollar amounts', () => {
  const tools = handler.handleMessage({ jsonrpc: '2.0', id: 2, method: 'tools/list' }).result.tools;
  const properties = (name) => tools.find((tool) => tool.name === name).inputSchema.properties;
  assert.equal(properties('snap_limits').householdSize.maximum, undefined);
  assert.equal(properties('snap_benefit').householdSize.maximum, undefined);
  assert.equal(properties('snap_benefit').earnedIncome.maximum, Number.MAX_SAFE_INTEGER);
  assert.equal(properties('snap_benefit').earnedIncomePay.properties.amountCents.maximum, Number.MAX_SAFE_INTEGER);
});

test('pay above $1,000,000 a payment converts exactly to a monthly amount', () => {
  const weekly = convertIncomeToMonthly({ amountCents: 100_000_001, payFrequency: 'weekly' });
  assert.equal(weekly.status, 'converted');
  assert.deepEqual(weekly.exactMonthlyCents, { numerator: 4_300_000_043, denominator: 10 });
  assert.equal(weekly.monthlyCents, 430_000_004);
  assert.throws(() => convertIncomeToMonthly({ amountCents: Number.MAX_SAFE_INTEGER, payFrequency: 'weekly' }), RangeError,
    'a product past the exact integer range is refused, never rounded');
});

test('payroll sources and extracted pay above the former ceiling are accepted', async () => {
  const adapter = {
    id: 'sample-payroll', displayName: 'Sample payroll', program: 'SNAP', environment: 'synthetic',
    lookup: async () => ({
      sourceRecordId: 's-1', employerName: '[SAMPLE]', monthlyPay: 1_000_001, payFrequency: 'monthly',
      periodStart: '2026-10-01', periodEnd: '2026-10-31', sourceVerified: true, normalizationMethod: 'monthly-fixture', normalizationCitation: null,
    }),
  };
  const registry = createIncomeSourceAdapterRegistry({ adapters: [adapter], bindings: [{ agencyId: 'agency-alpha', program: 'SNAP', adapterId: 'sample-payroll' }] });
  assert.equal((await registry.lookup({ agencyId: 'agency-alpha', program: 'SNAP', applicationNumber: '1' })).monthlyPay, 1_000_001);
  const item = { documentIndex: 0, grossPayCents: 100_000_001, payFrequency: 'weekly', payPeriodStart: '2026-10-01',
    payPeriodEnd: '2026-10-07', payDate: null, confidence: 0.9, pageNumber: 1 };
  assert.equal(validateIncomeExtractionCandidate({ schemaVersion: 'income-extraction-v1', items: [item] }, { documentCount: 1 }).items[0].grossPayCents, 100_000_001);
});

test('the benefit interview accepts a household of 1,000 and income above $1,000,000', () => {
  const body = (answers) => ({ version: 1, step: 1, answers, programs: [], identityProofCaseId: null });
  const draft = normalizeDraft(body({ householdSize: '1000', grossMonthlyIncome: '1000001' }), []);
  assert.equal(draft.answers.householdSize, '1000');
  assert.equal(draft.answers.grossMonthlyIncome, '1000001');
});
