import { writeFile } from 'node:fs/promises';
import { bundleService } from './service-bundle.mjs';

const result = await bundleService({ write: true });
const packages = new Set();
for (const name of Object.keys(result.metafile.inputs)) {
  const match = name.replaceAll('\\', '/').match(/^((?:.*\/)?node_modules\/(?:@[^/]+\/)?[^/]+)/);
  if (match) packages.add(match[1]);
}
await writeFile('dist/backend-package-paths.json', JSON.stringify([...packages].sort()));
