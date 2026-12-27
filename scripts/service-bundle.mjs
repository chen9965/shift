import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const root = fileURLToPath(new URL('../', import.meta.url));

export function bundleService({ write }) {
  return build({
    absWorkingDir: root,
    write,
    entryPoints: ['src/server/index.ts'],
    outfile: 'dist/shift-service.cjs',
    bundle: true,
    // Keep dependency names relative to this checkout even when node_modules
    // is a junction into another worktree. Avoid embedding local paths in the bundle.
    preserveSymlinks: true,
    metafile: true,
    platform: 'node',
    target: 'node24',
    format: 'cjs',
    external: ['bufferutil', 'utf-8-validate'],
    // The skills SDK uses createRequire(import.meta.url) in its ESM distribution.
    define: { 'import.meta.url': 'shiftModuleUrl', 'import.meta.dirname': '__dirname' },
    banner: { js: "const shiftModuleUrl = require('node:url').pathToFileURL(__filename).href;" },
  });
}

// Two matching copies can both be stale. Rebuild in memory so checking a
// release can never repair or overwrite the files that are being checked.
export async function verifyServiceBundle({ desktop, archive }) {
  const { outputFiles: [fresh] } = await bundleService({ write: false });
  const check = (label, actual) => {
    if (!actual.equals(fresh.contents)) {
      throw new Error(`${label} does not match the current Shift service source. Rebuild before staging.`);
    }
  };
  check('dist/shift-service.cjs', await readFile(fresh.path));
  check('Windows backend', await readFile(desktop));
  if (archive) {
    // Read just the npm member on stdout. Do not extract the archive to disk.
    const member = execFileSync('tar', ['-xOzf', path.basename(archive), 'package/dist/shift-service.cjs'], {
      cwd: path.dirname(archive),
      windowsHide: true,
      maxBuffer: fresh.contents.length + 65536,
    });
    check('CLI archive', member);
  }
}
