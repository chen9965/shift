import { copyFile, link, mkdir, readdir, readFile, rename, stat, writeFile } from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { verifyReleaseFiles } from './verify-release-files.mjs';
const root = fileURLToPath(new URL('../', import.meta.url));
const { version } = JSON.parse(await readFile(path.join(root, 'desktop/package.json'), 'utf8'));
const local = process.argv.slice(2).includes('--local');
const verifyOnly = process.argv.slice(2).includes('--verify');
const tag = local || verifyOnly ? null : (process.argv[2] || process.env.SHIFT_RELEASE_TAG || 'v' + version);
if (tag !== null && !/^[\w.-]+$/.test(tag)) throw new Error('Invalid release tag');
const build = path.join(root, 'desktop', 'release', version);
const dir = path.join(build, local ? 'preview' : 'publish');
const installer = 'Shift-Setup-' + version + '-x64.exe';
const sourceDir = verifyOnly ? dir : build;
await stat(path.join(sourceDir, installer));
const assets = ['AGENTS.md', 'Install-Shift.ps1', 'Connect-Shift.ps1'];
const tarball = 'shift-run-cli-' + version + '.tgz';
await verifyReleaseFiles({
  build,
  installer: path.join(sourceDir, installer),
  archive: local || verifyOnly ? path.join(sourceDir, tarball) : undefined,
});
// CI produces the npm tarball after the initial Windows staging step.
// Verification must never recreate a missing artifact or update checksums.
if (verifyOnly) process.exit(0);
await mkdir(dir, { recursive: true });
const binaries = local ? [installer, tarball] : [installer];
const allowed = new Set([installer, tarball, ...assets, 'SHA256SUMS', 'release-notes.md']);
for (const entry of await readdir(dir, { withFileTypes: true })) {
  if (!entry.isFile() || !allowed.has(entry.name)) throw new Error('Unexpected entry in publish directory: ' + entry.name);
}
// A local preview stages both existing binaries on the same volume. CI adds
// its separately packed tarball to publish/ after the desktop build.
for (const name of binaries) {
  const source = path.join(build, name), published = path.join(dir, name);
  const from = await stat(source), prior = await stat(published).catch(error => {
    if (error.code !== 'ENOENT') throw error;
  });
  if (!from.isFile() || !from.size) throw new Error('Invalid build artifact: ' + name);
  if (prior && prior.dev === from.dev && prior.ino === from.ino) continue;
  const staged = path.join(build, '.publish-' + process.pid + '-' + name);
  try { await link(source, staged); }
  catch (error) {
    if (local || !['EPERM','ENOTSUP','EXDEV'].includes(error.code)) throw error;
    await copyFile(source, staged);
  }
  await rename(staged, published);
}
for (const name of assets)
  await copyFile(path.join(root, name.endsWith('.ps1') ? 'scripts' : '', name), path.join(dir, name));
const lines = [];
for (const name of [...binaries, ...assets]) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(path.join(dir, name))) hash.update(chunk);
  lines.push(hash.digest('hex') + '  ' + name);
}
await writeFile(path.join(dir, 'SHA256SUMS'), lines.join('\n') + '\n');
if (local) {
  console.log(dir);
  process.exit(0);
}
const url = 'https://github.com/chen9965/shift/releases/download/' + tag + '/';
const cli = url + 'shift-run-cli-' + version + '.tgz';
const body = [
  '## Shift ' + tag + ' · Arena Adaptive',
  '',
  '[Windows x64 安装包](' + url + installer + ') · [命令行和 Web 版](' + cli + ') · [安装指南](' + url + 'AGENTS.md) · [SHA256SUMS](' + url + 'SHA256SUMS)',
  '',
  'Two isolated patches, an independent challenge and a review based on diffs and test results. Choose **Parallel → Team Setup → Arena Adaptive**. [English guide](https://github.com/chen9965/shift/blob/' + tag + '/README.md#adaptive)',
  '',
  '两个补丁都通过了常规测试，遇到边界值时会怎样？打开「并行 → 配置分工 → Arena Adaptive」。两路各自修改代码，另一路独立找反例。你可以逐份查看差异和测试记录，决定是否应用。',
  '',
  '### 本次预览',
  '',
  '- 每份候选单独保存。修复任务按需启动。终审只看补丁、反例和检查证据，作者自评与上一轮推荐不会进入终审。证据不足时可以不选。',
  '- 内置 API 写入代理从 40 步起。产生新改动或新测试证据才有机会延长，反复读取不加步数。步数和实际计费请求数可能不同。',
  '- 默认仍为 Fast。写入时请选择已有提交、工作区干净的 Git 仓库。先在设置中连接模型，模型服务可能收费。',
  '- Linux 可选命令写入保护需要单独编译和配置。Windows 安装包不含该保护。预览版没有新的公开跑分。',
  '',
  '仓库 https://github.com/chen9965/shift',
  '',
  '### 已经在用编程助手',
  '',
  '- 安装本版技能包 `npx -y ' + cli + ' setup --install-skills`',
  '- 在 Claude Code 注册本地 MCP 服务 `claude mcp add shift -- npx -y ' + cli + ' mcp`',
  '- 检查本机可接入的客户端 `npx -y ' + cli + ' setup`',
  '',
  '### 在 macOS、Linux 或 Windows 使用 Web 版',
  '',
  '安装 Node.js 24 或更新版本后，运行 `npx -y ' + cli + '`。如果使用 API 密钥，请先在启动服务的环境中设置对应变量。Web 表单只接收变量名。',
  '',
  '[项目主页](https://github.com/chen9965/shift) · [中文使用说明](https://github.com/chen9965/shift/blob/' + tag + '/README.zh-CN.md) · [历史评测方法和成本](https://github.com/chen9965/shift/blob/' + tag + '/experiments/swebench-pro/README.md)',
];
await writeFile(path.join(dir, 'release-notes.md'), body.join('\n') + '\n');
console.log(dir);
