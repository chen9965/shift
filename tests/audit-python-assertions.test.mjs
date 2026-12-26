import assert from 'node:assert/strict';
import test from 'node:test';
import { auditUnifiedDiff } from '../dist/core/patch-audit.js';
import { reviewDiff } from '../dist/server/team-arena.js';

function change(removed, added, file = 'tests/test_total.py') {
  return [
    'diff --git a/' + file + ' b/' + file,
    '--- a/' + file,
    '+++ b/' + file,
    '@@ -1,' + (2 + removed.length) + ' +1,' + (2 + added.length) + ' @@',
    ' def test_total():',
    '     value = 2 + 2',
    ...removed.map(line => '-    ' + line),
    ...added.map(line => '+    ' + line),
  ].join('\n');
}

const original = ['assert value == 4', 'assert value > 0, "expected positive"'];

test('removing plain Python assertions blocks Patch Audit and Arena review', () => {
  for (const added of [[], ['assert value'], ['# assert(value == 4)', '# assert(value > 0)']]) {
    const patch = change(original, added);
    assert.equal(auditUnifiedDiff(patch).verdict, 'FAIL');
    assert.deepEqual(reviewDiff(patch).blockers, ['assertions-weakened']);
  }
});

test('Python assert statements count on both sides without crediting comments', () => {
  const calls = ['self.assertEqual(value, 4)', 'self.assertTrue(value > 0)'];
  assert.equal(auditUnifiedDiff(change(calls, original)).verdict, 'PASS');
  assert.equal(auditUnifiedDiff(change(original, calls)).verdict, 'PASS');
  assert.equal(auditUnifiedDiff(change(['# assert(value)', '# assert(value > 0)'], [])).verdict, 'PASS');
  assert.equal(auditUnifiedDiff(change(original, [], 'src/total.py')).verdict, 'PASS');
  assert.equal(auditUnifiedDiff(change(original, [], 'tests/notes.md')).verdict, 'PASS');
});
