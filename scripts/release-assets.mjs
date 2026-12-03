import { copyFile, readFile, stat, writeFile } from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('../', import.meta.url));
const { version } = JSON.parse(await readFile(path.join(root, 'desktop/package.json'), 'utf8'));
const tag = process.argv[2] || 'desktop-v' + version + '-preview.1';
if (!/^[\w.-]+$/.test(tag)) throw new Error('Invalid release tag');
const dir = path.join(root, 'desktop', 'release', version);
const installer = 'Shift-Setup-' + version + '-x64.exe';
await stat(path.join(dir, installer));
const assets = ['AGENTS.md', 'Install-Shift.ps1', 'Connect-Shift.ps1'];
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
  '对话输入框的「＋」可进入计划、持续目标和并行工作。技能市场可以发现、安装、使用和管理技能。',
  '',
  '[SHA-256 清单](' + url + 'SHA256SUMS)',
];
await writeFile(path.join(dir, 'release-notes.md'), body.join('\n') + '\n');
console.log(dir);
