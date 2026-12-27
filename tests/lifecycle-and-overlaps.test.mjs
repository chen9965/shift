import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { access, appendFile, mkdir, mkdtemp, readFile, realpath, rm, unlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createMockModelServer, createGate, sleep } from './helpers/mock-model-server.mjs';
import { createShiftClient } from './helpers/shift-client.mjs';

const execFileAsync = promisify(execFile);

async function makeTempDir(prefix) {
  return realpath(await mkdtemp(path.join(os.tmpdir(), prefix)));
}

async function git(cwd, args) {
  const { stdout } = await execFileAsync('git', args, { cwd, encoding: 'utf8' });
  return stdout;
}

async function initGitRepo(dir) {
  await git(dir, ['init']);
  await git(dir, ['config', 'user.name', 'Shift Test']);
  await git(dir, ['config', 'user.email', 'shift-test@example.com']);
  await git(dir, ['config', 'core.autocrlf', 'false']);
  await writeFile(path.join(dir, 'README.md'), '# Shift Repo\n', 'utf8');
  await writeFile(path.join(dir, 'shared.txt'), 'original shared line\n', 'utf8');
  await git(dir, ['add', '.']);
  await git(dir, ['commit', '-m', 'Initial commit']);
}

async function runWriteTurn(client, sessionId, prompt) {
  await client.sendMessage(sessionId, prompt);
  const pending = await client.waitForApproval(sessionId, 10000);
  await client.approve(sessionId, pending.data.id, true);
  const done = await client.waitForSessionStatus(sessionId, ['completed', 'failed'], 10000);
  assert.equal(done.session.status, 'completed', `Expected session ${sessionId} to complete`);
  return done;
}

test('HTTP stacked apply (POST /api/sessions/:id/apply + workspace_applied): sequential accept, idempotency, patch_conflict, and dirty_workspace', async (t) => {
  const dataDir = await makeTempDir('shift-http-apply-data-');
  const repoDir = await makeTempDir('shift-http-apply-repo-');
  await initGitRepo(repoDir);

  const mock = await createMockModelServer({ models: ['mock-apply'] });
  const client = await createShiftClient({ dataDir });

  t.after(async () => {
    await client.close();
    await mock.close();
    await rm(dataDir, { recursive: true, force: true });
    await rm(repoDir, { recursive: true, force: true });
  });

  const grantedRepo = await client.grantWorkspace(repoDir);
  const conn = await client.addApiConnection({
    label: 'Mock Apply',
    baseUrl: mock.baseUrl,
    model: 'mock-apply',
  });

  const edits = [
    ['WRITE_BRANCH_1', 'branch-1.txt', 'content from branch 1\n'],
    ['WRITE_BRANCH_2', 'branch-2.txt', 'content from branch 2\n'],
    ['WRITE_BRANCH_3_CONFLICT', 'branch-1.txt', 'conflicting content from branch 3\n'],
    ['WRITE_BRANCH_4', 'branch-4.txt', 'content from branch 4\n'],
  ];
  for (const [marker, filePath, content] of edits) {
    mock.when(
      (r) => r.lastUserText === marker,
      async (r) => {
        if (r.toolResults.length === 0) {
          return {
            toolCalls: [
              {
                name: 'write_file',
                arguments: { path: filePath, content, expectedHash: null },
              },
            ],
          };
        }
        return { text: `Wrote ${filePath}.` };
      },
    );
  }

  // Create 4 isolated sessions from the exact same clean Git HEAD.
  const s1 = await client.createSession({ connectionId: conn.id, model: 'mock-apply', workspacePath: grantedRepo, mode: 'isolated' });
  const s2 = await client.createSession({ connectionId: conn.id, model: 'mock-apply', workspacePath: grantedRepo, mode: 'isolated' });
  const s3 = await client.createSession({ connectionId: conn.id, model: 'mock-apply', workspacePath: grantedRepo, mode: 'isolated' });
  const s4 = await client.createSession({ connectionId: conn.id, model: 'mock-apply', workspacePath: grantedRepo, mode: 'isolated' });

  await runWriteTurn(client, s1.id, 'WRITE_BRANCH_1');
  await runWriteTurn(client, s2.id, 'WRITE_BRANCH_2');
  await runWriteTurn(client, s3.id, 'WRITE_BRANCH_3_CONFLICT');
  await runWriteTurn(client, s4.id, 'WRITE_BRANCH_4');

  const d1 = await client.getJson(`/api/sessions/${s1.id}/diff`);
  const d2 = await client.getJson(`/api/sessions/${s2.id}/diff`);
  const d3 = await client.getJson(`/api/sessions/${s3.id}/diff`);
  const d4 = await client.getJson(`/api/sessions/${s4.id}/diff`);
  const firstSession = `/api/sessions/${s1.id}`;
  const firstPatch = { baseline: d1.baseline };
  assert.equal(d1.application, 'unapplied');
  assert.notEqual(d1.canReapply, true);
  assert.equal(d1.applyBlocked, undefined);
  const originalBranch = (await git(grantedRepo, ['branch','--show-current'])).trim();
  await git(grantedRepo, ['switch', '-c', 'other-before-apply']);
  const switched = await client.getJson(firstSession + '/diff');
  assert.ok(switched.applyBlocked.includes(originalBranch));
  assert.equal(switched.patch, d1.patch);
  assert.equal((await client.post(firstSession + '/apply', firstPatch)).error.code,'moved_branch');
  await git(grantedRepo, ['switch', originalBranch]);
  assert.equal((await client.getJson(firstSession + '/diff')).applyBlocked, undefined);

  // 1. Apply Branch 1 via HTTP.
  const a1 = await client.postJson(`/api/sessions/${s1.id}/apply`, { baseline: d1.baseline });
  assert.equal(a1.applied, true);
  assert.equal(typeof a1.indexTree, 'string');
  assert.deepEqual(a1.files, ['branch-1.txt']);

  // 2. Apply non-overlapping Branch 2 via HTTP — stacks cleanly onto the staged index!
  const a2 = await client.postJson(`/api/sessions/${s2.id}/apply`, { baseline: d2.baseline });
  assert.equal(a2.applied, true);
  assert.equal(typeof a2.indexTree, 'string');
  assert.deepEqual(a2.files, ['branch-2.txt']);

  const stagedFiles = (await git(grantedRepo, ['diff', '--cached', '--name-only']))
    .trim()
    .split('\n')
    .filter(Boolean)
    .sort();
  assert.deepEqual(stagedFiles, ['branch-1.txt', 'branch-2.txt']);
  const stagedPatch = await git(grantedRepo, ['diff', '--cached']);
  assert.match(stagedPatch, /\+content from branch 1/);
  assert.match(stagedPatch, /\+content from branch 2/);

  // Idempotent replay of Branch 2 succeeds safely without clobbering workspace_applied.
  const a2Replay = await client.postJson(`/api/sessions/${s2.id}/apply`, { baseline: d2.baseline });
  assert.equal(a2Replay.applied, true);
  assert.deepEqual(a2Replay, a2);
  const firstReplay = await client.postJson(firstSession + '/apply', firstPatch);
  assert.deepEqual(firstReplay, { ...a1, indexTree: a2.indexTree });
  const stacked = await client.getJson(firstSession + '/diff');
  assert.equal(stacked.application, 'applied');
  assert.notEqual(stacked.canReapply, true);

  // 3. Apply overlapping Branch 3 (also touches branch-1.txt) -> 409 patch_conflict & staged index untouched.
  const a3 = await client.post(`/api/sessions/${s3.id}/apply`, { baseline: d3.baseline });
  assert.equal(a3.status, 409);
  assert.equal(a3.error.code, 'patch_conflict');
  assert.match(a3.error.message, /branch-1\.txt/);

  assert.equal(await readFile(path.join(grantedRepo, 'branch-1.txt'), 'utf8'), 'content from branch 1\n');
  const stagedAfterConflict = (await git(grantedRepo, ['diff', '--cached', '--name-only']))
    .trim()
    .split('\n')
    .filter(Boolean)
    .sort();
  assert.deepEqual(stagedAfterConflict, ['branch-1.txt', 'branch-2.txt']);

  // 4a. User adds an untracked file in the original workspace -> strict 409 dirty_workspace.
  const untrackedFile = path.join(grantedRepo, 'user-untracked.txt');
  await writeFile(untrackedFile, 'local scratch\n', 'utf8');
  const dirtyUntracked = await client.post(`/api/sessions/${s4.id}/apply`, { baseline: d4.baseline });
  assert.equal(dirtyUntracked.status, 409);
  assert.equal(dirtyUntracked.error.code, 'dirty_workspace');
  await unlink(untrackedFile);

  // 4b. User makes an unstaged edit to a tracked file -> strict 409 dirty_workspace.
  const readmePath = path.join(grantedRepo, 'README.md');
  await writeFile(readmePath, '# Modified by user\n', 'utf8');
  const dirtyUnstaged = await client.post(`/api/sessions/${s4.id}/apply`, { baseline: d4.baseline });
  assert.equal(dirtyUnstaged.status, 409);
  assert.equal(dirtyUnstaged.error.code, 'dirty_workspace');
  await writeFile(readmePath, '# Shift Repo\n', 'utf8');

  // 5. After restoring workspace cleanliness, Branch 4 stacks cleanly on top of Branches 1+2!
  const a4 = await client.postJson(`/api/sessions/${s4.id}/apply`, { baseline: d4.baseline });
  assert.equal(a4.applied, true);
  const stagedFinal = (await git(grantedRepo, ['diff', '--cached', '--name-only']))
    .trim()
    .split('\n')
    .filter(Boolean)
    .sort();
  assert.deepEqual(stagedFinal, ['branch-1.txt', 'branch-2.txt', 'branch-4.txt']);

  // 6. Discard all staged patches in the fixture. A normal request must never restore them.
  await git(grantedRepo, ['restore', '--source=HEAD', '--staged', '--worktree', '--', ...stagedFinal]);
  const discarded = await client.getJson(firstSession + '/diff');
  assert.equal(discarded.baseline, d1.baseline);
  assert.equal(discarded.application, 'unapplied');
  assert.equal(discarded.canReapply, true);
  const stale = await client.post(firstSession + '/apply', firstPatch);
  assert.equal(stale.status, 409);
  assert.equal(stale.error.code, 'applied_patch_diverged');
  assert.equal(await git(grantedRepo, ['diff', '--cached', '--name-only']), '');
  await assert.rejects(access(path.join(grantedRepo, 'branch-1.txt')), { code: 'ENOENT' });

  // 7. A fresh user edit invalidates the previous permission to reapply.
  const restoreFirst = { ...firstPatch, reapply: true };
  await writeFile(readmePath, 'user edit\n');
  const blocked = await client.post(firstSession + '/apply', restoreFirst);
  assert.equal(blocked.status, 409);
  assert.equal(blocked.error.code, 'reapply_changed');
  assert.equal(await readFile(readmePath, 'utf8'), 'user edit\n');
  await git(grantedRepo, ['restore', '--worktree', '--', 'README.md']);

  // 8. Explicitly reapply only the chosen patch, then verify the real index and live state.
  const restored = await client.postJson(firstSession + '/apply', restoreFirst);
  assert.deepEqual(restored, a1);
  assert.equal((await git(grantedRepo, ['write-tree'])).trim(), a1.indexTree);
  assert.equal(await readFile(path.join(grantedRepo, 'branch-1.txt'), 'utf8'), 'content from branch 1\n');
  const current = await client.getJson(firstSession + '/diff');
  assert.equal(current.application, 'applied');
  assert.notEqual(current.canReapply, true);
});

test('GET /api/teams/:id/overlaps accurately reports cross-branch overlapping paths and involved child session IDs', async (t) => {
  const dataDir = await makeTempDir('shift-overlaps-data-');
  const repoDir = await makeTempDir('shift-overlaps-repo-');
  await initGitRepo(repoDir);

  const mock = await createMockModelServer({ models: ['mock-ov'] });
  const client = await createShiftClient({ dataDir });
  const autoApprover = await client.startAutoApprover();

  t.after(async () => {
    await autoApprover.close();
    await client.close();
    await mock.close();
    await rm(dataDir, { recursive: true, force: true });
    await rm(repoDir, { recursive: true, force: true });
  });

  const grantedRepo = await client.grantWorkspace(repoDir);
  const conn = await client.addApiConnection({
    label: 'Mock Overlaps',
    baseUrl: mock.baseUrl,
    model: 'mock-ov',
  });

  mock.when(
    (r) => r.lastUserText.startsWith('工作任务\nOV_BRANCH_1'),
    async (r) => {
      if (r.toolResults.length === 0) {
        return {
          toolCalls: [
            { id: 'w1a', name: 'write_file', arguments: { path: 'common.txt', content: 'from 1\n', expectedHash: null } },
            { id: 'w1b', name: 'write_file', arguments: { path: 'unique-1.txt', content: 'u1\n', expectedHash: null } },
          ],
        };
      }
      return { text: 'Branch 1 wrote common.txt and unique-1.txt.' };
    },
  );
  mock.when(
    (r) => r.lastUserText.startsWith('工作任务\nOV_BRANCH_2'),
    async (r) => {
      if (r.toolResults.length === 0) {
        return {
          toolCalls: [
            { id: 'w2a', name: 'write_file', arguments: { path: 'common.txt', content: 'from 2\n', expectedHash: null } },
            { id: 'w2b', name: 'write_file', arguments: { path: 'unique-2.txt', content: 'u2\n', expectedHash: null } },
          ],
        };
      }
      return { text: 'Branch 2 wrote common.txt and unique-2.txt.' };
    },
  );
  mock.when(
    (r) => r.lastUserText.startsWith('工作任务\nOV_BRANCH_3'),
    async (r) => {
      if (r.toolResults.length === 0) {
        return {
          toolCalls: [
            { id: 'w3a', name: 'write_file', arguments: { path: 'unique-3.txt', content: 'u3\n', expectedHash: null } },
          ],
        };
      }
      return { text: 'Branch 3 wrote unique-3.txt.' };
    },
  );

  const teamId = randomUUID();
  await client.postJson('/api/teams', {
    id: teamId,
    goal: 'Detect cross-branch file overlaps',
    planner: null,
    workers: [
      { id: 'w1', name: 'Worker 1', skillId: null, connectionId: conn.id, model: 'mock-ov' },
      { id: 'w2', name: 'Worker 2', skillId: null, connectionId: conn.id, model: 'mock-ov' },
      { id: 'w3', name: 'Worker 3', skillId: null, connectionId: conn.id, model: 'mock-ov' },
    ],
    workspacePath: grantedRepo,
    mode: 'isolated',
    tasks: [
      { id: 'b1', workerId: 'w1', access: 'write', instruction: 'OV_BRANCH_1', dependsOn: [] },
      { id: 'b2', workerId: 'w2', access: 'write', instruction: 'OV_BRANCH_2', dependsOn: [] },
      { id: 'b3', workerId: 'w3', access: 'write', instruction: 'OV_BRANCH_3', dependsOn: [] },
    ],
  });

  const finished = await client.waitForTeamStatus(teamId, ['completed', 'failed'], 15000);
  assert.equal(finished.status, 'completed');

  const sid1 = finished.tasks.find((task) => task.id === 'b1').attempts.at(-1).sessionId;
  const sid2 = finished.tasks.find((task) => task.id === 'b2').attempts.at(-1).sessionId;
  const sid3 = finished.tasks.find((task) => task.id === 'b3').attempts.at(-1).sessionId;

  const overlapsRes = await client.getJson(`/api/teams/${teamId}/overlaps`);
  assert.equal(overlapsRes.overlaps.length, 1);
  assert.equal(overlapsRes.overlaps[0].path, 'common.txt');
  assert.deepEqual([...overlapsRes.overlaps[0].sessionIds].sort(), [sid1, sid2].sort());

  assert.deepEqual([...overlapsRes.bySession[sid1]].sort(), ['common.txt', 'unique-1.txt']);
  assert.deepEqual([...overlapsRes.bySession[sid2]].sort(), ['common.txt', 'unique-2.txt']);
  assert.deepEqual(overlapsRes.bySession[sid3], ['unique-3.txt']);
});

test('Safe session deletion (POST /api/sessions/:id/delete): busy guards, isolated worktree/scratch/DB cleanup, and external unwatch + re-import', async (t) => {
  const dataDir = await makeTempDir('shift-del-sess-data-');
  const repoDir = await makeTempDir('shift-del-sess-repo-');
  const transcriptDir = await makeTempDir('shift-del-sess-tr-');
  await initGitRepo(repoDir);

  const mock = await createMockModelServer({ models: ['mock-del'] });
  const client = await createShiftClient({ dataDir });
  const runningGate = createGate();
  const runningStarted = createGate();
  const teamGate = createGate();
  const teamStarted = createGate();

  t.after(async () => {
    runningGate.release();
    teamGate.release();
    await client.close();
    await mock.close();
    await rm(dataDir, { recursive: true, force: true });
    await rm(repoDir, { recursive: true, force: true });
    await rm(transcriptDir, { recursive: true, force: true });
  });

  const grantedRepo = await client.grantWorkspace(repoDir);
  const conn = await client.addApiConnection({
    label: 'Mock Delete',
    baseUrl: mock.baseUrl,
    model: 'mock-del',
  });

  // 1. Running standalone session cannot be deleted -> 409 session_busy.
  mock.when(
    (r) => r.lastUserText === 'HOLD_RUNNING_SESSION',
    async (r) => ({
      chunks: ['Holding...'],
      afterFirstChunk: async () => {
        runningStarted.release();
        await runningGate.wait(r.signal);
      },
    }),
  );

  const runningSession = await client.createSession({ connectionId: conn.id, model: 'mock-del' });
  await client.sendMessage(runningSession.id, 'HOLD_RUNNING_SESSION');
  await runningStarted.promise;

  const delRunning = await client.post(`/api/sessions/${runningSession.id}/delete`, {});
  assert.equal(delRunning.status, 409);
  assert.equal(delRunning.error.code, 'session_busy');

  await client.postJson(`/api/sessions/${runningSession.id}/cancel`, {});
  await client.waitForSessionStatus(runningSession.id, ['cancelled', 'interrupted'], 10000);

  // 2. Active team parent and child sessions cannot be deleted -> 409 session_busy.
  mock.when(
    (r) => r.lastUserText.startsWith('工作任务\nHOLD_TEAM_CHILD'),
    async (r) => ({
      chunks: ['Team child running...'],
      afterFirstChunk: async () => {
        teamStarted.release();
        await teamGate.wait(r.signal);
      },
    }),
  );

  const teamParent = await client.createSession({ connectionId: conn.id, model: 'mock-del' });
  const teamId = randomUUID();
  await client.postJson('/api/teams', {
    id: teamId,
    goal: 'Active team deletion guard',
    parentSessionId: teamParent.id,
    planner: null,
    workers: [{ id: 'w1', name: 'W1', skillId: null, connectionId: conn.id, model: 'mock-del' }],
    workspacePath: null,
    mode: 'ask',
    tasks: [{ id: 't1', workerId: 'w1', access: 'read', instruction: 'HOLD_TEAM_CHILD', dependsOn: [] }],
  });
  await teamStarted.promise;

  const activeTeam = await client.getJson(`/api/teams/${teamId}`);
  const teamChildId = activeTeam.tasks[0].attempts.at(-1).sessionId;

  const delTeamParent = await client.post(`/api/sessions/${teamParent.id}/delete`, {});
  assert.equal(delTeamParent.status, 409);
  assert.equal(delTeamParent.error.code, 'session_busy');

  const delTeamChild = await client.post(`/api/sessions/${teamChildId}/delete`, {});
  assert.equal(delTeamChild.status, 409);
  assert.equal(delTeamChild.error.code, 'session_busy');

  await client.postJson(`/api/teams/${teamId}`, { action: 'stop', requestId: randomUUID() });
  await client.waitForTeamStatus(teamId, 'cancelled', 10000);

  // 3. Idle isolated session deletion cleans up worktree, scratch dir, and all SQLite rows.
  mock.when(
    (r) => r.lastUserText === 'ISO_DELETE_TURN',
    async (r) => {
      if (r.toolResults.length === 0) {
        return {
          toolCalls: [
            { name: 'write_file', arguments: { path: 'temp-edit.txt', content: 'edit in worktree\n', expectedHash: null } },
          ],
        };
      }
      return { text: 'Done editing isolated worktree.' };
    },
  );

  const isoSession = await client.createSession({
    connectionId: conn.id,
    model: 'mock-del',
    workspacePath: grantedRepo,
    mode: 'isolated',
  });
  await runWriteTurn(client, isoSession.id, 'ISO_DELETE_TURN');

  const { path: worktreeDir } = await client.getJson(`/api/sessions/${isoSession.id}/files-directory`);
  await access(worktreeDir);

  // Populate view_state and scratch directory for this session to verify thorough cleanup.
  await client.postJson(`/api/view-state/${encodeURIComponent('draft:' + isoSession.id)}`, {
    value: 'unsent draft',
    expectedRevision: 0,
  });
  await client.postJson(`/api/view-state/${encodeURIComponent('position:' + isoSession.id)}`, {
    value: 42,
    expectedRevision: 0,
  });
  const isoScratchDir = path.join(dataDir, 'scratch', isoSession.id);
  await mkdir(isoScratchDir, { recursive: true });
  await writeFile(path.join(isoScratchDir, 'note.txt'), 'scratch data\n', 'utf8');

  // Also create a workspace-less scratch session to verify real session scratch dir removal.
  const scratchSession = await client.createSession({ connectionId: conn.id, model: 'mock-del' });
  const { path: scratchDir } = await client.getJson(`/api/sessions/${scratchSession.id}/files-directory`);
  await access(scratchDir);

  const delIso = await client.postJson(`/api/sessions/${isoSession.id}/delete`, {});
  assert.deepEqual(delIso, { deleted: true });

  const delScratch = await client.postJson(`/api/sessions/${scratchSession.id}/delete`, {});
  assert.deepEqual(delScratch, { deleted: true });

  const getDeleted = await client.get(`/api/sessions/${isoSession.id}`);
  assert.equal(getDeleted.status, 404);

  // Worktree and scratch directories must be removed from disk.
  await assert.rejects(() => access(worktreeDir), 'Managed worktree directory must be removed on delete');
  await assert.rejects(() => access(isoScratchDir), 'Session scratch directory must be removed on delete');
  await assert.rejects(() => access(scratchDir), 'Scratch session directory must be removed on delete');

  // Verify zero remaining DB rows across sessions, events, requests, git_intents, and view_state.
  const db = new DatabaseSync(path.join(dataDir, 'shift.sqlite'), { readOnly: true });
  try {
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM sessions WHERE id=?').get(isoSession.id).n, 0);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM events WHERE sessionId=?').get(isoSession.id).n, 0);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM requests WHERE sessionId=?').get(isoSession.id).n, 0);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM git_intents WHERE sessionId=?').get(isoSession.id).n, 0);
    assert.equal(
      db
        .prepare('SELECT COUNT(*) AS n FROM view_state WHERE key IN (?,?,?,?)')
        .get(
          'draft:' + isoSession.id,
          'position:' + isoSession.id,
          'selection:' + isoSession.id,
          'team-read:' + isoSession.id,
        ).n,
      0,
    );
  } finally {
    db.close();
  }

  // 4. External imported transcript session deletion invokes unwatch and allows clean re-import.
  const jsonlPath = path.join(transcriptDir, 'codex-session.jsonl');
  const initialLines = [
    JSON.stringify({ type: 'session_meta', timestamp: '2026-12-05T00:00:00Z', payload: { id: 'codex-ext-1' } }),
    JSON.stringify({ type: 'turn_context', timestamp: '2026-12-05T00:00:01Z', payload: { model: 'gpt-5-codex' } }),
    JSON.stringify({
      type: 'response_item',
      timestamp: '2026-12-05T00:00:02Z',
      payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: 'Imported user message 1' }] },
    }),
    JSON.stringify({
      type: 'response_item',
      timestamp: '2026-12-05T00:00:03Z',
      payload: { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'Imported reply 1' }] },
    }),
  ].join('\n') + '\n';
  await writeFile(jsonlPath, initialLines, 'utf8');

  client.setNextPickedTranscript(jsonlPath);
  const imported1 = await client.postJson('/api/import', {});
  assert.equal(imported1.connectionId, 'external');
  assert.equal(imported1.model, 'gpt-5-codex');

  const delExt = await client.postJson(`/api/sessions/${imported1.id}/delete`, {});
  assert.deepEqual(delExt, { deleted: true });
  assert.equal((await client.get(`/api/sessions/${imported1.id}`)).status, 404);

  // Append a new message after deletion; unwatch ensures no ghost session resurrection or errors.
  await appendFile(
    jsonlPath,
    JSON.stringify({
      type: 'response_item',
      timestamp: '2026-12-05T00:00:10Z',
      payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: 'Appended after delete' }] },
    }) + '\n',
    'utf8',
  );
  await sleep(100);
  const sessionsAfterAppend = await client.getJson('/api/sessions');
  assert.equal(
    sessionsAfterAppend.some((s) => s.id === imported1.id),
    false,
    'Deleted external session must not be resurrected after unwatch',
  );

  // Re-importing the same file succeeds cleanly as a fresh session with all messages.
  client.setNextPickedTranscript(jsonlPath);
  const imported2 = await client.postJson('/api/import', {});
  assert.notEqual(imported2.id, imported1.id);
  const reimportedDetail = await client.getJson(`/api/sessions/${imported2.id}`);
  assert.ok(
    reimportedDetail.events.some(
      (e) => e.kind === 'user.message' && String(e.data.text).includes('Appended after delete'),
    ),
    'Re-imported external session must include newly appended message',
  );
});

test('Safe connection & connection-group deletion + GET /api/activity graceful fallback for removed connections', async (t) => {
  const dataDir = await makeTempDir('shift-del-conn-data-');
  const mock = await createMockModelServer({ models: ['shared-m'] });
  const client = await createShiftClient({ dataDir });

  t.after(async () => {
    await client.close();
    await mock.close();
    await rm(dataDir, { recursive: true, force: true });
  });

  // 1. Built-in CLI runners cannot be deleted -> 400 builtin_connection.
  for (const builtinId of ['codex', 'claude', 'antigravity', 'opencode']) {
    const res = await client.post(`/api/connections/${builtinId}/delete`, {});
    assert.equal(res.status, 400);
    assert.equal(res.error.code, 'builtin_connection');
  }

  // Missing connection / missing group -> 404.
  assert.equal((await client.post('/api/connections/non-existent/delete', {})).status, 404);
  assert.equal((await client.post('/api/connection-groups/non-existent/delete', {})).status, 404);

  // 2. Create two API connections and a routing group referencing both.
  const c1 = await client.addApiConnection({
    label: 'Conn One',
    baseUrl: mock.baseUrl,
    model: 'shared-m',
    apiKey: 'k1',
  });
  const c2 = await client.addApiConnection({
    label: 'Conn Two',
    baseUrl: mock.baseUrl,
    model: 'shared-m',
    apiKey: 'k2',
  });
  const group = await client.postJson('/api/connection-groups', {
    label: 'Group Alpha',
    model: 'shared-m',
    connectionIds: [c1.id, c2.id],
  });

  // Create historical sessions referencing c1 and group so they appear in /api/activity.
  mock.enqueue({ text: 'Reply via c1.' }, { text: 'Reply via group.' });
  const sConn = await client.createSession({ connectionId: c1.id, model: 'shared-m' });
  await client.sendMessage(sConn.id, 'History on c1');
  await client.waitForSessionStatus(sConn.id, 'completed', 10000);

  const sGroup = await client.createSession({ connectionId: group.id, model: 'shared-m' });
  await client.sendMessage(sGroup.id, 'History on group');
  await client.waitForSessionStatus(sGroup.id, 'completed', 10000);

  // 3. Deleting c1 while referenced by group -> 409 connection_in_use.
  const delInUse = await client.post(`/api/connections/${c1.id}/delete`, {});
  assert.equal(delInUse.status, 409);
  assert.equal(delInUse.error.code, 'connection_in_use');

  // 4. Delete group first, then delete c1 -> both succeed.
  const delGroup = await client.postJson(`/api/connection-groups/${group.id}/delete`, {});
  assert.deepEqual(delGroup, { deleted: true });

  const delC1 = await client.postJson(`/api/connections/${c1.id}/delete`, {});
  assert.deepEqual(delC1, { deleted: true });

  const remainingConnections = await client.getJson('/api/connections');
  assert.equal(remainingConnections.some((c) => c.id === c1.id), false);
  assert.equal(remainingConnections.some((c) => c.id === group.id), false);
  assert.equal(remainingConnections.some((c) => c.id === c2.id), true);

  const remainingGroups = await client.getJson('/api/connection-groups');
  assert.equal(remainingGroups.length, 0);

  // 5. GET /api/activity MUST NOT crash for historical sessions referencing removed c1 or removed group.
  const activityData = await client.getJson('/api/activity');
  assert.ok(Array.isArray(activityData.nodes));

  const actorConn = activityData.nodes.find((a) => a.sessionId === sConn.id);
  const actorGroup = activityData.nodes.find((a) => a.sessionId === sGroup.id);
  assert.ok(actorConn, 'Historical session referencing deleted connection must still appear in /api/activity');
  assert.ok(actorGroup, 'Historical session referencing deleted group must still appear in /api/activity');
  assert.equal(actorConn.provider, '已移除连接');
  assert.equal(actorGroup.provider, '已移除连接');
});

test('Deleting an inactive team parent session unbinds team_runs.parentSessionId so subsequent retry/stop never fails with FK error', async (t) => {
  await t.test('failed team: delete parent session then retry completes without FOREIGN KEY error', async (st) => {
    const dataDir = await makeTempDir('shift-unbind-fail-data-');
    const mock = await createMockModelServer({ models: ['mock-ub'] });
    const client = await createShiftClient({ dataDir });

    st.after(async () => {
      await client.close();
      await mock.close();
      await rm(dataDir, { recursive: true, force: true });
    });

    const conn = await client.addApiConnection({
      label: 'Mock Unbind',
      baseUrl: mock.baseUrl,
      model: 'mock-ub',
    });
    const parent = await client.createSession({ connectionId: conn.id, model: 'mock-ub' });

    let attempts = 0;
    mock.when(
      (r) => r.lastUserText.startsWith('工作任务\nUNBIND_RETRY_TASK'),
      async () => {
        attempts++;
        if (attempts === 1) return { status: 500, errorMessage: 'Initial failure' };
        return { text: 'Succeeded on retry after parent deleted.' };
      },
    );

    const teamId = randomUUID();
    await client.postJson('/api/teams', {
      id: teamId,
      goal: 'Fail then retry after parent deleted',
      parentSessionId: parent.id,
      planner: null,
      workers: [{ id: 'w1', name: 'W1', skillId: null, connectionId: conn.id, model: 'mock-ub' }],
      workspacePath: null,
      mode: 'ask',
      tasks: [{ id: 't1', workerId: 'w1', access: 'read', instruction: 'UNBIND_RETRY_TASK', dependsOn: [] }],
    });

    const failedTeam = await client.waitForTeamStatus(teamId, ['failed', 'completed'], 10000);
    assert.equal(failedTeam.status, 'failed');

    // Delete parent session while team is failed (inactive).
    const delParent = await client.postJson(`/api/sessions/${parent.id}/delete`, {});
    assert.deepEqual(delParent, { deleted: true });

    const unboundTeam = await client.getJson(`/api/teams/${teamId}`);
    assert.equal(unboundTeam.parentSessionId, undefined, 'parentSessionId must be removed from team_runs');

    // Retrying the failed task must succeed without 500 FOREIGN KEY constraint failed.
    const retryRes = await client.post(`/api/teams/${teamId}`, {
      action: 'retry',
      taskId: 't1',
      requestId: randomUUID(),
    });
    assert.equal(retryRes.status, 200, `Expected 200 on retry after parent delete, got ${retryRes.status}: ${retryRes.text}`);

    const completedTeam = await client.waitForTeamStatus(teamId, ['completed', 'failed'], 10000);
    assert.equal(completedTeam.status, 'completed');
    assert.equal(completedTeam.tasks[0].status, 'completed');
  });

  await t.test('paused team: delete parent session then stop transitions cleanly to cancelled without FK error', async (st) => {
    const dataDir = await makeTempDir('shift-unbind-pause-data-');
    const mock = await createMockModelServer({ models: ['mock-ubp'] });
    const holdGate = createGate();
    const startedGate = createGate();
    let client1 = await createShiftClient({ dataDir });
    let client2 = null;

    st.after(async () => {
      holdGate.release();
      if (client1) await client1.close();
      if (client2) await client2.close();
      await mock.close();
      await rm(dataDir, { recursive: true, force: true });
    });

    const conn = await client1.addApiConnection({
      label: 'Mock Unbind Pause',
      baseUrl: mock.baseUrl,
      model: 'mock-ubp',
    });
    const parent = await client1.createSession({ connectionId: conn.id, model: 'mock-ubp' });

    mock.when(
      (r) => r.lastUserText.startsWith('工作任务\nUNBIND_PAUSE_TASK'),
      async (r) => ({
        chunks: ['Working before restart...'],
        afterFirstChunk: async () => {
          startedGate.release();
          await holdGate.wait(r.signal);
        },
      }),
    );

    const teamId = randomUUID();
    await client1.postJson('/api/teams', {
      id: teamId,
      goal: 'Pause via restart then delete parent and stop',
      parentSessionId: parent.id,
      planner: null,
      workers: [{ id: 'w1', name: 'W1', skillId: null, connectionId: conn.id, model: 'mock-ubp' }],
      workspacePath: null,
      mode: 'ask',
      tasks: [{ id: 't1', workerId: 'w1', access: 'read', instruction: 'UNBIND_PAUSE_TASK', dependsOn: [] }],
    });

    await startedGate.promise;
    await client1.close();
    client1 = null;

    // Restart puts the interrupted team into 'paused'.
    client2 = await createShiftClient({ dataDir });
    const pausedTeam = await client2.getJson(`/api/teams/${teamId}`);
    assert.equal(pausedTeam.status, 'paused');

    // Delete parent session, then stop the paused team -> must return 200 and 'cancelled' (zero FK crash).
    const delParent = await client2.postJson(`/api/sessions/${parent.id}/delete`, {});
    assert.deepEqual(delParent, { deleted: true });

    const stopRes = await client2.post(`/api/teams/${teamId}`, {
      action: 'stop',
      requestId: randomUUID(),
    });
    assert.equal(stopRes.status, 200, `Expected 200 on stop after parent delete, got ${stopRes.status}: ${stopRes.text}`);
    assert.equal(stopRes.data.status, 'cancelled');
    assert.equal(stopRes.data.parentSessionId, undefined);
  });
});

test('GET /api/teams/:id/overlaps filters out non-isolated child sessions (shared ask teams and read-only plan siblings)', async (t) => {
  await t.test('shared-workspace ask team (isolatedWrites=false) reports zero false overlaps', async (st) => {
    const dataDir = await makeTempDir('shift-ov-ask-data-');
    const repoDir = await makeTempDir('shift-ov-ask-repo-');
    await initGitRepo(repoDir);

    const mock = await createMockModelServer({ models: ['mock-ov-ask'] });
    const client = await createShiftClient({ dataDir });
    const autoApprover = await client.startAutoApprover();

    st.after(async () => {
      await autoApprover.close();
      await client.close();
      await mock.close();
      await rm(dataDir, { recursive: true, force: true });
      await rm(repoDir, { recursive: true, force: true });
    });

    const grantedRepo = await client.grantWorkspace(repoDir);
    const conn = await client.addApiConnection({
      label: 'Mock OV Ask',
      baseUrl: mock.baseUrl,
      model: 'mock-ov-ask',
    });

    mock.when(
      (r) => r.lastUserText.startsWith('工作任务\nASK_WRITER_TASK'),
      async (r) => {
        if (r.toolResults.length === 0) {
          return {
            toolCalls: [
              { name: 'write_file', arguments: { path: 'shared-ask.txt', content: 'shared edit\n', expectedHash: null } },
            ],
          };
        }
        return { text: 'Wrote shared-ask.txt in shared workspace.' };
      },
    );
    mock.when(
      (r) => r.lastUserText.startsWith('工作任务\nASK_READER_TASK'),
      async () => ({ text: 'Read-only sibling completed.' }),
    );

    const teamId = randomUUID();
    await client.postJson('/api/teams', {
      id: teamId,
      goal: 'Shared workspace ask team should not produce overlap false positives',
      planner: null,
      workers: [
        { id: 'w1', name: 'Writer', skillId: null, connectionId: conn.id, model: 'mock-ov-ask' },
        { id: 'w2', name: 'Reader', skillId: null, connectionId: conn.id, model: 'mock-ov-ask' },
      ],
      workspacePath: grantedRepo,
      mode: 'ask',
      tasks: [
        { id: 'writer', workerId: 'w1', access: 'write', instruction: 'ASK_WRITER_TASK', dependsOn: [] },
        { id: 'reader', workerId: 'w2', access: 'read', instruction: 'ASK_READER_TASK', dependsOn: [] },
      ],
    });

    const finished = await client.waitForTeamStatus(teamId, ['completed', 'failed'], 15000);
    assert.equal(finished.status, 'completed');
    assert.ok(!finished.isolatedWrites);

    const overlaps = await client.getJson(`/api/teams/${teamId}/overlaps`);
    assert.deepEqual(overlaps.overlaps, [], 'Shared-directory ask team must not report false overlaps');
    assert.deepEqual(overlaps.bySession, {}, 'Non-isolated sessions must be excluded from bySession');
  });

  await t.test('mixed read/write isolated team excludes read-only plan sessions even after applying one write branch', async (st) => {
    const dataDir = await makeTempDir('shift-ov-mix-data-');
    const repoDir = await makeTempDir('shift-ov-mix-repo-');
    await initGitRepo(repoDir);

    const mock = await createMockModelServer({ models: ['mock-ov-mix'] });
    const client = await createShiftClient({ dataDir });
    const autoApprover = await client.startAutoApprover();

    st.after(async () => {
      await autoApprover.close();
      await client.close();
      await mock.close();
      await rm(dataDir, { recursive: true, force: true });
      await rm(repoDir, { recursive: true, force: true });
    });

    const grantedRepo = await client.grantWorkspace(repoDir);
    const conn = await client.addApiConnection({
      label: 'Mock OV Mix',
      baseUrl: mock.baseUrl,
      model: 'mock-ov-mix',
    });

    mock.when(
      (r) => r.lastUserText.startsWith('工作任务\nMIX_WRITE_1'),
      async (r) => {
        if (r.toolResults.length === 0) {
          return {
            toolCalls: [{ name: 'write_file', arguments: { path: 'mix-a.txt', content: 'mix a\n', expectedHash: null } }],
          };
        }
        return { text: 'Wrote mix-a.txt.' };
      },
    );
    mock.when(
      (r) => r.lastUserText.startsWith('工作任务\nMIX_WRITE_2'),
      async (r) => {
        if (r.toolResults.length === 0) {
          return {
            toolCalls: [{ name: 'write_file', arguments: { path: 'mix-b.txt', content: 'mix b\n', expectedHash: null } }],
          };
        }
        return { text: 'Wrote mix-b.txt.' };
      },
    );
    mock.when(
      (r) => r.lastUserText.startsWith('工作任务\nMIX_READ_'),
      async () => ({ text: 'Read-only analysis complete.' }),
    );

    const teamId = randomUUID();
    await client.postJson('/api/teams', {
      id: teamId,
      goal: 'Mixed read and isolated write tasks',
      planner: null,
      workers: [
        { id: 'w1', name: 'Write 1', skillId: null, connectionId: conn.id, model: 'mock-ov-mix' },
        { id: 'w2', name: 'Write 2', skillId: null, connectionId: conn.id, model: 'mock-ov-mix' },
        { id: 'r1', name: 'Read 1', skillId: null, connectionId: conn.id, model: 'mock-ov-mix' },
        { id: 'r2', name: 'Read 2', skillId: null, connectionId: conn.id, model: 'mock-ov-mix' },
      ],
      workspacePath: grantedRepo,
      mode: 'isolated',
      tasks: [
        { id: 'w1', workerId: 'w1', access: 'write', instruction: 'MIX_WRITE_1', dependsOn: [] },
        { id: 'w2', workerId: 'w2', access: 'write', instruction: 'MIX_WRITE_2', dependsOn: [] },
        { id: 'r1', workerId: 'r1', access: 'read', instruction: 'MIX_READ_1', dependsOn: [] },
        { id: 'r2', workerId: 'r2', access: 'read', instruction: 'MIX_READ_2', dependsOn: [] },
      ],
    });

    const finished = await client.waitForTeamStatus(teamId, ['completed', 'failed'], 15000);
    assert.equal(finished.status, 'completed');

    const sidW1 = finished.tasks.find((task) => task.id === 'w1').attempts.at(-1).sessionId;
    const sidW2 = finished.tasks.find((task) => task.id === 'w2').attempts.at(-1).sessionId;
    const sidR1 = finished.tasks.find((task) => task.id === 'r1').attempts.at(-1).sessionId;
    const sidR2 = finished.tasks.find((task) => task.id === 'r2').attempts.at(-1).sessionId;

    // Apply write branch 1 so repoRoot now has staged mix-a.txt (which read-only sessions share as executionPath).
    const diffW1 = await client.getJson(`/api/sessions/${sidW1}/diff`);
    const appliedW1 = await client.postJson(`/api/sessions/${sidW1}/apply`, { baseline: diffW1.baseline });
    assert.equal(appliedW1.applied, true);

    // Overlaps must STILL be empty and must NOT include read-only plan sessions r1/r2!
    const overlaps = await client.getJson(`/api/teams/${teamId}/overlaps`);
    assert.deepEqual(overlaps.overlaps, [], 'Read-only plan sessions on repoRoot must not cause false overlaps');
    assert.deepEqual(Object.keys(overlaps.bySession).sort(), [sidW1, sidW2].sort());
    assert.equal(overlaps.bySession[sidR1], undefined);
    assert.equal(overlaps.bySession[sidR2], undefined);
  });
});

