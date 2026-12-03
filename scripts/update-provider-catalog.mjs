import { readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';

const feed = 'https://models.dev/api.json';
const input = process.argv[2] ? await readFile(process.argv[2]) : Buffer.from(await (async () => {
  const res = await fetch(feed);
  if (!res.ok) throw new Error('models.dev HTTP ' + res.status);
  return res.arrayBuffer();
})());
const protocols = { '@ai-sdk/openai-compatible': 'openai-compatible', '@ai-sdk/openai': 'openai-responses', '@ai-sdk/anthropic': 'anthropic-messages' };
const known = {
  openai: ['openai-responses', 'https://api.openai.com/v1'],
  anthropic: ['anthropic-messages', 'https://api.anthropic.com/v1'],
  google: ['google-generative', 'https://generativelanguage.googleapis.com/v1beta'],
  openrouter: ['openai-compatible', 'https://openrouter.ai/api/v1'],
  groq: ['openai-compatible', 'https://api.groq.com/openai/v1'],
  xai: ['openai-compatible', 'https://api.x.ai/v1'],
};
const providers = [];
for (const p of Object.values(JSON.parse(input))) {
  const [kind, url] = known[p.id] ?? [protocols[p.npm], p.api];
  if (!kind || !url || !/^https:\/\/[a-z\d.-]+\.[a-z]{2,}(?:\/[a-z\d._/~%-]*)?$/i.test(url)) continue;
  const hostname = new URL(url).hostname;
  if (/(?:^|\.)(?:localhost|local|internal|lan|home|test|invalid|example)$/.test(hostname)) continue;
  if (!known[p.id] && (p.env?.length !== 1 || !/_(API_?KEY|KEY|TOKEN)$/.test(p.env[0]))) continue;
  if (/copilot|oauth|subscription|coding[- ]?plan|claude-code|codex/i.test(p.id + ' ' + p.name)) continue;
  const models = Object.entries(p.models ?? {}).filter(([, m]) =>
    (!m.provider?.npm || m.provider.npm === p.npm) && (!m.provider?.api || m.provider.api === url) &&
    (!m.provider?.shape || m.provider.shape === 'responses' && kind === 'openai-responses') &&
    (!m.modalities || m.modalities.output?.includes('text'))
  ).map(([id]) => id).sort();
  const workerOrder = models.filter(id => {
    const m = p.models[id];
    return m.tool_call === true && Number.isFinite(m.cost?.input) && m.cost.input >= 0 &&
      Number.isFinite(m.cost?.output) && m.cost.output >= 0;
  }).sort((a,b) => {
    const price = id => p.models[id].cost.input + p.models[id].cost.output;
    return price(a) - price(b) || a.localeCompare(b,'en');
  });
  if (models.length) providers.push({ id: p.id, label: p.name, kind, url, models, workerOrder });
}
providers.sort((a, b) => a.label.localeCompare(b.label, 'en'));
const output = { source: feed, sha256: createHash('sha256').update(input).digest('hex'), providers };
await writeFile(new URL('../src/server/provider-catalog.json', import.meta.url), JSON.stringify(output) + '\n');
console.log(providers.length + ' provider profiles');
