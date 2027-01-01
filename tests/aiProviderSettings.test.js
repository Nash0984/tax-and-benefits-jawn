import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createAiProviderRegistry } from '../src/ai/providerRegistry.js';
import { resolveAiProviderRoute } from '../src/ai/providerSettings.js';
import { programCaseProviderSnapshot } from '../src/programs/programCaseAssistance.js';
import { startTestServer, TEST_PASSWORD } from './helpers/startTestServer.js';

const syntheticAdapter = {
  id: 'synthetic-text',
  displayName: 'Synthetic Test Adapter',
  capabilities: ['text', 'structured-output'],
  tasks: ['explanation', 'translation'],
  validateModelId: (modelId) => modelId === 'synthetic-model-v1',
  generate: async () => {
    throw new Error('The settings tests must never invoke a model.');
  },
};

const emptySettings = (revision) => ({
  revision,
  enabled: false,
  clientReference: null,
  profiles: [],
  taskRoutes: {
    explanation: null,
    document_assistance: null,
    income_extraction: null,
    translation: null,
  },
});

test('provider registry rejects unsafe or incomplete adapters and advertises only registered server code', () => {
  const registry = createAiProviderRegistry([syntheticAdapter]);
  assert.deepEqual(registry.list(), [{
    id: 'synthetic-text',
    displayName: 'Synthetic Test Adapter',
    capabilities: ['text', 'structured-output'],
    tasks: ['explanation', 'translation'],
    connected: true,
  }]);
  assert.equal(registry.supports('synthetic-text', 'explanation', 'synthetic-model-v1'), true);
  assert.equal(registry.supports('synthetic-text', 'document_assistance', 'synthetic-model-v1'), false);
  assert.equal(registry.supports('synthetic-text', 'explanation', 'https://example.com'), false);
  assert.throws(() => createAiProviderRegistry([{ ...syntheticAdapter, id: 'synthetic-text', capabilities: ['text'] }]), {
    code: 'invalid_ai_provider_adapter',
  });
  assert.throws(() => createAiProviderRegistry([syntheticAdapter, syntheticAdapter]), {
    code: 'invalid_ai_provider_adapter',
  });
});

test('provider settings page is a gated agency admin screen with no browser credentials', async (t) => {
  const app = await startTestServer({ signedIn: false });
  t.after(() => app.close());
  const page = await app.call('/ai-provider-settings.html', { anonymous: true });
  assert.equal(page.status, 200);
  assert.match(page.text, /What AI can and cannot do/);
  assert.match(page.text, /It can suggest income facts from a document\. A caseworker checks each one\./);
  assert.match(page.text, /It cannot decide eligibility, calculate benefits or submit an application/);
  assert.match(page.text, /Never a person’s name/);
  assert.match(page.text, /Passwords and keys are kept on the server, never on this page/);
  assert.doesNotMatch(page.text, /type="password"|api[_-]?key/i);
  assert.match((await app.call('/caseworker.html', { anonymous: true })).text, /ai-provider-settings-link/);
  assert.equal((await app.call('/api/admin/ai-provider-settings', { anonymous: true })).status, 401);
});

test('owner can configure agency task routes and still sign in if provider settings are damaged', async (t) => {
  const app = await startTestServer({ signedIn: false, aiProviderAdapters: [syntheticAdapter] });
  t.after(() => app.close());
  app.staff.assignOwner('tester', 'test fixture');
  const owner = await app.signIn('tester', TEST_PASSWORD);
  const worker = await app.signIn('worker', TEST_PASSWORD);

  const denied = await app.call('/api/admin/ai-provider-settings', { as: worker.cookie });
  assert.equal(denied.status, 403);
  const before = await app.call('/api/admin/ai-provider-settings', { as: owner.cookie });
  assert.equal(before.status, 200);
  assert.equal(before.json.agencyId, 'synthetic-demo');
  assert.equal(before.json.executionAvailable, false);
  assert.match(before.json.notice, /The rule engine still checks every result/);
  assert.match(before.json.notice, /Final eligibility decisions remain with authorized staff/);
  assert.equal(before.json.providers[0].id, 'synthetic-text');

  const saved = await app.call('/api/admin/ai-provider-settings', {
    method: 'PUT',
    as: owner.cookie,
    body: {
      revision: 0,
      enabled: true,
      clientReference: 'client-contract-ref-2030',
      profiles: [{ profileId: 'primary-text', providerId: 'synthetic-text', modelId: 'synthetic-model-v1', enabled: true }],
      taskRoutes: { explanation: 'primary-text', document_assistance: null, income_extraction: null, translation: null },
    },
  });
  assert.equal(saved.status, 200);
  assert.equal(saved.json.revision, 1);
  assert.equal(saved.json.policy.enabled, true);
  assert.equal(saved.json.executionAvailable, true);
  const audit = app.db.prepare("SELECT details_json FROM audit_log WHERE event = 'ai_provider_policy.updated'").get();
  assert.ok(audit);
  assert.equal(audit.details_json.includes('client-contract-ref-2030'), false);

  const ownerSession = await app.call('/api/session', { as: owner.cookie });
  assert.equal(ownerSession.json.user.isOwner, true);
  assert.equal((await app.signIn('tester', TEST_PASSWORD)).status, 200);

  app.db.prepare("UPDATE ai_provider_policy SET policy_json = '{not-json' WHERE id = 1").run();
  const damaged = await app.call('/api/admin/ai-provider-settings', { as: owner.cookie });
  assert.equal(damaged.status, 200);
  assert.equal(damaged.json.policy.enabled, false);
  assert.match(damaged.json.configurationError, /save the displayed defaults/i);
  const reset = await app.call('/api/admin/ai-provider-settings', {
    method: 'PUT',
    as: owner.cookie,
    body: emptySettings(1),
  });
  assert.equal(reset.status, 200);
  assert.equal(reset.json.revision, 2);
  assert.equal(reset.json.configurationError, null);
  assert.equal((await app.call('/api/session', { as: owner.cookie })).json.user.isOwner, true);
});

test('client contract overrides are saved, selected by the active code, and excluded from audit content', async (t) => {
  const app = await startTestServer({ signedIn: false, aiProviderAdapters: [syntheticAdapter] });
  t.after(() => app.close());
  app.staff.assignOwner('tester', 'test fixture');
  const owner = await app.signIn('tester', TEST_PASSWORD);
  const saved = await app.call('/api/admin/ai-provider-settings', {
    method: 'PUT',
    as: owner.cookie,
    body: {
      revision: 0,
      enabled: true,
      clientReference: 'contract-blue',
      profiles: [{ profileId: 'contract-text', providerId: 'synthetic-text', modelId: 'synthetic-model-v1', enabled: true }],
      taskRoutes: { explanation: null, document_assistance: null, income_extraction: null, translation: null },
      clientOverrides: [{ clientReference: 'contract-blue', taskRoutes: { explanation: 'contract-text' } }],
    },
  });
  assert.equal(saved.status, 200, saved.text);
  assert.equal(saved.json.policy.clientOverrides.length, 1);
  assert.deepEqual(resolveAiProviderRoute(saved.json.policy, 'explanation', saved.json.policy.clientReference), {
    enabled: true, profileId: 'contract-text', source: 'client_override', matchedClientOverride: true,
  });
  assert.equal(programCaseProviderSnapshot(saved.json, 'synthetic-demo').providerId, 'synthetic-text');
  assert.equal(programCaseProviderSnapshot(saved.json, 'synthetic-demo').modelId, 'synthetic-model-v1');
  assert.equal(resolveAiProviderRoute(saved.json.policy, 'translation', saved.json.policy.clientReference).source, 'agency_default');
  assert.equal(resolveAiProviderRoute(saved.json.policy, 'translation', saved.json.policy.clientReference).enabled, false);
  const audit = app.db.prepare("SELECT details_json FROM audit_log WHERE event = 'ai_provider_policy.updated'").get();
  assert.equal(audit.details_json.includes('contract-blue'), false);
});

test('Clerk-linked owner retains agency provider controls without changing authentication', async (t) => {
  const app = await startTestServer({ signedIn: false, staffAuthMode: 'clerk', aiProviderAdapters: [syntheticAdapter] });
  t.after(() => app.close());
  let identity = null;
  app.server.prependListener('request', (request) => { request.staffClerkId = identity; });
  app.staff.assignOwner('tester', 'test fixture');
  const code = app.staff.issueClerkLink('tester', 'test fixture').code;
  const linked = app.staff.linkClerkAccount({ code }, 'user_ProviderOwner');
  assert.equal(linked.user.isOwner, true);
  identity = 'user_ProviderOwner';

  const saved = await app.call('/api/admin/ai-provider-settings', {
    method: 'PUT',
    body: {
      revision: 0,
      enabled: false,
      clientReference: 'owner-controlled-agency-reference',
      profiles: [],
      taskRoutes: { explanation: null, document_assistance: null, income_extraction: null, translation: null },
    },
  });
  assert.equal(saved.status, 200);
  const session = await app.call('/api/session');
  assert.equal(session.json.user.isOwner, true);
  assert.equal(session.json.staffAuthProvider, 'clerk');
});

test('provider settings reject unregistered providers, credential fields, unsupported tasks, and stale writes', async (t) => {
  const app = await startTestServer({ signedIn: false, aiProviderAdapters: [syntheticAdapter] });
  t.after(() => app.close());
  const admin = await app.signIn('tester', TEST_PASSWORD);

  const base = {
    revision: 0,
    enabled: false,
    clientReference: null,
    profiles: [],
    taskRoutes: { explanation: null, document_assistance: null, income_extraction: null, translation: null },
  };
  const unknown = await app.call('/api/admin/ai-provider-settings', {
    method: 'PUT', as: admin.cookie,
    body: { ...base, profiles: [{ profileId: 'external', providerId: 'unknown-provider', modelId: 'model-v1', enabled: false }] },
  });
  assert.equal(unknown.status, 409);
  assert.equal(unknown.json.error, 'provider_adapter_unavailable');

  const credential = await app.call('/api/admin/ai-provider-settings', {
    method: 'PUT', as: admin.cookie,
    body: { ...base, apiKey: 'not-a-real-secret' },
  });
  assert.equal(credential.status, 400);

  const unsupported = await app.call('/api/admin/ai-provider-settings', {
    method: 'PUT', as: admin.cookie,
    body: {
      ...base,
      profiles: [{ profileId: 'text-only', providerId: 'synthetic-text', modelId: 'synthetic-model-v1', enabled: true }],
      taskRoutes: { explanation: null, document_assistance: 'text-only', income_extraction: null, translation: null },
    },
  });
  assert.equal(unsupported.status, 409);
  assert.equal(unsupported.json.error, 'provider_task_unsupported');

  const saved = await app.call('/api/admin/ai-provider-settings', { method: 'PUT', as: admin.cookie, body: base });
  assert.equal(saved.status, 200);
  const stale = await app.call('/api/admin/ai-provider-settings', { method: 'PUT', as: admin.cookie, body: base });
  assert.equal(stale.status, 409);
  assert.equal(stale.json.error, 'ai_provider_settings_changed');
});

test('agency provider settings remain isolated in separate agency databases', async (t) => {
  const app = await startTestServer({ signedIn: false, multiAgency: true });
  t.after(() => app.close());
  const altAdmin = await app.signIn('tester', TEST_PASSWORD, 'synthetic-alt.localhost');
  const updated = await app.call('/api/admin/ai-provider-settings', {
    method: 'PUT',
    headers: { host: 'synthetic-alt.localhost' },
    as: altAdmin.cookie,
    body: {
      revision: 0,
      enabled: false,
      clientReference: 'synthetic-alt-client',
      profiles: [],
      taskRoutes: { explanation: null, document_assistance: null, income_extraction: null, translation: null },
    },
  });
  assert.equal(updated.status, 200);
  assert.equal(updated.json.agencyId, 'synthetic-alt');
  assert.equal(updated.json.policy.clientReference, 'synthetic-alt-client');

  const primaryAdmin = await app.signIn('tester', TEST_PASSWORD, '127.0.0.1');
  const primary = await app.call('/api/admin/ai-provider-settings', { as: primaryAdmin.cookie });
  assert.equal(primary.json.agencyId, 'synthetic-demo');
  assert.equal(primary.json.revision, 0);
  assert.equal(primary.json.policy.clientReference, null);
});
