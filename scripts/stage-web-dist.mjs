import { cp, rm, stat } from 'node:fs/promises';
import path from 'node:path';

const source = path.resolve('desktop/dist');
const target = path.resolve('dist/web-dist');

try {
  const indexStat = await stat(path.join(source, 'index.html'));
  if (!indexStat.isFile()) throw new Error('missing index.html');
} catch {
  throw new Error('Built renderer not found at desktop/dist/index.html. Run "npm run build:web" first.');
}

// Vite recreates desktop/dist, so every standalone CLI build needs fresh notices.
await import('./distribution-notices.mjs');
await rm(target, { recursive: true, force: true });
await cp(source, target, { recursive: true });
console.log(`Staged standalone web bundle -> ${path.relative(process.cwd(), target)}`);
