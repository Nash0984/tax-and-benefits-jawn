import { appendAudit } from '../audit/auditLog.js';
import { withTransaction } from '../database/openDatabase.js';
import { AppError } from '../errors.js';
import { AI_TASKS } from './providerRegistry.js';

const PROFILE_ID = /^[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?$/;
const MODEL_ID = /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,119}$/;
const CLIENT_OVERRIDE_REFERENCE = /^[a-z0-9][a-z0-9._-]{0,119}$/;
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

function normalizeOverrideReference(value) {
  if (typeof value !== 'string') throw invalid('Client override references must be non-personal codes.');
  const normalized = value.trim().toLowerCase();
  if (!CLIENT_OVERRIDE_REFERENCE.test(normalized)) {
    throw invalid('Client override references may use letters, numbers, dots, underscores, and hyphens only.');
  }
  return normalized;
}

function normalizeStoredOverrides(value, profiles) {
  if (!Array.isArray(value) || value.length > 100) {
    throw new AppError(503, 'ai_provider_settings_unavailable', 'Client routing overrides are invalid. Sign-in and other agency functions are unaffected.');
  }
  const profileById = new Map(profiles.map((profile) => [profile.profileId, profile]));
  const seenReferences = new Set();
  return value.map((entry) => {
    exactKeys(entry, ['clientReference', 'taskRoutes'], 'Stored client override');
    let clientReference;
    try {
      clientReference = normalizeOverrideReference(entry.clientReference);
    } catch {
      throw new AppError(503, 'ai_provider_settings_unavailable', 'Client routing overrides are invalid. Sign-in and other agency functions are unaffected.');
    }
    if (seenReferences.has(clientReference) || !isRecord(entry.taskRoutes)) {
      throw new AppError(503, 'ai_provider_settings_unavailable', 'Client routing overrides are invalid. Sign-in and other agency functions are unaffected.');
    }
    seenReferences.add(clientReference);
    const taskRoutes = {};
    for (const [taskId, profileId] of Object.entries(entry.taskRoutes)) {
      const profile = profileById.get(profileId);
      if (!TASK_IDS.includes(taskId) || typeof profileId !== 'string' || !profile) {
        throw new AppError(503, 'ai_provider_settings_unavailable', 'Client routing overrides are invalid. Sign-in and other agency functions are unaffected.');
      }
      taskRoutes[taskId] = profileId;
    }
    if (!Object.keys(taskRoutes).length) {
      throw new AppError(503, 'ai_provider_settings_unavailable', 'Client routing overrides are invalid. Sign-in and other agency functions are unaffected.');
    }
    return { clientReference, taskRoutes };
  });
}

function normalizeStoredPolicy(value) {
  const oldKeys = ['enabled', 'clientReference', 'profiles', 'taskRoutes'];
  const currentKeys = [...oldKeys, 'clientOverrides'];
  if (!isRecord(value) || ![oldKeys, currentKeys].some((keys) => Object.keys(value).sort().join(',') === [...keys].sort().join(','))) {
    throw new AppError(503, 'ai_provider_settings_unavailable', 'Provider settings are invalid. Sign-in and other agency functions are unaffected.');
  }
  const clientOverrides = value.clientOverrides ?? [];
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
  const normalizedOverrides = normalizeStoredOverrides(clientOverrides, profiles);
  return {
    enabled: value.enabled,
    clientReference: normalizeClientReference(value.clientReference),
    profiles,
    taskRoutes: Object.fromEntries(TASK_IDS.map((taskId) => [taskId, taskRoutes[taskId]])),
    clientOverrides: normalizedOverrides,
  };
}

function defaultPolicy() {
  return { enabled: false, clientReference: null, profiles: [], taskRoutes: emptyAssignments(), clientOverrides: [] };
}

function normalizeRequest(input, providerRegistry) {
  // Preserve compatibility with the existing settings screen while the optional
  // client-override editor is introduced.
  if (isRecord(input) && !Object.hasOwn(input, 'clientOverrides')) {
    input = { ...input, clientOverrides: [] };
  }
  exactKeys(input, ['enabled', 'clientReference', 'profiles', 'taskRoutes', 'clientOverrides', 'revision'], 'Provider settings');
  if (typeof input.enabled !== 'boolean' || !Number.isSafeInteger(input.revision) || input.revision < 0
    || !Array.isArray(input.profiles) || input.profiles.length > 10
    || !Array.isArray(input.clientOverrides) || input.clientOverrides.length > 100) {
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
  const seenReferences = new Set();
  const clientOverrides = input.clientOverrides.map((entry) => {
    exactKeys(entry, ['clientReference', 'taskRoutes'], 'Client override');
    const clientReference = normalizeOverrideReference(entry.clientReference);
    if (seenReferences.has(clientReference)) throw invalid('Client override references must be unique, ignoring letter case.');
    seenReferences.add(clientReference);
    if (!isRecord(entry.taskRoutes) || !Object.keys(entry.taskRoutes).length) {
      throw invalid('Each client override must assign at least one task.');
    }
    const taskRoutes = {};
    for (const [taskId, profileId] of Object.entries(entry.taskRoutes)) {
      if (!TASK_IDS.includes(taskId) || typeof profileId !== 'string' || !PROFILE_ID.test(profileId)) {
        throw invalid('Client override routes contain an unsupported task or profile ID.');
      }
      const profile = profileById.get(profileId);
      if (!profile) throw invalid(`The ${taskId} client override must reference a configured provider profile.`);
      if (!providerRegistry.supports(profile.providerId, taskId, profile.modelId)) {
        throw new AppError(409, 'provider_task_unsupported', `The configured provider does not support ${AI_TASKS[taskId].label.toLowerCase()}.`);
      }
      if (input.enabled && !profile.enabled) {
        throw invalid(`Enable the provider profile assigned to the ${AI_TASKS[taskId].label.toLowerCase()} client override.`);
      }
      taskRoutes[taskId] = profileId;
    }
    return { clientReference, taskRoutes };
  });
  if (input.enabled && !TASK_IDS.some((taskId) => normalizedRoutes[taskId] !== null)
    && !clientOverrides.some((entry) => Object.keys(entry.taskRoutes).length > 0)) {
    throw invalid('Assign an enabled provider profile to an agency route or client override before enabling AI.');
  }
  for (const profile of profiles) {
    if (profile.enabled && !providerRegistry.supports(profile.providerId, 'explanation', profile.modelId)
      && !Object.keys(AI_TASKS).some((taskId) => providerRegistry.supports(profile.providerId, taskId, profile.modelId))) {
      throw new AppError(409, 'provider_model_unavailable', 'That model is not enabled for any supported task by its adapter.');
    }
  }
  return {
    enabled: input.enabled,
    clientReference: input.clientReference === null || input.clientReference === ''
      ? null : normalizeOverrideReference(input.clientReference),
    profiles,
    taskRoutes: normalizedRoutes,
    clientOverrides,
  };
}

/**
 * Resolve a configured route deterministically. This selects a profile only;
 * it never invokes a provider or sends the client reference to a model.
 */
export function resolveAiProviderRoute(policy, taskId, clientReference = null) {
  if (!AI_TASKS[taskId]) throw invalid('The requested AI task is not supported.');
  const reference = clientReference === null || clientReference === '' ? null : normalizeOverrideReference(clientReference);
  const clientOverride = reference
    ? (policy?.clientOverrides ?? []).find((entry) => entry.clientReference === reference) ?? null
    : null;
  const overrideProfileId = clientOverride?.taskRoutes?.[taskId] ?? null;
  if (!policy?.enabled) {
    return { enabled: false, profileId: null, source: 'disabled', matchedClientOverride: Boolean(clientOverride) };
  }
  const profileId = overrideProfileId ?? policy.taskRoutes?.[taskId] ?? null;
  return {
    enabled: Boolean(profileId),
    profileId,
    source: overrideProfileId ? 'client_override' : 'agency_default',
    matchedClientOverride: Boolean(clientOverride),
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
    let invalidClientReference = false;
    if (row) {
      try {
        policy = normalizeStoredPolicy(JSON.parse(row.policy_json));
        if (policy.clientReference) {
          try { normalizeOverrideReference(policy.clientReference); } catch { invalidClientReference = true; }
        }
        const invalidProfile = policy.profiles.some((profile) => {
          const adapter = providerRegistry.get(profile.providerId);
          return !adapter || !Object.keys(AI_TASKS).some((taskId) => providerRegistry.supports(profile.providerId, taskId, profile.modelId));
        });
        const invalidRoutes = (routes) => Object.entries(routes).some(([taskId, profileId]) => {
          if (!profileId) return false;
          const profile = policy.profiles.find((item) => item.profileId === profileId);
          return !profile || !providerRegistry.supports(profile.providerId, taskId, profile.modelId);
        });
        const invalidRouting = invalidClientReference || invalidRoutes(policy.taskRoutes)
          || policy.clientOverrides.some((entry) => invalidRoutes(entry.taskRoutes));
        if (invalidProfile || invalidRouting) {
          policy = { ...policy, enabled: false };
          configurationError = invalidClientReference
            ? 'The saved client or contract code is invalid. AI routing is disabled; replace it with a non-personal code and save to repair these settings.'
            : 'A configured provider adapter or task route is no longer available. AI routing is disabled; remove or replace the unavailable profile and save to repair these settings.';
        }
      } catch {
        policy = defaultPolicy();
        configurationError = 'Saved provider settings could not be read. AI routing is disabled; save the displayed defaults to replace them. Sign-in and other agency functions are unaffected.';
      }
    }
    const routingReference = invalidClientReference ? null : policy.clientReference;
    const incomeRoute = resolveAiProviderRoute(policy, 'income_extraction', routingReference);
    const incomeProfile = incomeRoute.profileId
      ? policy.profiles.find((profile) => profile.profileId === incomeRoute.profileId)
      : null;
    const incomeExtractionAvailable = Boolean(
      incomeRoute.enabled
      && incomeProfile?.enabled
      && providerRegistry.supports(incomeProfile.providerId, 'income_extraction', incomeProfile.modelId),
    );
    const rulesRoute = resolveAiProviderRoute(policy, 'explanation', routingReference);
    const rulesProfile = policy.profiles.find((profile) => profile.profileId === rulesRoute.profileId);
    const rulesAssistanceAvailable = Boolean(rulesRoute.enabled && rulesProfile?.enabled
      && providerRegistry.supports(rulesProfile.providerId, 'explanation', rulesProfile.modelId));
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
      executionAvailable: incomeExtractionAvailable || rulesAssistanceAvailable,
      notice: `SNAP extraction: ${incomeExtractionAvailable ? 'enabled with named-provider applicant consent' : 'off'}. LLM rules assistance: ${rulesAssistanceAvailable ? 'enabled' : 'off'}. Z3 rules execution remains required. Turning LLM assistance off is explicit and audited; an enabled provider failure does not silently switch it off. Final eligibility decisions remain with authorized staff. Owner sign-in and settings recovery are independent.`,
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
          clientOverrideCount: policy.clientOverrides.length,
          revision: nextRevision,
        },
        at,
      });
      return read();
    });
  }

  return Object.freeze({ read, update });
}
