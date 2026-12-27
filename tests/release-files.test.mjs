import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { create } from 'tar';
import { verifyCliDist } from '../scripts/verify-release-files.mjs';

test('final CLI verification checks the runtime and renderer without extracting or rewriting the tarball', async t => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'shift-final-pack-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const dist = path.join(dir, 'dist');
  const archive = path.join(dir, 'cli.tgz');
  const files = ['cli.js', 'server/store.js', 'web-dist/index.html', 'shift-service.cjs'];
  for (const name of files) {
    await mkdir(path.dirname(path.join(dist, name)), { recursive: true });
    await writeFile(path.join(dist, name), name.repeat(12000));
  }
  const pack = entries => create({ cwd: dir, prefix: 'package', file: archive, gzip: true },
    entries.map(name => 'dist/' + name));
  const verify = () => verifyCliDist(archive, dist);
  await pack(files);
  const before = await readFile(archive);
  assert.equal(await verify(), files.length);
  for (const name of ['server/store.js', 'web-dist/index.html']) {
    const source = path.join(dist, name);
    const contents = await readFile(source);
    await writeFile(source, 'new version');
    await assert.rejects(verify(), /CLI archive differs from build/);
    await writeFile(source, contents);
  }
  assert.deepEqual(await readFile(archive), before);
  await assert.rejects(readFile(path.join(dir, 'package/dist/cli.js')), { code: 'ENOENT' });

  await pack(files.slice(1));
  await assert.rejects(verify(), /missing package\/dist\/cli\.js/);
  await pack([...files, 'server/store.js']);
  await assert.rejects(verify(), /duplicate CLI entry/);
  await writeFile(path.join(dist, 'obsolete.js'), 'stale');
  await pack([...files, 'obsolete.js']);
  await rm(path.join(dist, 'obsolete.js'));
  await assert.rejects(verify(), /Unexpected or duplicate CLI entry/);
});
