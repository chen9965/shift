import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { verifyServiceBundle } from '../scripts/service-bundle.mjs';

test('release staging verifies both packaged services against source without modifying them', async t => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'shift-release-check-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const desktop = path.join(dir, 'shift-service.cjs');
  const archive = path.join(dir, 'cli.tgz');
  const member = 'package/dist/shift-service.cjs';
  await mkdir(path.join(dir, 'package/dist'), { recursive: true });
  const current = await readFile(new URL('../dist/shift-service.cjs', import.meta.url));
  const pack = async bytes => {
    await writeFile(path.join(dir, member), bytes);
    execFileSync('tar', ['-czf', 'cli.tgz', member], { cwd: dir, windowsHide: true });
  };
  const stale = Buffer.from('previous build');
  await writeFile(desktop, stale);
  await pack(stale);
  await assert.rejects(verifyServiceBundle({ desktop, archive }), /Windows backend does not match/);
  assert.deepEqual(await readFile(desktop), stale);
  await writeFile(desktop, current);
  const before = await readFile(archive);
  await assert.rejects(verifyServiceBundle({ desktop, archive }), /CLI archive does not match/);
  assert.deepEqual(await readFile(archive), before);
  await pack(current);
  await verifyServiceBundle({ desktop, archive });
});
