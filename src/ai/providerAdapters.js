import { createAnthropicAdapter } from './adapters/anthropic.js';
import { createGeminiAdapter } from './adapters/gemini.js';
import { createOpenAiCompatibleAdapter } from './adapters/openAiCompatible.js';
import { configuredKey } from './adapters/shared.js';

const OPENAI_ENDPOINT = 'https://api.openai.com/v1/chat/completions';
const XAI_ENDPOINT = 'https://api.x.ai/v1/chat/completions';
const OPENROUTER_ENDPOINT = 'https://openrouter.ai/api/v1/chat/completions';

/**
 * Registers direct, server-side adapters only when their server secret exists.
 * No provider call occurs during registration; each agency must separately
 * enable an adapter and route in its own settings.
 */
export function createConfiguredAiProviderAdapters(env = process.env, fetchImpl = globalThis.fetch) {
  const adapters = [];
  const openAiKey = configuredKey(env, 'OPENAI_API_KEY');
  const anthropicKey = configuredKey(env, 'ANTHROPIC_API_KEY');
  // Replit AI Integrations expose Google's managed credential as GOOGLE_API_KEY.
  // Keep GEMINI_API_KEY as a compatible non-Replit deployment configuration.
  const geminiKey = configuredKey(env, 'GOOGLE_API_KEY') ?? configuredKey(env, 'GEMINI_API_KEY');
  const xaiKey = configuredKey(env, 'XAI_API_KEY');
  const openRouterKey = configuredKey(env, 'OPENROUTER_API_KEY');

  if (openAiKey) adapters.push(createOpenAiCompatibleAdapter({
    id: 'openai', displayName: 'OpenAI', endpoint: OPENAI_ENDPOINT, apiKey: openAiKey, fetchImpl,
    tokenField: 'max_completion_tokens',
  }));
  if (anthropicKey) adapters.push(createAnthropicAdapter({ apiKey: anthropicKey, fetchImpl }));
  if (geminiKey) adapters.push(createGeminiAdapter({ apiKey: geminiKey, fetchImpl }));
  if (xaiKey) adapters.push(createOpenAiCompatibleAdapter({
    id: 'xai', displayName: 'xAI', endpoint: XAI_ENDPOINT, apiKey: xaiKey, fetchImpl,
  }));
  if (openRouterKey) adapters.push(createOpenAiCompatibleAdapter({
    id: 'openrouter', displayName: 'OpenRouter', endpoint: OPENROUTER_ENDPOINT, apiKey: openRouterKey, fetchImpl,
  }));
  return adapters;
}
