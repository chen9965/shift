#!/usr/bin/env node
/**
 * NIGHT 1 worker substitute — uses DeepSeek API to simulate a coding agent.
 * NOT product code. Real agents are Claude Code / Codex from 12/05.
 * Usage: node worker-agent.mjs <worktree-path> <task> <worker-name>
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { execSync } from 'node:child_process';
import path from 'node:path';

const [,, wtPath, task, workerName] = process.argv;
if (!wtPath || !task || !workerName) {
  console.error('usage: node worker-agent.mjs <worktree> <task> <name>');
  process.exit(1);
}

const credPath = path.join(process.env.USERPROFILE, '.dsh', '.credentials.yaml');
const cred = readFileSync(credPath, 'utf8');
const keyMatch = cred.match(/DEEPSEEK_API_KEY:\s*(.+)/);
if (!keyMatch) { console.error('no DEEPSEEK_API_KEY'); process.exit(1); }
const apiKey = keyMatch[1].trim();

async function callLLM(messages) {
  const r = await fetch('https://api.deepseek.com/v1/chat/completions', {
    method: 'POST',
    headers: { 'Authorization': `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: 'deepseek-flash', messages, max_tokens: 2000 }),
  });
  if (!r.ok) { throw new Error(`DeepSeek ${r.status}: ${await r.text()}`); }
  const j = await r.json();
  return { text: j.choices[0].message.content, usage: j.usage };
}

const git = (cmd) => execSync(cmd, { cwd: wtPath, stdio: 'pipe' }).toString().trim();

console.log(`[${workerName}] calling DeepSeek...`);
const prompt = `You are worker ${workerName}. Task: ${task}\nThis repo is "shift", a CLI that schedules coding agents in git worktrees.\nCreate the content of docs/night1/${workerName}-notes.md: what you would do for this task in 3-5 bullet points, written in English.\nReturn ONLY the file content, no markdown fences.`;
const r1 = await callLLM([{ role: 'user', content: prompt }]);
const content = r1.text.replace(/^```markdown\n?|^```\n?/g, '').trim();
const cost1 = r1.usage.total_tokens * 0.27 / 1e6;

const dir = path.join(wtPath, 'docs', 'night1');
mkdirSync(dir, { recursive: true });
const fp = path.join(dir, `${workerName}-notes.md`);
writeFileSync(fp, content + '\n', 'utf8');
git('git add docs/night1/');
git(`git commit -m "docs(${workerName}): night-1 plan"`);

console.log(`[${workerName}] review pass...`);
const r2 = await callLLM([
  { role: 'user', content: `Review this plan and add a "## Risks" section with 2 risks:\n\n${content}\n\nReturn only the NEW section content.` }
]);
const riskContent = r2.text.replace(/^```markdown\n?|^```\n?/g, '').trim();
const cost2 = r2.usage.total_tokens * 0.27 / 1e6;

const existing = readFileSync(fp, 'utf8');
writeFileSync(fp, existing + '\n## Risks\n\n' + riskContent + '\n', 'utf8');
git('git add docs/night1/');
git(`git commit -m "docs(${workerName}): add risk analysis"`);

const totalCost = (cost1 + cost2).toFixed(6);
const commits = Number(git('git rev-list --count HEAD'));

const result = { worker: workerName, commits, addedLines: content.split('\n').length + riskContent.split('\n').length, costUsd: Number(totalCost), costSource: 'estimated' };
const outDir = path.join(wtPath, '..', 'shift', 'experiments', 'raw');
mkdirSync(outDir, { recursive: true });
writeFileSync(path.join(outDir, `night1-${workerName}.json`), JSON.stringify(result, null, 2));
console.log(`[${workerName}] done: ${commits} commits, $${totalCost}`);
