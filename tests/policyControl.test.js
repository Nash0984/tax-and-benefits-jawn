import assert from 'node:assert/strict';
import { test } from 'node:test';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { findRuleSet, loadRuleSets } from '../src/calculation/snapRules.js';
import { createPolicyControlService } from '../src/rules/policyControlService.js';
import { startTestServer, TEST_PASSWORD } from './helpers/startTestServer.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const baseRules = loadRuleSets(join(root, 'rules'));
const baseline = findRuleSet(baseRules, 'SNAP', '2027-01-01');

function annualPolicy() {
  const policy = structuredClone(baseline);
  policy.id = 'snap-fy2028-policy-test';
  policy.effective = { from: '2027-10-01', to: '2028-09-30' };
  policy.sources = [{ title: 'Test fixture source — not verified', url: 'https://www.ecfr.gov/current/title-7/section-273.9' }];
  policy.grossMonthlyIncomeLimit.bySize['1'] += 10;
  return policy;
}

test('policy packages reject out-of-scope fields, unsafe links and unscoped jurisdictions', async (t) => {
  const app = await startTestServer();
  t.after(() => app.close());
  const policy = annualPolicy();
  const extras = await app.call('/api/admin/policies', { method: 'POST', body: { ruleSet: { ...policy, executable: true } } });
  assert.equal(extras.status, 400);
  assert.equal(extras.json.error, 'invalid_policy_package');
  const local = structuredClone(policy);
  local.sources[0].url = 'https://127.0.0.1/internal';
  assert.equal((await app.call('/api/admin/policies', { method: 'POST', body: { ruleSet: local } })).status, 400);
  const otherState = structuredClone(policy);
  otherState.stateCodes = ['AK'];
  assert.equal((await app.call('/api/admin/policies', { method: 'POST', body: { ruleSet: otherState } })).status, 400);
  const worker = await app.signIn('worker', TEST_PASSWORD);
  assert.equal((await app.call('/api/admin/policies', { as: worker.cookie })).status, 403);
});

test('an administrator stages, tests and activates a SNAP policy with actual Z3 evidence and restart-safe history', async (t) => {
  const llmCalls = [];
  const app = await startTestServer({ aiProviderAdapters: [{
    id: 'policy-impact-reviewer', displayName: 'Synthetic Policy Impact Reviewer',
    capabilities: ['text', 'structured-output'], tasks: ['explanation'],
    validateModelId: (id) => id === 'policy-impact-test-v1',
    generate: async (call) => {
      llmCalls.push(call);
      return { schemaVersion: 'policy-impact-assistance-v1', summary: 'The candidate changes the synthetic gross-limit case only where expected.', flags: [] };
    },
  }] });
  t.after(() => app.close());

  const initial = await app.call('/api/admin/policies');
  assert.equal(initial.status, 200);
  assert.equal(initial.json.scope.boundRuleSetId, baseline.id);
  const settings = await app.call('/api/admin/ai-provider-settings');
  const enabled = await app.call('/api/admin/ai-provider-settings', { method: 'PUT', body: {
    ...settings.json.policy, revision: settings.json.revision, enabled: true,
    profiles: [{ profileId: 'policy-impact', providerId: 'policy-impact-reviewer', modelId: 'policy-impact-test-v1', enabled: true }],
    taskRoutes: { ...settings.json.policy.taskRoutes, explanation: 'policy-impact' },
  } });
  assert.equal(enabled.status, 200, enabled.text);

  const policy = annualPolicy();
  const staged = await app.call('/api/admin/policies', { method: 'POST', body: { ruleSet: policy } });
  assert.equal(staged.status, 201, staged.text);
  const duplicate = await app.call('/api/admin/policies', { method: 'POST', body: { ruleSet: policy } });
  assert.equal(duplicate.status, 409);
  assert.equal((await app.call(`/api/admin/policies/${staged.json.id}/activate`, { method: 'POST',
    body: { sourceReviewed: true, reason: 'Activation without impact testing must be blocked.' } })).status, 409);

  const tested = await app.call(`/api/admin/policies/${staged.json.id}/test`, { method: 'POST', body: {} });
  assert.equal(tested.status, 200, tested.text);
  assert.equal(tested.json.status, 'completed');
  assert.equal(tested.json.llmStatus, 'completed');
  assert.match(tested.json.artifactHash, /^[a-f0-9]{64}$/);
  assert.equal(tested.json.artifact.scenarioCount, 8);
  assert.ok(tested.json.artifact.comparisons.every((item) => item.baseline.solver.proof && item.candidate.solver.proof));
  assert.equal(llmCalls.length, 1);
  assert.equal(llmCalls[0].input.comparisons.length, 8);
  assert.equal(JSON.stringify(llmCalls[0].input).includes('household_name'), false);
  assert.equal(JSON.stringify(llmCalls[0].input).includes('ecfr.gov'), false);

  const badActivation = await app.call(`/api/admin/policies/${staged.json.id}/activate`, { method: 'POST',
    body: { sourceReviewed: false, reason: 'not reviewed' } });
  assert.equal(badActivation.status, 400);
  const activated = await app.call(`/api/admin/policies/${staged.json.id}/activate`, { method: 'POST',
    body: { sourceReviewed: true, reason: 'I reviewed the source citation and scheduled jurisdiction effective date.' } });
  assert.equal(activated.status, 200, activated.text);
  assert.equal(activated.json.status, 'activated');

  const historical = await app.call('/api/rules/tools/snap_limits', {
    method: 'POST', body: { householdSize: 1, date: '2027-09-30' },
  });
  const current = await app.call('/api/rules/tools/snap_limits', {
    method: 'POST', body: { householdSize: 1, date: '2027-10-01' },
  });
  assert.equal(historical.json.ruleSetId, baseline.id);
  assert.equal(current.json.ruleSetId, policy.id);
  const persistedRules = loadRuleSets(join(root, 'rules')).filter((item) => item.area === baseline.area);
  const restarted = createPolicyControlService({ db: app.db, agencyId: 'synthetic-demo', ruleSets: persistedRules,
    boundRuleSetId: baseline.id, explainPolicyImpact: async () => ({ status: 'disabled' }) });
  assert.equal(findRuleSet(persistedRules, 'SNAP', '2027-10-01').id, policy.id);
  assert.equal(restarted.getRevision(staged.json.id).status, 'activated');
  assert.equal((await app.call('/api/audit/verify')).json.ok, true);
});

test('policy revisions are isolated to the agency database', async (t) => {
  const app = await startTestServer({ multiAgency: true });
  t.after(() => app.close());
  const first = annualPolicy();
  const saved = await app.call('/api/admin/policies', { method: 'POST', body: { ruleSet: first } });
  assert.equal(saved.status, 201, saved.text);
  const alternateAdmin = await app.signIn('tester', TEST_PASSWORD, 'synthetic-alt.localhost');
  const otherAgency = await app.call('/api/admin/policies', {
    headers: { host: 'synthetic-alt.localhost' }, as: alternateAdmin.cookie,
  });
  assert.equal(otherAgency.status, 200);
  assert.equal(otherAgency.json.revisions.length, 0);
});

