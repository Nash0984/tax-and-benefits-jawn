export const AI_TASKS = Object.freeze({
  explanation: Object.freeze({ label: 'Rules assistance and explanation', capabilities: ['text', 'structured-output'] }),
  document_assistance: Object.freeze({ label: 'Document assistance', capabilities: ['vision', 'structured-output'] }),
  income_extraction: Object.freeze({ label: 'SNAP income document extraction', capabilities: ['vision', 'structured-output'] }),
  translation: Object.freeze({ label: 'Translation', capabilities: ['text', 'structured-output'] }),
});

const PROVIDER_ID = /^[a-z][a-z0-9-]{1,62}$/;
const MODEL_ID = /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,119}$/;
const CAPABILITIES = new Set(['text', 'vision', 'audio', 'structured-output']);
const TASK_IDS = new Set(Object.keys(AI_TASKS));
const RECORD = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

function invalid(message) {
  const error = new TypeError(message);
  error.code = 'invalid_ai_provider_adapter';
  return error;
}

/**
 * Register server-side provider modules. Provider IDs and calls come from code,
 * never from request URLs or browser-supplied endpoints. This project starts with
 * no adapters, so the registry makes no external calls until one is deliberately added.
 */
export function createAiProviderRegistry(adapters = []) {
  if (!Array.isArray(adapters)) throw invalid('Provider adapters must be a list.');
  const byId = new Map();
  for (const adapter of adapters) {
    if (!RECORD(adapter)
      || typeof adapter.id !== 'string' || !PROVIDER_ID.test(adapter.id)
      || typeof adapter.displayName !== 'string' || !adapter.displayName.trim() || adapter.displayName.length > 80
      || typeof adapter.validateModelId !== 'function'
      || typeof adapter.generate !== 'function'
      || !Array.isArray(adapter.capabilities)
      || adapter.capabilities.some((item) => !CAPABILITIES.has(item))
      || new Set(adapter.capabilities).size !== adapter.capabilities.length
      || !Array.isArray(adapter.tasks)
      || adapter.tasks.some((item) => !TASK_IDS.has(item))
      || new Set(adapter.tasks).size !== adapter.tasks.length
      || (adapter.tasks.includes('income_extraction') && typeof adapter.extractIncomeEvidence !== 'function')) {
      throw invalid('A provider adapter must declare a valid ID, display name, capabilities, tasks, model validator, and server-side generate function.');
    }
    for (const task of adapter.tasks) {
      const required = AI_TASKS[task].capabilities;
      if (required.some((capability) => !adapter.capabilities.includes(capability))) {
        throw invalid(`The ${adapter.id} adapter is missing a capability required for ${task}.`);
      }
    }
    if (byId.has(adapter.id)) throw invalid(`Provider adapter ${adapter.id} is registered more than once.`);
    byId.set(adapter.id, Object.freeze({
      id: adapter.id,
      displayName: adapter.displayName.trim(),
      capabilities: Object.freeze([...adapter.capabilities]),
      tasks: Object.freeze([...adapter.tasks]),
      validateModelId: adapter.validateModelId,
      generate: adapter.generate,
      extractIncomeEvidence: adapter.extractIncomeEvidence,
    }));
  }

  return Object.freeze({
    list() {
      return [...byId.values()].map(({ id, displayName, capabilities, tasks }) => ({
        id, displayName, capabilities: [...capabilities], tasks: [...tasks], connected: true,
      }));
    },
    get(providerId) {
      return byId.get(providerId) ?? null;
    },
    supports(providerId, taskId, modelId) {
      const adapter = byId.get(providerId);
      if (!adapter || !TASK_IDS.has(taskId) || !adapter.tasks.includes(taskId)
        || typeof modelId !== 'string' || !MODEL_ID.test(modelId)) return false;
      try {
        return adapter.validateModelId(modelId) === true;
      } catch {
        return false;
      }
    },
  });
}
