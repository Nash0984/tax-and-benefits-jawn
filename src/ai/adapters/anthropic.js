import {
  isValidModelId,
  parseStructuredText,
  postProviderJson,
  prepareProviderPrompt,
} from './shared.js';

const ENDPOINT = 'https://api.anthropic.com/v1/messages';

export function createAnthropicAdapter({ apiKey, fetchImpl = globalThis.fetch }) {
  return Object.freeze({
    id: 'anthropic',
    displayName: 'Anthropic Claude',
    capabilities: ['text', 'structured-output'],
    tasks: ['explanation'],
    validateModelId: isValidModelId,
    async generate(input) {
      const prompt = prepareProviderPrompt(input);
      const response = await postProviderJson(fetchImpl, ENDPOINT, apiKey, {
        model: input.modelId,
        max_tokens: 1024,
        temperature: 0,
        system: prompt.system,
        messages: [{ role: 'user', content: prompt.user }],
        output_config: {
          format: { type: 'json_schema', schema: prompt.format.schema },
        },
      }, input.signal, {
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
      });
      const text = response.content?.find((block) => block?.type === 'text')?.text;
      return parseStructuredText(text, input.schemaVersion);
    },
  });
}
