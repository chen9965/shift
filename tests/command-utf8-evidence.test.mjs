import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { git } from '../dist/core/git-index.js';
import { runTool } from '../dist/server/tools.js';

async function workspace(t) {
  const dir = await realpath(await mkdtemp(path.join(os.tmpdir(), 'shift-command-')));
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 3 }));
  return dir;
}

async function run(dir, args) {
  let receipt;
  const ctx = {
    session: { executionPath: dir, mode: 'isolated', teamId: 'team' },
    signal: new AbortController().signal,
    emit(kind, data) { if (kind === 'tool.result') receipt = data; },
    approve: async () => true,
  };
  const output = JSON.parse(await runTool(ctx, 'run_command', { program: process.execPath, args }));
  assert.equal(output.exitCode, 0, output.error || output.stderr);
  return { output, receipt };
}

test('a complete multilingual Node test run counts as Arena evidence', async t => {
  const dir = await workspace(t);
  await git(dir, ['init']);
  await git(dir, ['-c', 'user.name=Test', '-c', 'user.email=test@example.org',
    'commit', '--allow-empty', '-m', 'base']);
  await writeFile(path.join(dir, 'suite.mjs'), `
    import test from 'node:test';
    test('example', () => console.log('文'.repeat(30000)));
  `);
  // Let the child run its own suite without Node's recursive invocation guard.
  const parent = process.env.NODE_TEST_CONTEXT;
  delete process.env.NODE_TEST_CONTEXT;
  t.after(() => { if (parent !== undefined) process.env.NODE_TEST_CONTEXT = parent; });
  const { output, receipt } = await run(dir, ['--test', '--test-reporter=tap', 'suite.mjs']);
  assert.match(output.stdout, /# pass 1/);
  assert.ok(output.stdout.length < 32000);
  assert.equal(output.truncated, false);
  assert.ok(receipt.checkedTree);
  assert.equal(receipt.testsPassed, true);
});

test('run_command keeps UTF-8 characters split across writes on both streams', async t => {
  const { output } = await run(await workspace(t), ['-e', `
    const text = Buffer.from('中文🚀');
    process.stdout.write(text.subarray(0, 1));
    process.stderr.write(text.subarray(0, 8));
    setTimeout(() => {
      process.stdout.write(text.subarray(1));
      process.stderr.write(text.subarray(8));
    }, 75);
  `]);
  assert.equal(output.stdout, '中文🚀');
  assert.equal(output.stderr, '中文🚀');
  assert.equal(output.truncated, false);
});

test('actual truncation preserves the output prefix and the other stream', async t => {
  const { output } = await run(await workspace(t), ['-e', `
    process.stdout.write('a'.repeat(31999) + '🚀end');
    process.stderr.write('b'.repeat(32000));
  `]);
  assert.equal(output.truncated, true);
  assert.equal(output.stdout.length, 31999);
  assert.ok(output.stdout.isWellFormed());
  assert.equal(output.stderr.length, 32000);
});
