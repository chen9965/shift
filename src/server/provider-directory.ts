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
};
export function credentialVariable(url: string) { return environment[url]?.find(key => !!process.env[key]); }
