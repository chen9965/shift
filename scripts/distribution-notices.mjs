import { readFile, readdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = fileURLToPath(new URL('../', import.meta.url));
const desktop = path.join(root, 'desktop');
const lock = JSON.parse(await readFile(path.join(desktop, 'package-lock.json'), 'utf8'));
const notices = [];
const seen = new Set();
async function addPackage(dir) {
  const pkg = JSON.parse(await readFile(path.join(dir, 'package.json'), 'utf8'));
  const id = pkg.name + '@' + pkg.version;
  if (seen.has(id)) return;
  seen.add(id);
  const files = (await readdir(dir)).filter((name) =>
    /^(?:licen[cs]e|copying|notice)(?:[.\-]|$)|^ThirdPartyNoticeText\.txt$/i.test(name),
  );
  const texts = [];
  for (const name of files) {
    const body = await readFile(path.join(dir, name), 'utf8');
    texts.push(body.trim());
  }
  notices.push(id + ' (' + String(pkg.license || 'see package') + ')\n' + texts.join('\n\n'));
}
for (const [dir, item] of Object.entries(lock.packages)) {
  if (dir && !item.dev && !item.link) await addPackage(path.join(desktop, dir));
}
for (const name of ['@fontsource-variable/noto-sans-sc', '@fontsource/ibm-plex-mono', '@lucide/vue', 'dompurify', '@dicebear/core', '@dicebear/pixel-art']) {
  await addPackage(path.join(desktop, 'node_modules', name));
}
const backendPackages = JSON.parse(await readFile(path.join(root, 'dist/backend-package-paths.json'), 'utf8'));
for (const dir of backendPackages) await addPackage(path.join(root, dir));
for (const name of await readdir(path.join(root, 'licenses'))) {
  notices.push(name + '\n' + (await readFile(path.join(root, 'licenses', name), 'utf8')).trim());
}
const own = await readFile(path.join(root, 'LICENSE'), 'utf8');
await writeFile(
  path.join(desktop, 'dist', 'THIRD-PARTY-NOTICES.txt'),
  ['Shift\n' + own.trim(), ...notices.sort()].join('\n\n──────────\n\n') + '\n',
);
console.log('Included notices for ' + seen.size + ' packages and the bundled skill references.');
