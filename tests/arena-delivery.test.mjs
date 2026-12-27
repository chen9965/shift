import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { HeadlessShift } from '../dist/mcp/runtime.js';
import { arenaVerdict, candidateSnapshot } from '../dist/server/team-arena.js';
import { openWorkSession } from '../dist/server/work-session.js';
import { createShiftClient } from './helpers/shift-client.mjs';

// Persist a real verdict, then reopen the same data directory in the HTTP service.
// Only the model decision and successful command receipt are fixtures.
async function fixture(t, preset) {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'shift-delivery-')));
  const dataDir = join(root, 'data'), dir = join(root, 'repo');
  await mkdir(dir);
  const git = (...args) => execFileSync('git', args, { cwd: dir, encoding: 'utf8', windowsHide: true }).trim();
  git('init', '-qb', 'main');
  git('config', 'core.autocrlf', 'false');
  const original = join(dir, 'value.txt');
  await writeFile(original, 'initial\n');
  git('add', '.');
  git('-c', 'user.name=Fixture', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false', 'commit', '-qm', 'base');
  const runtime = await HeadlessShift.open({ dataDir, env: {} });
  let client;
  t.after(async () => {
    await client?.close();
    await rm(root, { recursive: true, force: true, maxRetries: 4 });
  });
  let run, selected, other;
  try {
    runtime.teams.prepareClose();
    const selection = { connectionId: 'fixture', model: 'local' };
    runtime.store.db.prepare('INSERT INTO connections(id,label,kind,model,baseUrl) VALUES(?,?,?,?,?)')
      .run('fixture','Mock','openai-compatible','local','http://127.0.0.1:1/v1');
    run = await runtime.teams.create({ id: randomUUID(), automatic: true, preset, goal: 'Review',
      workspacePath: dir, selection, mode: 'ask' }, async p => p);
    const snapshots = new Map();
    for (const task of run.tasks) {
      task.status = 'completed';
      if (task.id === 'verifier_b') task.attempts.push({ sessionId: randomUUID(), status: 'completed', result: 'VERDICT: PASS' });
      if (!task.id.startsWith('candidate_')) continue;
      const s = await openWorkSession(runtime.store, { ...selection, mode: 'isolated', workspacePath: dir, teamId: run.id, skillId: null });
      await writeFile(join(s.executionPath, 'value.txt'), task.id + '  \n');
      const snapshot = await candidateSnapshot(s);
      snapshots.set(task.id, snapshot);
      task.attempts.push({ sessionId: s.id, status: 'completed', result: task.id, arenaTree: snapshot.tree });
      if (task.id === 'candidate_b') selected = s;
      else other = s;
    }
    run.status = 'completed';
    run.arenaReview = arenaVerdict(run, 'WINNER: B\nPOLISH_NEEDED: NO', snapshots, task =>
      task.id === 'candidate_b' ? [{ kind: 'tool.result', data: { name: 'run_command', ok: true,
        testId: 'test', testsPassed: true, checkedTree: snapshots.get(task.id).tree } }] : []);
    assert.equal(run.arenaReview.status, 'checks-passed');
    runtime.store.db.prepare('UPDATE team_runs SET data=? WHERE id=?').run(JSON.stringify(run), run.id);
  } finally {
    await runtime.close();
  }
  client = await createShiftClient({ dataDir });
  const path = '/api/sessions/' + selected.id;
  const updateReview = review => {
    const db = new DatabaseSync(join(dataDir, 'shift.sqlite'));
    try {
      db.prepare('UPDATE team_runs SET data=? WHERE id=?').run(JSON.stringify({ ...run, arenaReview: review }), run.id);
    } finally { db.close(); }
  };
  return { git, original, file: join(selected.executionPath, 'value.txt'), updateReview, review: run.arenaReview,
    details: () => client.getJson('/api/teams/' + run.id),
    diff: () => client.getJson(path + '/diff'),
    other: () => client.getJson('/api/sessions/' + other.id + '/diff'),
    apply: (baseline, arenaDelivery) => client.post(path + '/apply', { baseline, arenaDelivery }) };
}

for (const preset of ['arena-fast', 'arena']) {
  test(preset + ' cannot deliver a freshly previewed edit under an old passing review', async t => {
    const f = await fixture(t, preset);
    const before = await f.diff();
    const index = f.git('write-tree');
    await writeFile(f.file, 'not tested\n');
    const changed = await f.diff();
    assert.notEqual(changed.baseline, before.baseline);
    assert.match(changed.patch, /not tested/);
    const rejected = await f.apply(changed.baseline);
    assert.equal(rejected.status, 409);
    assert.equal(rejected.error.code, 'arena_stale_review');
    assert.equal((await f.apply(before.baseline)).status, 409);
    assert.equal(f.git('write-tree'), index);
    assert.equal(await readFile(f.original, 'utf8'), 'initial\n');
    assert.equal(changed.arenaDelivery, 'changed');
    assert.equal((await f.other()).arenaDelivery, 'manual');
    const stale = (await f.details()).arenaReview;
    assert.equal(stale.status, 'needs-review');
    assert.equal(stale.checks, 0);
    await writeFile(f.file, 'candidate_b  \n');
    assert.equal((await f.details()).arenaReview.status, 'checks-passed');
    assert.equal((await f.diff()).arenaDelivery, 'current');
    f.git('config', 'apply.whitespace', 'fix');
    const accepted = await f.apply(before.baseline, 'current');
    assert.equal(accepted.data?.applied, true);
    assert.equal(accepted.data.indexTree, before.baseline.split(':')[1]);
    assert.equal(await readFile(f.original, 'utf8'), 'candidate_b  \n');
    assert.equal(f.git('show', ':value.txt'), 'candidate_b');
    assert.equal((await f.diff()).applicationStatus, 'applied');
    assert.doesNotMatch((await f.details()).arenaReview.summary, /尚未合入/);
    await writeFile(f.original, 'user changes\n');
    assert.equal((await f.apply(before.baseline)).status, 409);
    assert.equal(await readFile(f.original, 'utf8'), 'user changes\n');
    assert.equal((await f.diff()).applicationStatus, 'changed');
  });
}

test('a missing or replaced review cannot authorize an already open winner preview', async t => {
  const f = await fixture(t, 'arena-fast');
  const { baseline } = await f.diff();
  f.updateReview({ ...f.review, patchSha256: '0'.repeat(64) });
  assert.equal((await f.apply(baseline)).error?.code, 'arena_stale_review');
  f.updateReview(undefined);
  assert.equal((await f.apply(baseline, 'current')).error?.code, 'arena_stale_review');
  assert.equal(await readFile(f.original, 'utf8'), 'initial\n');
  assert.equal(f.git('diff', '--cached', '--name-only'), '');
  f.updateReview(f.review);
  assert.equal((await f.diff()).arenaDelivery, 'current');
});
