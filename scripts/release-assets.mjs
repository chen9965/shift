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
const allowed = new Set([installer, ...assets, 'SHA256SUMS', 'release-notes.md']);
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
  '## Windows x64',
  '',
  '[下载安装程序](' + url + installer + ') · [交给我的 Agent 安装和配置 Shift（AGENTS.md）](' + url + 'AGENTS.md)',
  '',
  '把本页的 AGENTS.md 交给正在使用的 Agent，它可以安装同版本的桌面程序，接入你指定的模型，并读回模型目录。',
  '',
  '在对话里选择「＋ → 并行工作」并发送目标。独立子代理可同时执行，点模型看过程，点交付文件看预览。技能市场支持将已启用的技能聘为员工。',
  '',
  '[SHA-256 清单](' + url + 'SHA256SUMS)',
];
await writeFile(path.join(dir, 'release-notes.md'), body.join('\n') + '\n');
console.log(dir);
