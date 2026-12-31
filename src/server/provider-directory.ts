import snapshot from './provider-catalog.json' with { type: 'json' };
import { apiRoot } from './provider-endpoints.js';
import type { Kind } from './protocol.js';

export const providers = snapshot.providers.map(p => ({ ...p, kind: p.kind as Kind, url: apiRoot(p.url, p.kind as Kind) }));
export function publicProfile(kind: Kind, url: string) {
  return providers.find(p => p.kind === kind && p.url === url);
}

// A public directory cannot authorize sending an environment secret to a host.
const environment: Record<string, string[]> = {
  'https://api.openai.com/v1': ['OPENAI_API_KEY'],
  'https://api.anthropic.com/v1': ['ANTHROPIC_API_KEY'],
  'https://generativelanguage.googleapis.com/v1beta': ['GEMINI_API_KEY', 'GOOGLE_API_KEY', 'GOOGLE_GENERATIVE_AI_API_KEY'],
  'https://openrouter.ai/api/v1': ['OPENROUTER_API_KEY'],
  'https://api.deepseek.com/v1': ['DEEPSEEK_API_KEY'],
  'https://api.x.ai/v1': ['XAI_API_KEY'],
  'https://api.groq.com/openai/v1': ['GROQ_API_KEY'],
  'https://opencode.ai/zen/go/v1': ['OPENCODE_API_KEY'],
  'https://opencode.ai/zen/v1': ['OPENCODE_API_KEY'],
  'https://opencode.ai/inference/go/openai/v1': ['OPENCODE_API_KEY'],
  'https://api.minimax.io/anthropic/v1': ['MINIMAX_API_KEY'],
  'https://api.minimaxi.com/anthropic/v1': ['MINIMAX_API_KEY'],
  'https://api.moonshot.cn/v1': ['MOONSHOT_API_KEY'],
  'https://api.moonshot.ai/v1': ['MOONSHOT_API_KEY'],
  'https://open.bigmodel.cn/api/paas/v4': ['ZHIPU_API_KEY', 'ZAI_API_KEY'],
  'https://api.z.ai/api/paas/v4': ['ZAI_API_KEY', 'ZHIPU_API_KEY'],
  'https://dashscope.aliyuncs.com/compatible-mode/v1': ['DASHSCOPE_API_KEY'],
  'https://api.siliconflow.cn/v1': ['SILICONFLOW_API_KEY'],
  'https://api.mistral.ai/v1': ['MISTRAL_API_KEY'],
  'https://api.together.xyz/v1': ['TOGETHER_API_KEY'],
  'https://api.fireworks.ai/inference/v1': ['FIREWORKS_API_KEY'],
  'https://api.cerebras.ai/v1': ['CEREBRAS_API_KEY'],
  'https://api.aimlapi.com/v1': ['AIMLAPI_API_KEY'],
  'https://api.trustedrouter.com/v1': ['TRUSTEDROUTER_API_KEY'],
};
export function credentialNameHint(url: string) { return environment[url]?.[0]; }
export function credentialVariable(url: string) { return environment[url]?.find(key => !!process.env[key]?.trim()); }
