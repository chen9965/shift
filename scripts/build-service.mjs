import { build } from 'esbuild';
import { writeFile } from 'node:fs/promises';

const result = await build({
  entryPoints: ['src/server/index.ts'],
  outfile: 'dist/shift-service.cjs',
  bundle: true,
  metafile: true,
  platform: 'node',
  target: 'node24',
  format: 'cjs',
  external: ['bufferutil', 'utf-8-validate'],
  // The skills SDK uses createRequire(import.meta.url) in its ESM distribution.
  define: { 'import.meta.url': 'shiftModuleUrl', 'import.meta.dirname': '__dirname' },
  banner: { js: "const shiftModuleUrl = require('node:url').pathToFileURL(__filename).href;" },
});
const packages = new Set();
for (const name of Object.keys(result.metafile.inputs)) {
  const match = name.replaceAll('\\', '/').match(/^((?:.*\/)?node_modules\/(?:@[^/]+\/)?[^/]+)/);
  if (match) packages.add(match[1]);
}
await writeFile('dist/backend-package-paths.json', JSON.stringify([...packages].sort()));
