import type { Profile } from './connections.js';

export interface EnvPreset {
  envName: string;
  label: string;
  kind: 'openai-compatible' | 'anthropic-messages' | 'google-generative';
  baseUrl: string;
  model: string;
}

export const ENV_PROVIDER_PRESETS: readonly EnvPreset[] = [
  {
    envName: 'DEEPSEEK_API_KEY',
    label: 'DeepSeek (env)',
    kind: 'openai-compatible',
    baseUrl: 'https://api.deepseek.com/v1',
    model: 'deepseek-chat',
  },
  {
    envName: 'OPENROUTER_API_KEY',
    label: 'OpenRouter (env)',
    kind: 'openai-compatible',
    baseUrl: 'https://openrouter.ai/api/v1',
    model: 'deepseek/deepseek-chat',
  },
  {
    envName: 'OPENAI_API_KEY',
    label: 'OpenAI (env)',
    kind: 'openai-compatible',
    baseUrl: 'https://api.openai.com/v1',
    model: 'gpt-4.1-mini',
  },
  {
    envName: 'ANTHROPIC_API_KEY',
    label: 'Anthropic (env)',
    kind: 'anthropic-messages',
    baseUrl: 'https://api.anthropic.com/v1',
    model: 'claude-sonnet-4-5',
  },
  {
    envName: 'GEMINI_API_KEY',
    label: 'Google Gemini (env)',
    kind: 'google-generative',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    model: 'gemini-2.5-flash',
  },
  {
    envName: 'AIMLAPI_API_KEY',
    label: 'AI/ML API (env)',
    kind: 'openai-compatible',
    baseUrl: 'https://api.aimlapi.com/v1',
    model: 'deepseek/deepseek-chat',
  },
  {
    envName: 'TRUSTEDROUTER_API_KEY',
    label: 'TrustedRouter (env)',
    kind: 'openai-compatible',
    baseUrl: 'https://api.trustedrouter.com/v1',
    model: 'deepseek/deepseek-v4.1-flash',
  },
];

// Discovery alone never grants automatic routing. Keep this order separate from
// the preset list and from the desktop picker. Roots above are canonical API roots.
const automaticOrder = [
  'DEEPSEEK_API_KEY',
  'OPENAI_API_KEY',
  'ANTHROPIC_API_KEY',
  'GEMINI_API_KEY',
];

export function automaticPriority(profile: Pick<Profile, 'kind' | 'envName' | 'baseUrl'>): number | null {
  const { kind, baseUrl, envName } = profile;
  if (kind === 'routing-group') return automaticOrder.length + 2;
  if (!baseUrl) return automaticOrder.length + 3;

  // Recognize persisted and renamed connections. A different key name must
  // not make an explicit-only root eligible for automatic selection.
  const key = envName?.toUpperCase();
  const preset = ENV_PROVIDER_PRESETS.find(p => p.envName === key);
  if (preset) {
    const rank = automaticOrder.indexOf(preset.envName);
    return rank >= 0 && baseUrl === preset.baseUrl && kind === preset.kind ? rank + 1 : null;
  }
  if (ENV_PROVIDER_PRESETS.some(p => p.baseUrl === baseUrl && !automaticOrder.includes(p.envName))) return null;
  return key === 'SHIFT_API_KEY' ? 0 : automaticOrder.length + 1;
}
