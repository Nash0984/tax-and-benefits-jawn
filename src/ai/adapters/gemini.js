import {
  isValidModelId,
  parseStructuredText,
  postProviderJson,
  prepareProviderPrompt,
} from './shared.js';

const MODEL_ENDPOINT = 'https://generativelanguage.googleapis.com/v1beta/models/';

export function createGeminiAdapter({ apiKey, fetchImpl = globalThis.fetch }) {
  return Object.freeze({
    id: 'google-gemini',
    displayName: 'Google Gemini',
    capabilities: ['text', 'structured-output'],
    tasks: ['explanation'],
    validateModelId: isValidModelId,
    async generate(input) {
      const prompt = prepareProviderPrompt(input);
      const endpoint = `${MODEL_ENDPOINT}${encodeURIComponent(input.modelId)}:generateContent`;
      const response = await postProviderJson(fetchImpl, endpoint, apiKey, {
        systemInstruction: { parts: [{ text: prompt.system }] },
        contents: [{ role: 'user', parts: [{ text: prompt.user }] }],
        generationConfig: {
          responseMimeType: 'application/json',
          responseSchema: prompt.format.schema,
          temperature: 0,
          maxOutputTokens: 1024,
        },
      }, input.signal, { 'x-goog-api-key': apiKey });
      const text = response.candidates?.[0]?.content?.parts
        ?.filter((part) => typeof part?.text === 'string')
        .map((part) => part.text).join('');
      return parseStructuredText(text, input.schemaVersion);
    },
  });
}
