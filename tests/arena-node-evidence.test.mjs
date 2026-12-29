import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { testOutputPassed, testRunner } from '../dist/server/team-arena.js';

test('Node runtime flags can precede --test, but a script argument is not a test invocation', () => {
  for (const prefix of [
    ['--enable-source-maps'], ['--no-warnings', '--import', './setup.mjs'],
    ['-r', './setup.cjs'], ['--test-reporter=tap'], ['--conditions', 'development'],
  ]) assert.equal(testRunner('node', [...prefix, '--test', 'suite.mjs']), true, prefix.join(' '));
  for (const prefix of [
    ['app.js'], ['--'], ['--enable-source-maps', 'app.js'], ['--import'], ['-r'],
    ['-e', 'run()'], ['--eval=run()'], ['--run', 'build'], ['--help'],
  ]) assert.equal(testRunner('node', [...prefix, '--test']), false, prefix.join(' '));
});

for (const reporter of ['tap', 'spec']) {
  test(`Arena requires a real Node ${reporter} pass when filters leave empty files`, async t => {
    const cwd = await mkdtemp(join(tmpdir(), 'shift-node-evidence-'));
    t.after(() => rm(cwd, { recursive: true, force: true, maxRetries: 3 }));
    await writeFile(join(cwd, 'first.test.mjs'), `
      import test from 'node:test';
      console.log('pass 9'); // TAP prefixes this diagnostic with "# ".
      test('selected', () => {});
      test.skip('skipped', () => {});
      test('broken', () => { throw Error('failed check'); });
    `);
    await writeFile(join(cwd, 'second file.mjs'), `
      import test from 'node:test';
      test('other', () => {});
    `);
    const env = { ...process.env };
    delete env.NODE_TEST_CONTEXT; // Let the child run an independent Node test suite.
    for (const pattern of ['missing', 'skipped', 'selected', 'selected|broken']) {
      const result = spawnSync(process.execPath, [
        '--test', '--test-reporter=' + reporter, '--test-name-pattern=' + pattern,
        'first.test.mjs', 'second file.mjs',
      ], { cwd, env, encoding: 'utf8', windowsHide: true });
      assert.equal(result.status, pattern.includes('broken') ? 1 : 0, result.stderr);
      assert.equal(testOutputPassed(result.stdout), pattern === 'selected', result.stdout);
    }
  });
}
