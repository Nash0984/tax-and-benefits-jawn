import test from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer } from './helpers/startTestServer.js';
import { loadPortfolioCatalog } from '../src/rules/portfolioCatalog.js';
import { migrateProgramCaseSchema } from '../src/programs/programCaseSchema.js';

const packageValue = loadPortfolioCatalog().list().find((item) => item.programCode === 'nm_medicaid'
  && item.rules.some((rule) => rule.source.path.includes('/engine/policy/governedRules/')));
const policyBody = (overrides = {}) => ({ packageId: packageValue.id, label: 'Synthetic dated policy',
  effectiveFrom: '2026-01-01', effectiveTo: null, parameters: { federalPovertyLevel: 100000 },
  citation: 'Synthetic test reference, retaining the original package citations', note: 'Owner-authorized synthetic boundary policy test.', ...overrides });
const scenarios = [
  { name: 'Exactly at the source limit', facts: { magiIncome: 138000 }, expectedOutcome: 0 },
  { name: 'One unit above the source limit', facts: { magiIncome: 138001 }, expectedOutcome: 1 },
];

test('additive policy schema upgrades preserve staged versions and prior solver results', async (t) => {
  const app = await startTestServer(); t.after(() => app.close());
  const staged = await post(app, '/api/admin/program-policies', policyBody());
  const tested = await post(app, `/api/admin/program-policies/${staged.json.id}/test`, { scenarios });
  assert.equal(tested.status, 200, tested.text);
  const before = app.db.prepare('SELECT results_json FROM program_policy_tests WHERE policy_id=?').get(staged.json.id).results_json;
  app.db.exec('ALTER TABLE program_policy_tests DROP COLUMN evidence_json');
  app.db.exec("CREATE UNIQUE INDEX program_policy_active_start ON program_policy_versions(agency_id,package_id,effective_from) WHERE status='active'");
  migrateProgramCaseSchema(app.db);
  const after = app.db.prepare('SELECT results_json,evidence_json FROM program_policy_tests WHERE policy_id=?').get(staged.json.id);
  assert.equal(after.results_json, before); assert.equal(after.evidence_json, '{}');
  assert.equal(app.db.prepare("SELECT 1 FROM sqlite_master WHERE name='program_policy_active_start'").get(), undefined);
  assert.equal((await app.call('/api/program-cases/policies')).json.policies[0].id, staged.json.id);
  migrateProgramCaseSchema(app.db);
  assert.equal(app.db.prepare('SELECT count(*) AS n FROM program_policy_tests').get().n, 1);
});
const post = (app, path, body, options = {}) => app.call(path, { method: 'POST', body, ...options });
async function activate(app, body = policyBody()) {
  let response = await post(app, '/api/admin/program-policies', body);
  assert.equal(response.status, 201, response.text);
  const id = response.json.id;
  response = await post(app, `/api/admin/program-policies/${id}/test`, { scenarios });
  assert.equal(response.status, 200, response.text); assert.equal(response.json.status, 'tested');
  response = await post(app, `/api/admin/program-policies/${id}/activate`, { contentHash: response.json.contentHash });
  assert.equal(response.status, 200, response.text); assert.equal(response.json.status, 'active');
  return response.json;
}

test('effective-dated policy parameters require real proof-backed boundary tests and remain immutable', async (t) => {
  const app = await startTestServer(); t.after(() => app.close());
  assert.equal((await post(app, '/api/admin/program-policies', policyBody(), { anonymous: true })).status, 401);
  assert.equal((await post(app, '/api/admin/program-policies', policyBody({ parameters: { federalPovertyLevel: 0 } }))).status, 400);
  assert.equal((await post(app, '/api/admin/program-policies', policyBody({ parameters: { federalPovertyLevel: 100000, magiIncome: 1 } }))).status, 400);
  const staged = await post(app, '/api/admin/program-policies', policyBody());
  const path = `/api/admin/program-policies/${staged.json.id}`;
  assert.equal((await post(app, `${path}/activate`, { contentHash: staged.json.contentHash })).status, 409);
  assert.equal((await post(app, `${path}/test`, { scenarios: scenarios.slice(0, 1) })).status, 400);
  assert.equal((await post(app, `${path}/test`, { scenarios: [
    { ...scenarios[0], facts: { magiIncome: 138000, federalPovertyLevel: 999999 } }, scenarios[1],
  ] })).status, 400);
  let tested = await post(app, `${path}/test`, { scenarios: [{ ...scenarios[0], expectedOutcome: 1 }, { ...scenarios[1], expectedOutcome: 0 }] });
  assert.equal(tested.json.status, 'test_failed');
  assert.equal((await post(app, `${path}/activate`, { contentHash: tested.json.contentHash })).status, 409);
  tested = await post(app, `${path}/test`, { scenarios });
  assert.equal(tested.json.status, 'tested', tested.text);
  assert.equal(tested.json.tests.length, 2);
  assert.ok(tested.json.tests[0].results.every((result) => result.solver.proof && result.solver.uniqueness === 'unsat'));
  assert.equal((await post(app, `${path}/activate`, { contentHash: 'stale-hash' })).status, 409);
  assert.equal((await post(app, `${path}/activate`, { contentHash: tested.json.contentHash })).json.status, 'active');
  assert.equal((await post(app, `${path}/test`, { scenarios })).status, 409);
  const duplicate = await post(app, '/api/admin/program-policies', policyBody());
  await post(app, `/api/admin/program-policies/${duplicate.json.id}/test`, { scenarios });
  assert.equal((await post(app, `/api/admin/program-policies/${duplicate.json.id}/activate`, { contentHash: duplicate.json.contentHash })).status, 409);
  assert.equal((await post(app, `/api/admin/program-policies/${duplicate.json.id}/activate`, {
    contentHash: duplicate.json.contentHash, supersedesPolicyId: staged.json.id,
  })).status, 200, 'a verified correction may replace the same period with explicit prior-version confirmation');
});

test('dated policy binding invalidates stale decisions while retaining facts, proof, decisions and prior submissions', async (t) => {
  const app = await startTestServer(); t.after(() => app.close());
  const first = await activate(app);
  let view = (await post(app, '/api/program-cases', { packageId: packageValue.id, policyDate: '2026-03-01' })).json;
  const path = `/api/program-cases/${view.id}`;
  assert.equal(view.policyBinding.snapshot.id, first.id);
  assert.equal(view.facts.federalPovertyLevel, 100000);
  const saved = await app.call(`${path}/facts`, { method: 'PUT', body: { version: view.version, facts: { magiIncome: 100000, federalPovertyLevel: 999999 } } });
  assert.equal(saved.status, 409);
  view = (await app.call(`${path}/facts`, { method: 'PUT', body: { version: view.version, facts: { magiIncome: 100000, federalPovertyLevel: 100000 } } })).json;
  view = (await post(app, `${path}/evaluate`, { version: view.version })).json;
  view = (await post(app, `${path}/decision`, { version: view.version, decision: 'approve',
    note: 'Synthetic human review of source-specific checks.', manualRulesReviewed: false })).json;
  assert.equal(view.decisions.length, 1); assert.equal(view.decisions[0].decision, 'approve');
  const second = await activate(app, policyBody({ effectiveFrom: '2026-02-01', label: 'Later synthetic policy' }));
  const queue = await app.call('/api/program-cases?policyReview=replacement_available');
  assert.equal(queue.status, 200, queue.text);
  assert.deepEqual(queue.json.cases.map(({ id, policyReview }) => ({ id, policyReview })), [
    { id: view.id, policyReview: { status: 'replacement_available', policyDate: '2026-03-01' } },
  ]);
  view = (await app.call(path)).json;
  assert.equal(view.policyBinding.current, false);
  assert.deepEqual(view.policyComparison.values, [{ name: 'federalPovertyLevel', before: 100000, after: 100000, status: 'unchanged' }]);
  assert.equal(view.history[0].current, false);
  assert.equal((await post(app, `${path}/decision`, { version: view.version, decision: 'approve',
    note: 'Must refuse stale bound policy even if parameters match.', manualRulesReviewed: false })).status, 409);
  assert.equal((await post(app, `${path}/policy`, { version: view.version - 1, policyId: second.id })).status, 409);
  view = (await post(app, `${path}/policy`, { version: view.version, policyId: second.id })).json;
  assert.equal(view.policyBinding.current, true); assert.equal(view.state, 'draft'); assert.equal(view.decision, null);
  assert.equal(view.facts.magiIncome, 100000); assert.equal(view.history.length, 1); assert.equal(view.decisions.length, 1);
  const historical = (await post(app, '/api/program-cases', { packageId: packageValue.id, policyDate: '2026-01-15' })).json;
  assert.equal(historical.policyBinding.snapshot.id, first.id);
  assert.equal((await post(app, `/api/program-cases/${historical.id}/policy`, { version: historical.version, policyId: second.id })).status, 409);
});

test('policy mutations require an administrator and cannot cross agency stores', async (t) => {
  const app = await startTestServer({ multiAgency: true }); t.after(() => app.close());
  const worker = await app.signIn('worker');
  assert.equal((await post(app, '/api/admin/program-policies', policyBody(), { as: worker.cookie })).status, 403);
  assert.equal((await app.call('/api/program-cases/policies', { as: worker.cookie })).status, 200);
  const firstAgency = await app.signIn('tester');
  const staged = await post(app, '/api/admin/program-policies', policyBody(), { as: firstAgency.cookie });
  assert.equal(staged.status, 201, staged.text);
  const other = app.tenants.find((tenant) => tenant.agencyId !== 'synthetic-demo');
  const host = other.hostnames[0];
  const otherAdmin = await app.signIn('tester', undefined, host);
  const options = { as: otherAdmin.cookie, headers: { host } };
  assert.equal((await app.call('/api/program-cases/policies', options)).json.policies.length, 0);
  assert.equal((await post(app, `/api/admin/program-policies/${staged.json.id}/test`, { scenarios }, options)).status, 404);
  assert.equal((await post(app, `/api/admin/program-policies/${staged.json.id}/activate`, { contentHash: staged.json.contentHash }, options)).status, 404);
});

test('policy tests obey agency model controls and retain rejected model actions without activating policy', async (t) => {
  let rejectOutput = false; let calls = 0;
  const app = await startTestServer({ aiProviderAdapters: [{
    id: 'synthetic-text', displayName: 'Synthetic policy fixture', tasks: ['explanation'], capabilities: ['text', 'structured-output'],
    validateModelId: (id) => id === 'synthetic-model-v1',
    generate: async () => { calls += 1; return { schemaVersion: 'rules-assistance-v1',
      summary: 'Synthetic source-bound checks were compared. A human reviews activation.', flags: [], ...(rejectOutput ? { decision: 'approve' } : {}) }; },
  }] }); t.after(() => app.close());
  const staged = await post(app, '/api/admin/program-policies', policyBody());
  const path = `/api/admin/program-policies/${staged.json.id}`;
  const disabled = await post(app, `${path}/test`, { scenarios });
  assert.equal(calls, 0); assert.equal(disabled.json.tests[0].evidence.llmStatus, 'disabled');
  const configured = await app.call('/api/admin/ai-provider-settings', { method: 'PUT', body: {
    revision: 0, enabled: true, clientReference: null,
    profiles: [{ profileId: 'primary-text', providerId: 'synthetic-text', modelId: 'synthetic-model-v1', enabled: true }],
    taskRoutes: { explanation: 'primary-text', document_assistance: null, income_extraction: null, translation: null },
  } });
  assert.equal(configured.status, 200, configured.text);
  const assisted = await post(app, `${path}/test`, { scenarios });
  assert.equal(assisted.status, 200, assisted.text); assert.equal(calls, 1);
  assert.equal(assisted.json.tests[0].evidence.llmStatus, 'completed');
  assert.ok(assisted.json.tests[0].evidence.provider.promptHash);
  assert.ok(assisted.json.tests[0].evidence.rawModelResponse.outputHash);
  rejectOutput = true;
  assert.equal((await post(app, `${path}/test`, { scenarios })).status, 503);
  const policies = (await app.call('/api/program-cases/policies')).json.policies;
  assert.equal(policies[0].status, 'test_failed');
  assert.equal(policies[0].tests[0].evidence.llmStatus, 'failed');
  assert.equal(policies[0].tests[0].evidence.rawModelResponse.output.decision, 'approve');
  assert.equal((await post(app, `${path}/activate`, { contentHash: staged.json.contentHash })).status, 409);
});
