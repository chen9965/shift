import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { runTool, toolsFor } from '../dist/server/tools.js';

async function workspace(t, text) {
  const dir = await realpath(await mkdtemp(path.join(os.tmpdir(), 'shift-read-')));
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 3 }));
  const file = path.join(dir, 'module.ts');
  await writeFile(file, text);
  const ctx = {
    session: { executionPath: dir, mode: 'ask' },
    signal: new AbortController().signal,
    emit() {},
    approve: async () => true,
  };
  const call = async (name, args) => JSON.parse(await runTool(ctx, name, { path: 'module.ts', ...args }));
  return { file, ctx, call, read: args => call('read_file', args) };
}

test('read_file exposes the whole file across Unicode-safe pages before replacement', async t => {
  const source = 'a'.repeat(99999) + '🚀' + '文'.repeat(100001) + '\nexport const tail = 42;\n';
  const { read, file, call } = await workspace(t, source);
  const first = await read();
  assert.equal(first.truncated, true);
  assert.equal(first.nextOffset, 99999);
  assert.ok(first.text.isWellFormed());
  assert.ok((await read({ offset: 100000 })).error);
  assert.ok((await read({ offset: source.length + 1 })).error);
  const second = await read({ offset: first.nextOffset, expectedHash: first.sha256 });
  assert.ok(second.text.startsWith('🚀'));
  const last = await read({ offset: second.nextOffset, expectedHash: first.sha256 });
  assert.equal(last.nextOffset, null);
  assert.equal(last.truncated, false);
  const whole = first.text + second.text + last.text;
  assert.equal(whole, source);
  const result = await call('write_file', { content: '// edit\n' + whole, expectedHash: first.sha256 });
  assert.equal(result.error, undefined);
  assert.equal(await readFile(file, 'utf8'), '// edit\n' + source);
});

test('read_file rejects a continuation from a different file revision', async t => {
  const { read, file } = await workspace(t, 'a'.repeat(100001));
  const first = await read();
  await writeFile(file, 'b'.repeat(100001));
  const next = await read({ offset: 100000, expectedHash: first.sha256 });
  assert.ok(next.error);
  assert.equal(next.text, undefined);
});

test('read_file accepts the original path-only call and advertises its continuation inputs', async t => {
  const { read, ctx } = await workspace(t, 'a'.repeat(100000));
  const result = await read();
  assert.equal(result.truncated, false);
  assert.equal(result.nextOffset, null);
  assert.equal(result.text.length, 100000);
  assert.ok((await read({ offset: -1 })).error);
  const schema = toolsFor(ctx).find(t => t.function.name === 'read_file').function.parameters;
  assert.deepEqual(schema.required, ['path']);
  assert.ok(schema.properties.offset && schema.properties.expectedHash);
});
