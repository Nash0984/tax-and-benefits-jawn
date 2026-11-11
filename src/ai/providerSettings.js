import { appendAudit } from '../audit/auditLog.js';
import { withTransaction } from '../database/openDatabase.js';
import { AppError } from '../errors.js';
import { AI_TASKS } from './providerRegistry.js';

const PROFILE_ID = /^[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?$/;
const MODEL_ID = /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,119}$/;
const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f]/;
const TASK_IDS = Object.freeze(Object.keys(AI_TASKS));
const isRecord = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const emptyAssignments = () => Object.fromEntries(TASK_IDS.map((taskId) => [taskId, null]));

function invalid(message) {
  return new AppError(400, 'invalid_ai_provider_settings', message);
}

function exactKeys(value, expected, label) {
  if (!isRecord(value) || Object.keys(value).sort().join(',') !== [...expected].sort().join(',')) {
    throw invalid(`${label} has missing or unsupported fields.`);
  }
}

function normalizeClientReference(value) {
  if (value === null) return null;
  if (typeof value !== 'string' || value.length > 120 || CONTROL_CHARACTERS.test(value)) {
    throw invalid('Client reference must be plain text up to 120 characters.');
  }
  const normalized = value.trim();
  return normalized || null;
}

function normalizeStoredPolicy(value) {
  exactKeys(value, ['enabled', 'clientReference', 'profiles', 'taskRoutes'], 'Stored provider settings');
  if (typeof value.enabled !== 'boolean' || !Array.isArray(value.profiles)) {
    throw new AppError(503, 'ai_provider_settings_unavailable', 'Provider settings are invalid. Sign-in and other agency functions are unaffected.');
  }
  const profiles = value.profiles.map((profile) => {
    exactKeys(profile, ['profileId', 'providerId', 'modelId', 'enabled'], 'Stored provider profile');
    if (typeof profile.profileId !== 'string' || !PROFILE_ID.test(profile.profileId)
      || typeof profile.providerId !== 'string' || !/^[a-z][a-z0-9-]{1,62}$/.test(profile.providerId)
      || typeof profile.modelId !== 'string' || !MODEL_ID.test(profile.modelId)
      || typeof profile.enabled !== 'boolean') {
      throw new AppError(503, 'ai_provider_settings_unavailable', 'Provider settings are invalid. Sign-in and other agency functions are unaffected.');
    }
    return { ...profile };
  });
  const taskRoutes = value.taskRoutes;
  exactKeys(taskRoutes, TASK_IDS, 'Task routes');
  for (const taskId of TASK_IDS) {
    if (taskRoutes[taskId] !== null && (typeof taskRoutes[taskId] !== 'string' || !PROFILE_ID.test(taskRoutes[taskId]))) {
      throw new AppError(503, 'ai_provider_settings_unavailable', 'Provider settings are invalid. Sign-in and other agency functions are unaffected.');
    }
  }
  if (new Set(profiles.map((profile) => profile.profileId)).size !== profiles.length) {
    throw new AppError(503, 'ai_provider_settings_unavailable', 'Provider settings are invalid. Sign-in and other agency functions are unaffected.');
  }
  return {
    enabled: value.enabled,
    clientReference: normalizeClientReference(value.clientReference),
    profiles,
    taskRoutes: Object.fromEntries(TASK_IDS.map((taskId) => [taskId, taskRoutes[taskId]])),
  };
}

function defaultPolicy() {
  return { enabled: false, clientReference: null, profiles: [], taskRoutes: emptyAssignments() };
}

function normalizeRequest(input, providerRegistry) {
  exactKeys(input, ['enabled', 'clientReference', 'profiles', 'taskRoutes', 'revision'], 'Provider settings');
  if (typeof input.enabled !== 'boolean' || !Number.isSafeInteger(input.revision) || input.revision < 0
    || !Array.isArray(input.profiles) || input.profiles.length > 10) {
    throw invalid('Provider settings contain invalid values.');
  }
  const profiles = input.profiles.map((profile) => {
    exactKeys(profile, ['profileId', 'providerId', 'modelId', 'enabled'], 'Provider profile');
    if (typeof profile.profileId !== 'string' || !PROFILE_ID.test(profile.profileId)
      || typeof profile.providerId !== 'string' || !/^[a-z][a-z0-9-]{1,62}$/.test(profile.providerId)
      || typeof profile.modelId !== 'string' || !MODEL_ID.test(profile.modelId)
      || typeof profile.enabled !== 'boolean') {
      throw invalid('Each provider profile needs a valid ID, provider, model ID, and enabled flag.');
    }
    const adapter = providerRegistry.get(profile.providerId);
    if (!adapter) throw new AppError(409, 'provider_adapter_unavailable', 'That provider has no server-side adapter installed for this agency app.');
    return { ...profile };
  });
  if (new Set(profiles.map((profile) => profile.profileId)).size !== profiles.length) {
    throw invalid('Provider profile IDs must be unique.');
  }
  const taskRoutes = input.taskRoutes;
  exactKeys(taskRoutes, TASK_IDS, 'Task routes');
  const profileById = new Map(profiles.map((profile) => [profile.profileId, profile]));
  const normalizedRoutes = Object.fromEntries(TASK_IDS.map((taskId) => {
    const profileId = taskRoutes[taskId];
    if (profileId === null) return [taskId, null];
    if (typeof profileId !== 'string' || !PROFILE_ID.test(profileId)) throw invalid(`The ${taskId} route is invalid.`);
    const profile = profileById.get(profileId);
    if (!profile) throw invalid(`The ${taskId} route must reference a configured provider profile.`);
    if (!providerRegistry.supports(profile.providerId, taskId, profile.modelId)) {
      throw new AppError(409, 'provider_task_unsupported', `The configured provider does not support ${AI_TASKS[taskId].label.toLowerCase()}.`);
    }
    if (input.enabled && !profile.enabled) throw invalid(`Enable the provider profile assigned to ${AI_TASKS[taskId].label.toLowerCase()}.`);
    return [taskId, profileId];
  }));
  if (input.enabled && !TASK_IDS.some((taskId) => normalizedRoutes[taskId] !== null)) {
    throw invalid('Assign an enabled provider profile to at least one task before enabling AI.');
  }
  for (const profile of profiles) {
    if (profile.enabled && !providerRegistry.supports(profile.providerId, 'explanation', profile.modelId)
      && !Object.keys(AI_TASKS).some((taskId) => providerRegistry.supports(profile.providerId, taskId, profile.modelId))) {
      throw new AppError(409, 'provider_model_unavailable', 'That model is not enabled for any supported task by its adapter.');
    }
  }
  return {
    enabled: input.enabled,
    clientReference: normalizeClientReference(input.clientReference),
    profiles,
    taskRoutes: normalizedRoutes,
  };
}

export function createAiProviderSettings({ db, agencyId, providerRegistry, clock = () => new Date() }) {
  const now = () => clock().toISOString();

  function read() {
    const row = db.prepare('SELECT policy_json, revision, updated_at, updated_by FROM ai_provider_policy WHERE id = 1').get();
    const providers = providerRegistry.list();
    const installedIds = new Set(providers.map((provider) => provider.id));
    let policy = defaultPolicy();
    let configurationError = null;
    if (row) {
      try {
        policy = normalizeStoredPolicy(JSON.parse(row.policy_json));
        const invalidProfile = policy.profiles.some((profile) => {
          const adapter = providerRegistry.get(profile.providerId);
          return !adapter || !Object.keys(AI_TASKS).some((taskId) => providerRegistry.supports(profile.providerId, taskId, profile.modelId));
        });
        if (invalidProfile) {
          policy = { ...policy, enabled: false };
          configurationError = 'A configured provider adapter is no longer available. AI routing is disabled; remove the unavailable profile and save to repair these settings.';
        }
      } catch {
        policy = defaultPolicy();
        configurationError = 'Saved provider settings could not be read. AI routing is disabled; save the displayed defaults to replace them. Sign-in and other agency functions are unaffected.';
      }
    }
    return {
      agencyId,
      revision: row?.revision ?? 0,
      updatedAt: row?.updated_at ?? null,
      updatedBy: row?.updated_by ?? null,
      configurationError,
      policy: {
        ...policy,
        profiles: policy.profiles.map((profile) => ({
          ...profile,
          adapterAvailable: installedIds.has(profile.providerId),
        })),
      },
      providers,
      tasks: Object.fromEntries(TASK_IDS.map((taskId) => [taskId, {
        label: AI_TASKS[taskId].label,
        capabilities: [...AI_TASKS[taskId].capabilities],
      }])),
      executionAvailable: false,
      notice: 'No model calls are enabled in this development build. Provider settings cannot affect sign-in, owner access, benefit rules, or application submission.',
    };
  }

  function update(input, user) {
    const policy = normalizeRequest(input, providerRegistry);
    return withTransaction(db, () => {
      const current = db.prepare('SELECT revision FROM ai_provider_policy WHERE id = 1').get();
      const revision = current?.revision ?? 0;
      if (input.revision !== revision) {
        throw new AppError(409, 'ai_provider_settings_changed', 'Provider settings changed in another session. Refresh and try again.');
      }
      const nextRevision = revision + 1;
      const at = now();
      const actor = `staff:${user.id}`;
      db.prepare(`
        INSERT INTO ai_provider_policy (id, policy_json, revision, updated_at, updated_by)
        VALUES (1, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          policy_json = excluded.policy_json,
          revision = excluded.revision,
          updated_at = excluded.updated_at,
          updated_by = excluded.updated_by
      `).run(JSON.stringify(policy), nextRevision, at, actor);
      appendAudit(db, {
        actor,
        event: 'ai_provider_policy.updated',
        details: {
          agencyId,
          enabled: policy.enabled,
          providerProfileIds: policy.profiles.map((profile) => profile.profileId),
          providerIds: [...new Set(policy.profiles.map((profile) => profile.providerId))],
          taskRoutes: policy.taskRoutes,
          revision: nextRevision,
        },
        at,
      });
      return read();
    });
  }

  return Object.freeze({ read, update });
}
