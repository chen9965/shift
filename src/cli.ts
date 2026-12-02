#!/usr/bin/env node
import path from 'node:path';
import { startShift } from './server/index.js';
const args = process.argv.slice(2);
if (args.includes('--help') || !args.includes('--data-dir')) {
  console.log(
    'shift --data-dir <absolute directory> [--web-root <desktop/dist>]\nThe desktop app provides native pickers and system credential storage.',
  );
  if (!args.includes('--help')) process.exitCode = 2;
} else {
  const arg = (name: string) => {
    const index = args.indexOf(name);
    if (index < 0) return undefined;
    const value = args[index + 1];
    if (!value || value.startsWith('--')) throw new Error('Missing ' + name);
    return path.resolve(value);
  };
  const service = await startShift({ dataDir: arg('--data-dir')!, webRoot: arg('--web-root') });
  console.log(service.launchUrl);
  const stop = () => {
    void service.close().catch((e) => {
      console.error(e.message);
      process.exitCode = 1;
    });
  };
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
}
