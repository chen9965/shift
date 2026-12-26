import assert from 'node:assert/strict';
import test from 'node:test';
import { auditUnifiedDiff } from '../dist/core/patch-audit.js';

test('patch audit counts prefix operators and keeps finding line numbers in sync', () => {
  const report = auditUnifiedDiff([
    'diff --git a/counter.js b/counter.js',
    '--- a/counter.js',
    '+++ b/counter.js',
    '@@ -4,2 +4,3 @@',
    '---count;',
    '+++count;',
    ' keep();',
    '+try { run(); } catch (e) {}',
  ].join('\n'));
  assert.equal(report.stats.addedLines, 2);
  assert.equal(report.stats.removedLines, 1);
  assert.equal(report.findings.find(f => f.rule === 'empty-catch-block')?.line, 6);
});

test('header-like content stays in its hunk and the next file resets parsing', () => {
  const report = auditUnifiedDiff([
    'diff --git a/notes.md b/notes.md',
    '--- a/notes.md',
    '+++ b/notes.md',
    '@@ -1 +1 @@',
    '--- a/old',
    '+++ b/new',
    '@@ -9 +9 @@',
    '---',
    '+++',
    'diff --git a/other.md b/other.md',
    '--- a/other.md',
    '+++ b/other.md',
    '@@ -0,0 +1 @@',
    '+hello',
  ].join('\n'));
  assert.deepEqual(report.files.map(f => f.path), ['notes.md', 'other.md']);
  assert.equal(report.stats.addedLines, 3);
  assert.equal(report.stats.removedLines, 2);
});
