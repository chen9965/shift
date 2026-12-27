import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { list } from 'tar';
import { verifyServiceBundle } from './service-bundle.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));

// The CLI runs the individual JS modules. An up-to-date service bundle alone
// doesn't prove those modules, or the browser assets, made it into npm pack.
export async function verifyCliDist(archive, dist) {
  const files = new Map();
  for (const item of await readdir(dist, { recursive: true, withFileTypes: true })) {
    if (item.isDirectory()) continue;
    const file = path.join(item.parentPath, item.name);
    if (!item.isFile()) throw new Error('Unexpected build entry: ' + file);
    files.set('package/dist/' + path.relative(dist, file).split(path.sep).join('/'), file);
  }
  for (const name of ['cli.js', 'web-dist/index.html']) {
    if (!files.has('package/dist/' + name)) throw new Error('Build is missing dist/' + name);
  }

  // Archive names are lookup keys only. Never resolve them as local paths.
  const hashes = new Map();
  let invalid;
  await list({
    file: archive,
    strict: true,
    onReadEntry(entry) {
      if (!entry.path.startsWith('package/dist/') || entry.type === 'Directory') return;
      if (entry.type !== 'File' || !files.has(entry.path) || hashes.has(entry.path)) {
        invalid ??= entry.path;
        return;
      }
      const hash = createHash('sha256');
      hashes.set(entry.path, hash);
      entry.on('data', chunk => hash.update(chunk));
    },
  });
  if (invalid) throw new Error('Unexpected or duplicate CLI entry: ' + invalid);
  for (const [name, file] of files) {
    const actual = hashes.get(name);
    if (!actual) throw new Error('CLI archive is missing ' + name);
    const expected = createHash('sha256').update(await readFile(file)).digest('hex');
    if (actual.digest('hex') !== expected) throw new Error('CLI archive differs from build: ' + name);
  }
  return files.size;
}

export async function verifyReleaseFiles({ build, installer, archive }) {
  const resources = path.join(build, 'win-unpacked', 'resources');
  const backend = path.join('backend', 'shift-service.cjs');
  await verifyServiceBundle({ desktop: path.join(resources, backend), archive });

  // Use the same 7-Zip binary as electron-builder. Read the NSIS payload
  // directly without executing the installer or extracting a second copy.
  const requireDesktop = createRequire(new URL('../desktop/package.json', import.meta.url));
  const { path7za } = requireDesktop('7zip-bin');
  for (const name of [backend, 'app.asar']) {
    const expected = await readFile(path.join(resources, name));
    const actual = execFileSync(path7za, ['x', '-so', '-bd', '-y', path.basename(installer), path.join('resources', name)], {
      cwd: path.dirname(installer),
      windowsHide: true,
      maxBuffer: expected.length + 65536,
    });
    if (!actual.equals(expected)) throw new Error('Windows installer differs from build: ' + name);
  }
  if (archive) {
    const count = await verifyCliDist(archive, path.join(root, 'dist'));
    console.log('Verified Windows installer and ' + count + ' CLI runtime files.');
  }
}
