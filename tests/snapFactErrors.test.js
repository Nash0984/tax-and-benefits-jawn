// Facts the calculator cannot work out exactly (here a household of 2^50, whose income limit passes the safe integer
// range) get a plain 400 input error at every edge. No input reaches a 500.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, describe, test } from 'node:test';
import { AppError } from '../src/errors.js';
import { createIncomeSourceAdapterRegistry } from '../src/income/incomeEvidence.js';
import { createHandler } from '../src/mcp/server.js';
import { evaluateSnapBenefit } from '../src/programs/snapBenefitEvaluation.js';
import { deriveSnapIntakeParameters } from '../src/programs/snapInterviewPolicy.js';
import { startTestServer } from './helpers/startTestServer.js';

const HUGE = 2 ** 50;
const fy2027 = JSON.parse(readFileSync(new URL('../rules/snap-fy2027.json', import.meta.url), 'utf8'));
const handler = createHandler({ clock: () => new Date(2026, 10, 9) });
const call = (name, args) => handler.handleMessage({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: { jurisdiction: 'MD', ...args } } });

test('the MCP SNAP tools answer a household of 2^50 with an input error, not an internal error', () => {
  for (const name of ['snap_limits', 'snap_benefit']) {
    const reply = call(name, { householdSize: HUGE });
    assert.equal(reply.error, undefined, name);
    assert.equal(reply.result.isError, true, name);
    assert.match(reply.result.content[0].text, /^Invalid input: .*supported whole-dollar range/, name);
  }
});

describe('case page routes', () => {
  let app;
  before(async () => { app = await startTestServer(); });
  after(async () => { await app.close(); });

  test('a household of 2^50 gets a 400 with a plain message and is not saved', async () => {
    const id = app.caseIdFor('4824');
    const before = await app.call(`/api/cases/${id}`);
    const reply = await app.call(`/api/cases/${id}/household`, { method: 'PATCH', body: { size: HUGE } });
    assert.equal(reply.status, 400, reply.text);
    assert.equal(reply.json.error, 'invalid_value');
    assert.match(reply.json.message, /cannot be calculated.*supported whole-dollar range/);
    assert.equal((await app.call(`/api/cases/${id}`)).json.household.size, before.json.household.size);
  });

  test('income that overflows the combined total gets a 400 at the household and the income steps', async () => {
    const id = app.caseIdFor('4824');
    const huge = await app.call(`/api/cases/${id}/household`, { method: 'PATCH', body: { unearnedIncome: Number.MAX_SAFE_INTEGER } });
    assert.equal(huge.status, 200, 'with no earned income yet the total still fits');
    const confirm = await app.call(`/api/cases/${id}/income/confirm`, { method: 'POST', body: {
      amount: 900, periodStart: '2026-10-01', periodEnd: '2026-10-31', evidenceAttested: true, resolutionNote: 'Synthetic source evidence establishes the reviewed amount.',
    } });
    assert.equal(confirm.status, 400, confirm.text);
    assert.equal(confirm.json.error, 'invalid_value');
    assert.match(confirm.json.message, /Combined monthly income exceeds/);
    assert.equal((await app.call(`/api/cases/${id}/household`, { method: 'PATCH', body: { unearnedIncome: 0 } })).status, 200);
  });

  test('a stored household of 2^50 shows a problem on the case page instead of a server error', async () => {
    const id = app.caseIdFor('4825');
    app.db.prepare('UPDATE cases SET household_size = ? WHERE id = ?').run(HUGE, id);
    app.db.prepare('UPDATE income_records SET found_monthly = 900 WHERE case_id = ?').run(id);
    const reply = await app.call(`/api/cases/${id}`);
    assert.equal(reply.status, 200, reply.text);
    assert.equal(reply.json.calculation, null);
    assert.match(reply.json.calculationProblem, /cannot be calculated/);
  });
});

test('program intake refuses a household of 2^50 with a 400', async () => {
  const policy = { federal: { grossMonthlyIncomeLimit: fy2027.grossMonthlyIncomeLimit }, jurisdiction: { grossMonthlyBySize: [1000], eachAdditionalMember: 1 } };
  assert.throws(() => deriveSnapIntakeParameters(policy, HUGE), (error) => error instanceof AppError && error.status === 400 && /supported whole-dollar range/.test(error.message));
  const facts = { householdSize: HUGE, earnedIncome: 0, unearnedIncome: 0, dependentCare: 0, medicalExpenses: 0, shelterCosts: 0,
    hasElderlyOrDisabledMember: false, categoricallyEligible: false, initialMonth: false, monthlyGrossIncome: 0 };
  await assert.rejects(evaluateSnapBenefit({ facts, ruleSet: fy2027, solver: async () => { throw new Error('the solver must not run'); } }),
    (error) => error instanceof AppError && error.status === 400 && error.code === 'invalid_program_facts');
});

test('a payroll record the conversion cannot work out exactly gets a 400', async () => {
  const adapter = {
    id: 'sample-payroll', displayName: 'Sample payroll', program: 'SNAP', environment: 'synthetic',
    lookup: async () => ({
      sourceRecordId: 's-1', employerName: '[SAMPLE]', monthlyPay: null, payPerPeriodCents: Number.MAX_SAFE_INTEGER, payFrequency: 'weekly',
      periodStart: '2026-10-01', periodEnd: '2026-10-31', sourceVerified: true, normalizationMethod: 'source-reported-per-period', normalizationCitation: null,
    }),
  };
  const registry = createIncomeSourceAdapterRegistry({ adapters: [adapter], bindings: [{ agencyId: 'agency-alpha', program: 'SNAP', adapterId: 'sample-payroll' }] });
  await assert.rejects(registry.lookup({ agencyId: 'agency-alpha', program: 'SNAP', applicationNumber: '1' }),
    (error) => error instanceof AppError && error.status === 400 && error.code === 'invalid_income_source_record');
});
