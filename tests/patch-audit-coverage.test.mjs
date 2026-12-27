import assert from 'node:assert/strict';
import test from 'node:test';
import { auditUnifiedDiff, formatPatchAuditMarkdown } from '../dist/core/patch-audit.js';

const patch = 'diff --git a/app.js b/app.js\n--- a/app.js\n+++ b/app.js\n@@ -0,0 +1 @@\n+run();\n';

test('a partial patch cannot receive a clean audit even if the prefix is clean', () => {
  for (const prefix of [patch, '']) {
    const report = auditUnifiedDiff(prefix, [], { truncated: true });
    assert.equal(report.verdict, 'WARN');
    assert.ok(report.score < 100);
    assert.deepEqual(report.findings.map(f => f.rule), ['patch-truncated']);
    const markdown = formatPatchAuditMarkdown(report);
    assert.match(markdown, /truncated/i);
    assert.doesNotMatch(markdown, /Zero anti-cheat|100\/100/);
  }
});

test('partial coverage preserves blockers and leaves complete reports unchanged', () => {
  const report = auditUnifiedDiff(patch, [{ path: 'tests/app.test.js', status: 'D' }], { truncated: true });
  assert.equal(report.verdict, 'FAIL');
  assert.ok(report.findings.some(f => f.rule === 'test-file-deleted'));
  assert.match(formatPatchAuditMarkdown(report), /patch-truncated/);
  const complete = auditUnifiedDiff(patch);
  assert.equal(complete.verdict, 'PASS');
  assert.equal(complete.score, 100);
  assert.doesNotMatch(formatPatchAuditMarkdown(complete), /truncated/i);
});
