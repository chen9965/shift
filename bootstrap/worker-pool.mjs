#!/usr/bin/env node
/**
 * NIGHT 1 worker — 调用号池反代（OpenAI 兼容格式）
 * 每个 worker 分配不同模型，实现"多模型角色"噱头
 * Usage: node worker-pool.mjs <worktree-path> <task> <worker-name> <model>
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';

const [,, wtPath, task, workerName, model] = process.argv;
if (!wtPath || !task || !workerName || !model) {
  console.error('usage: node worker-pool.mjs <worktree> <task> <name> <model>');
  process.exit(1);
}

const BASE = process.env.SHIFT_RESEARCH_BASE_URL?.trim().replace(/\/+$/, '');
const KEY = process.env.SHIFT_RESEARCH_API_KEY;
if (!BASE || !KEY) throw new Error('Configure SHIFT_RESEARCH_BASE_URL and SHIFT_RESEARCH_API_KEY locally.');

async function callLLM(messages, maxTokens = 3000) {
  const r = await fetch(`${BASE}/chat/completions`, {
    method: 'POST',
    redirect: 'error',
    headers: { 'Authorization': `Bearer ${KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ model, messages, max_tokens: maxTokens, temperature: 0.7 }),
  });
  if (!r.ok) { throw new Error(`${model}: HTTP ${r.status}`); }
  const j = await r.json();
  return { text: j.choices[0].message.content, tokens: j.usage?.total_tokens ?? 0 };
}

const git = (...args) => execFileSync('git', args, { cwd: wtPath, stdio: 'pipe', windowsHide: true });

console.log(`[${workerName}] model=${model} calling pool...`);
const prompt = `You are worker ${workerName} on the "shift" project (a CLI that schedules coding agents in git worktrees). Task: ${task}\n\nRead the repo context: this is a TypeScript CLI, zero runtime dependencies, MIT license. The project helps developers run N coding agents in parallel, each in its own git worktree.\n\nCreate the content of docs/night1/${workerName}-${workerName === 'worker-1' ? 'contributing-guide' : workerName === 'worker-2' ? 'architecture-notes' : workerName === 'worker-3' ? 'risk-assessment' : workerName === 'worker-4' ? 'competitive-landscape' : workerName === 'worker-5' ? 'quickstart-draft' : workerName === 'worker-6' ? 'windows-landmines' : workerName === 'worker-7' ? 'launch-tweets' : workerName === 'worker-8' ? 'report-design' : workerName === 'worker-9' ? 'dataset-repo-design' : workerName === 'worker-10' ? 'curve-spec' : workerName === 'worker-11' ? 'cold-start' : 'competitor-gaps'}.md\n\nWrite 300-600 words in English. Be specific, not generic. Reference the actual project files you read.\nReturn ONLY the file content, no markdown fences.`;

const r1 = await callLLM([{ role: 'user', content: prompt }], 4000);
const content = r1.text.replace(/^```markdown\n?|^```\n?/g, '').trim();

const dir = path.join(wtPath, 'docs', 'night1');
mkdirSync(dir, { recursive: true });
const fp = path.join(dir, `${workerName}-${workerName.split('-')[1]}-${['contributing-guide','architecture-notes','risk-assessment','competitive-landscape','quickstart-draft','windows-landmines','launch-tweets','report-design','dataset-repo-design','curve-spec','cold-start','competitor-gaps'][parseInt(workerName.split('-')[1])-1]}.md`);
writeFileSync(fp, content + '\n', 'utf8');
git('add', '--', 'docs/night1/');
git('commit', '-m', `docs(${workerName}/${model}): night-1 deliverable`);

console.log(`[${workerName}] done: model=${model}, tokens=${r1.tokens}`);
const result = { worker: workerName, model, tokens: r1.tokens, file: path.basename(fp) };
const outDir = path.join(wtPath, '..', 'shift', 'experiments', 'raw');
mkdirSync(outDir, { recursive: true });
writeFileSync(path.join(outDir, `night1-${workerName}.json`), JSON.stringify(result, null, 2));
