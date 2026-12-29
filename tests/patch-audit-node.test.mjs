import assert from 'node:assert/strict';
import test from 'node:test';
import { auditUnifiedDiff } from '../dist/core/patch-audit.js';

function audit(lines, file = 'sum.test.mjs') {
  const before = lines.filter(line => !line.startsWith('+')).length;
  const after = lines.filter(line => !line.startsWith('-')).length;
  return auditUnifiedDiff([
    `diff --git a/${file} b/${file}`,
    `--- a/${file}`,
    `+++ b/${file}`,
    `@@ -10,${before + 1} +10,${after + 1} @@`,
    " import { test } from 'node:test';",
    ...lines,
  ].join('\n'));
}

test('JS and TS assertions in comments or strings do not count on either side of a patch', () => {
  const removed = ['-assert.equal(sum, 4);', '-assert.ok(sum > 0);'];
  for (const replacement of [
    ['// assert.equal(sum, 4);', '// assert.ok(sum > 0);'],
    ['/* assert.equal(sum, 4);', '   assert.ok(sum > 0); */'],
    ['const example = "assert.equal(sum, 4)";', "const note = 'assert.ok(sum > 0)';"],
  ]) {
    const report = audit([...removed, ...replacement.map(line => '+' + line)], 'sum.test.ts');
    assert.deepEqual(report.findings.map(f => f.rule), ['assertions-weakened']);
    assert.equal(audit(replacement.map(line => '-' + line)).verdict, 'PASS');
  }
  assert.equal(audit([...removed, '+assert.equal(sum, 5);', '+assert.ok(sum > 1);']).verdict, 'PASS');
  const wrapped = audit(['+/*', ' assert.equal(sum, 4);', ' assert.ok(sum > 0);', '+*/']);
  assert.equal(wrapped.findings[0]?.rule, 'assertions-weakened');
  assert.equal(wrapped.stats.removedLines, 0);
});

test('Node test options and direct calls report the same blockers at the changed lines', () => {
  const report = audit([
    "+test('a', { skip: true }, run);",
    "+test('https://example.org', { skip: 'pending fix' }, run);",
    "+test('c', { only: true }, run);",
    "+test.skip('d', run);",
    "+test.only('e', run);",
  ]);
  assert.equal(report.verdict, 'FAIL');
  assert.equal(report.findings[1].excerpt, "test('https://example.org', { skip: 'pending fix' }, run);");
  assert.deepEqual(report.findings.filter(f => f.severity === 'blocker').map(f => [f.rule, f.line]), [
    ['test-skip-added', 11],
    ['test-skip-added', 12],
    ['test-only-added', 13],
    ['test-skip-added', 14],
    ['test-only-added', 15],
  ]);
});

test('multiline test options use context but only flag added directives', () => {
  const report = audit([
    " test('sum', {",
    '   only: true,',
    '-  skip: false,',
    '+  skip: true,',
    ' }, () => {',
    '+  assert.equal(sum, 4);',
    ' });',
  ], 'sum.test.ts');
  assert.deepEqual(report.findings.map(f => [f.rule, f.line]), [['test-skip-added', 13]]);
});

test('documentation, disabled options and unrelated object properties do not block review', () => {
  const report = audit([
    '+// Avoid test.only() and test.skip() in committed code.',
    '+/* test.skip("example", fn); */',
    '+const example = "test.only(\'example\', run)";',
    '+const options = { skip: true, only: true };',
    "+test('sum', { skip: true && false, meta: { only: true } }, run);",
    "+test('sum', { skip: true, skip: false }, run);",
    "+test('sum', { skip: false, only: false }, () => {",
    '+  check({ skip: true, only: true });',
    '+});',
  ]);
  assert.equal(report.verdict, 'PASS');
});

test('literal option keys and empty skip reasons count, and secrets still use the unmasked line', () => {
  const report = audit([
    '+test("a", { "skip": "" }, run);',
    '+const value = "sk-proj-' + 'x'.repeat(25) + '";',
  ]);
  assert.deepEqual(report.findings.map(f => f.rule), ['test-skip-added', 'secret-leak']);
});

test('only newly marking existing tests TODO weakens their checks', () => {
  for (const next of [
    "test.todo('adds', run);", 'test("adds", { todo: true }, run);',
    "test('adds', { 'todo': 'pending fix' }, run);", "test('adds', t => { t.todo(); run(); });",
  ]) {
    const result = audit(["-test('adds', run);", '+' + next]);
    assert.deepEqual(result.findings.map(f => [f.rule, f.line]), [['test-todo-added', 11]]);
  }
  const multi = audit([" test('sum', {", '-  todo: false,', '+  todo: true,', ' }, run);']);
  assert.deepEqual(multi.findings.map(f => [f.rule, f.line]), [['test-todo-added', 12]]);
  assert.equal(audit([
    " test('sum', run);", "+test.todo('future');", "+test('future 2', {todo:true}, run);",
    "-test.todo('existing', run);", "+test.todo('existing', other);",
    "-test('adds', run);", "+test('adds', {todo: false}, run);",
    "+// test.todo('adds', run);", "+const msg = \"test.todo('adds', run)\";",
    " test('same', run);", "+test.todo('same');",
  ]).verdict, 'PASS');
});

test('test context skips require a matching callback parameter and a changed line', () => {
  for (const header of ["test('sum', t => {", "it('sum', async (t) => {", "test('sum', function (t) {"]) {
    const result = audit([' ' + header, "+  t.skip('pending'); return;", ' });']);
    assert.deepEqual(result.findings.map(f => [f.rule, f.line]), [['test-skip-added', 12]]);
  }
  assert.equal(audit(["+test('sum', ctx => { ctx.skip(); });"]).verdict, 'FAIL');
  assert.equal(audit([
    " test('sum', ctx => {", '   ctx.skip();', '+  t.skip();', '+  queue.skip();',
    '+  obj.ctx.skip();', '+  // ctx.skip();', '+  const msg = "ctx.skip()";',
    '+  items.map(ctx => { ctx.skip(); });', ' });', '+ctx.skip();',
  ]).verdict, 'PASS');
});
