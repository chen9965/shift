import { copyFile, link, mkdir, readdir, readFile, rename, stat, writeFile } from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('../', import.meta.url));
const { version } = JSON.parse(await readFile(path.join(root, 'desktop/package.json'), 'utf8'));
const tag = process.argv[2] || process.env.SHIFT_RELEASE_TAG || 'desktop-v' + version + '-preview.1';
if (!/^[\w.-]+$/.test(tag)) throw new Error('Invalid release tag');
const build = path.join(root, 'desktop', 'release', version);
const dir = path.join(build, 'publish');
await mkdir(dir, { recursive: true });
const installer = 'Shift-Setup-' + version + '-x64.exe';
await stat(path.join(build, installer));
const assets = ['AGENTS.md', 'Install-Shift.ps1', 'Connect-Shift.ps1'];
const allowed = new Set([installer, 'shift-run-cli-' + version + '.tgz', ...assets, 'SHA256SUMS', 'release-notes.md']);
for (const entry of await readdir(dir, { withFileTypes: true })) {
  if (!entry.isFile() || !allowed.has(entry.name)) throw new Error('Unexpected entry in publish directory: ' + entry.name);
}
const source = path.join(build, installer), published = path.join(dir, installer);
const from = await stat(source), prior = await stat(published).catch(error => {
  if (error.code !== 'ENOENT') throw error;
});
if (!prior || prior.dev !== from.dev || prior.ino !== from.ino) {
  const staged = path.join(build, '.publish-' + process.pid + '-' + installer);
  try { await link(source, staged); }
  catch (error) {
    if (!['EPERM','ENOTSUP','EXDEV'].includes(error.code)) throw error;
    await copyFile(source, staged);
  }
  await rename(staged, published);
}
for (const name of assets)
  await copyFile(path.join(root, name.endsWith('.ps1') ? 'scripts' : '', name), path.join(dir, name));
const lines = [];
for (const name of [installer, ...assets]) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(path.join(dir, name))) hash.update(chunk);
  lines.push(hash.digest('hex') + '  ' + name);
}
await writeFile(path.join(dir, 'SHA256SUMS'), lines.join('\n') + '\n');
const url = 'https://github.com/chen9965/shift/releases/download/' + tag + '/';
const body = [
  '## Shift ' + tag + ' · Windows x64 安装包与跨平台本地 Web 模式',
  '',
  '[下载 Windows 安装程序](' + url + installer + ') · [交给我的 Agent 安装和配置 Shift（AGENTS.md）](' + url + 'AGENTS.md) · [SHA-256 清单](' + url + 'SHA256SUMS)',
  '',
  'macOS / Linux / Windows 一行命令免克隆启动本地 Web 工作台（需 Node 24+）：`npx -y ' + url + 'shift-run-cli-' + version + '.tgz`。Windows 用户可直接下载上方安装程序，或把本页 `AGENTS.md` 交给正在使用的编程 Agent 自动校验 `SHA256SUMS` 并安装配置。',
  '',
  '### 核心亮点',
  '',
  '- **独特的并行编排架构**：依赖感知 DAG 自动拆解任务、作用域上下文交接、独立 Git Worktree 并发修改与跑测，一屏统一 `+/-` Diff 审阅后一键采纳。',
  '- **把行业名人招成 AI 员工 · 内置 Skill 市场**：将公开方法论 Skill 一键录用为带工牌头像和工作履历的 AI 员工并编入并行团队；开箱自带 Garry Tan（`gstack` 产品评审）与 Matt Pocock（TDD），内置市场支持从 skills.sh、GitHub 任意技能仓库与本地目录招录。',
  '- **跨平台本地 Web 模式（macOS / Linux / Windows）**：新增 `npm run build:web && npm run web -- --workspace <仓库>` 及独立 `npm pack` 打包支持，零 Electron 下载即可在浏览器本地使用完整功能。',
  '- **原生订阅直连与规则级安全审批**：零加价复用本机 Claude Code / Codex / OpenCode / Google Antigravity，兼容 Models.dev 280+ 四协议 API、Ollama / LM Studio 及多账户 `0ms` 故障转移；只读命令静默放行、按前缀一键「始终允许」，高危命令与 `.env`/私钥写入全模式硬拦截。',
  '- **实测基准**：仅用平价 `DeepSeek V4.1 Flash` 在离线容器下跑完 SWE-bench Pro V2 HARD-51 全量 51 题取得 **`48/51 = 94.12%`**（单题不到 `$0.40`），完整 SHA-256 账本见 [experiments/swebench-pro/README.md](https://github.com/chen9965/shift/blob/' + tag + '/experiments/swebench-pro/README.md)。',
];
await writeFile(path.join(dir, 'release-notes.md'), body.join('\n') + '\n');
console.log(dir);
