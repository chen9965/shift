import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { auditWorkspacePatch } from '../dist/core/patch-audit.js';

test('workspace audit clips the patch by UTF-8 bytes before counting changes', async t => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'shift-audit-utf8-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  execFileSync('git', ['init', '-q'], { cwd: dir });
  await writeFile(path.join(dir, 'counter.js'), '// 界🌍\ncount++;\n');
  const audit = maxPatchBytes => auditWorkspacePatch(dir, { maxPatchBytes });
  const full = await audit();
  assert.equal(full.verdict, 'PASS');
  const prefix = full.patch.split('界')[0];
  assert.ok(full.patch.includes('界🌍'));
  const marker = '\n... [diff truncated]\n';
  for (const [extra, suffix] of [[0, ''], [2, ''], [3, '界'], [6, '界'], [7, '界🌍']]) {
    const clipped = await audit(Buffer.byteLength(prefix) + extra);
    assert.equal(clipped.truncated, true);
    assert.equal(clipped.verdict, 'WARN');
    assert.ok(clipped.findings.some(f => f.rule === 'patch-truncated'));
    assert.equal(clipped.patch, prefix + suffix + marker);
    assert.equal(clipped.stats.addedLines, 1);
  }
  const exact = await audit(Buffer.byteLength(full.patch));
  assert.equal(exact.truncated, false);
  assert.equal(exact.verdict, 'PASS');
  assert.equal(exact.patch, full.patch);
  assert.equal(exact.stats.addedLines, 2);
  assert.equal((await audit(0)).patch, marker);
});
