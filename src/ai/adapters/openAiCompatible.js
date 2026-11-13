import {
  isValidModelId,
  parseStructuredText,
  postProviderJson,
  prepareProviderPrompt,
} from './shared.js';

export function createOpenAiCompatibleAdapter({
  id,
  displayName,
  endpoint,
  apiKey,
  fetchImpl = globalThis.fetch,
  tokenField = 'max_tokens',
}) {
  return Object.freeze({
    id,
    displayName,
    capabilities: ['text', 'structured-output'],
    tasks: ['explanation'],
    validateModelId: isValidModelId,
    async generate(input) {
      const prompt = prepareProviderPrompt(input);
      const response = await postProviderJson(fetchImpl, endpoint, apiKey, {
        model: input.modelId,
        messages: [
          { role: 'system', content: prompt.system },
          { role: 'user', content: prompt.user },
        ],
        response_format: {
          type: 'json_schema',
          json_schema: { name: prompt.format.name, strict: true, schema: prompt.format.schema },
        },
        [tokenField]: 1024,
        temperature: 0,
        stream: false,
      }, input.signal, { authorization: `Bearer ${apiKey}` });
      const text = response.choices?.[0]?.message?.content;
      return parseStructuredText(text, input.schemaVersion);
    },
  });
}
