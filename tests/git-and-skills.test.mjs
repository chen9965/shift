import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { access, mkdtemp, mkdir, readFile, realpath, rm, unlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import * as gitModule from '../dist/server/git.js';
import { ApiError } from '../dist/server/protocol.js';
import { createMockModelServer } from './helpers/mock-model-server.mjs';
import { createShiftClient } from './helpers/shift-client.mjs';

const execFileAsync = promisify(execFile);
const { diff, apply, isolate, previewChange } = gitModule;

async function makeTempDir(prefix) {
  return realpath(await mkdtemp(path.join(os.tmpdir(), prefix)));
}

async function git(cwd, args) {
  const { stdout } = await execFileAsync('git', args, { cwd, encoding: 'utf8' });
  return stdout;
}

async function initGitRepo(dir, withInitialCommit = true) {
  await git(dir, ['init']);
  await git(dir, ['config', 'user.name', 'Shift Test']);
  await git(dir, ['config', 'user.email', 'shift-test@example.com']);
  await git(dir, ['config', 'core.autocrlf', 'false']);
  if (withInitialCommit) {
    await writeFile(path.join(dir, 'keep.txt'), 'keep line 1\nkeep line 2\n', 'utf8');
    const renameBody = Array.from({ length: 12 }, (_, i) => `renameable line ${i + 1}`).join('\n') + '\n';
    await writeFile(path.join(dir, 'old-name.txt'), renameBody, 'utf8');
    await writeFile(path.join(dir, 'to-delete.txt'), 'delete me\n', 'utf8');
    await git(dir, ['add', '.']);
    await git(dir, ['commit', '-m', 'Initial commit']);
  }
}

async function assertRejectsApiError(promiseFn, expectedStatus, expectedCode) {
  await assert.rejects(promiseFn, (err) => {
    assert.ok(err instanceof ApiError, `Expected ApiError, got ${err?.constructor?.name}: ${err?.message}`);
    assert.equal(err.statusCode, expectedStatus, `Expected HTTP ${expectedStatus}, got ${err.statusCode}`);
    assert.equal(err.code, expectedCode, `Expected code ${expectedCode}, got ${err.code}`);
    return true;
  });
}

function makeFakeSession(overrides) {
  return {
    id: randomUUID(),
    title: 'test',
    connectionId: 'conn-1',
    model: 'mock',
    workspacePath: null,
    skillId: null,
    mode: 'ask',
    status: 'idle',
    updatedAt: Date.now(),
    executionPath: null,
    baseline: null,
    applied: null,
    ...overrides,
  };
}

// Minimal valid 1x1 PNG file bytes.
const TINY_PNG = Buffer.from(
  '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082',
  'hex',
);

test('Git private-index diff covers add, rename, delete, binary files, and empty unborn repos without polluting real index', async (t) => {
  await t.test('empty unborn Git repo diffs untracked files cleanly', async (st) => {
    const repoDir = await makeTempDir('shift-git-unborn-');
    const tmpDir = await makeTempDir('shift-git-tmp-');
    st.after(async () => {
      await rm(repoDir, { recursive: true, force: true });
      await rm(tmpDir, { recursive: true, force: true });
    });

    await initGitRepo(repoDir, false);
    await writeFile(path.join(repoDir, 'first.txt'), 'hello unborn repo\n', 'utf8');

    const s = makeFakeSession({ workspacePath: repoDir, executionPath: repoDir, mode: 'ask' });
    const result = await diff(s, tmpDir);
    assert.equal(result.isGit, true);
    assert.deepEqual(result.files, [{ path: 'first.txt', status: 'A' }]);
    assert.match(result.patch, /\+hello unborn repo/);
    assert.ok(result.baseline && result.baseline.includes(':'));

    // Real git status must still show first.txt as untracked ('??'), NOT staged.
    const realStatus = (await git(repoDir, ['status', '--porcelain'])).trim();
    assert.equal(realStatus, '?? first.txt');
  });

  await t.test('committed repo detects add, rename, delete, binary PNG & raw binary without touching real index', async (st) => {
    const repoDir = await makeTempDir('shift-git-diff-');
    const tmpDir = await makeTempDir('shift-git-tmp-');
    st.after(async () => {
      await rm(repoDir, { recursive: true, force: true });
      await rm(tmpDir, { recursive: true, force: true });
    });

    await initGitRepo(repoDir, true);

    // Working-tree edits only (never run git add on real index)
    await writeFile(path.join(repoDir, 'added.txt'), 'brand new file\n', 'utf8');
    const oldContent = await readFile(path.join(repoDir, 'old-name.txt'), 'utf8');
    await unlink(path.join(repoDir, 'old-name.txt'));
    await writeFile(path.join(repoDir, 'new-name.txt'), oldContent, 'utf8');
    await unlink(path.join(repoDir, 'to-delete.txt'));
    await writeFile(path.join(repoDir, 'tiny.png'), TINY_PNG);
    await writeFile(path.join(repoDir, 'raw.bin'), Buffer.from([0x00, 0x01, 0x02, 0xff]));

    const s = makeFakeSession({ workspacePath: repoDir, executionPath: repoDir, mode: 'ask' });
    const d = await diff(s, tmpDir);

    assert.equal(d.isGit, true);
    const byPath = new Map(d.files.map((f) => [f.path, f]));
    assert.equal(byPath.get('added.txt')?.status, 'A');
    assert.equal(byPath.get('to-delete.txt')?.status, 'D');
    assert.equal(byPath.get('tiny.png')?.status, 'A');
    assert.equal(byPath.get('raw.bin')?.status, 'A');

    const renamed = byPath.get('new-name.txt');
    assert.ok(renamed, `Expected renamed file new-name.txt in ${JSON.stringify(d.files)}`);
    assert.match(renamed.status, /^R/);
    assert.equal(renamed.from, 'old-name.txt');

    // User's real Git staging area must remain completely empty.
    const staged = (await git(repoDir, ['diff', '--cached', '--name-only'])).trim();
    assert.equal(staged, '', 'Private snapshot diff must never modify real Git index');

    // previewChange handles PNG images as data URLs and rejects unknown binary formats with 415.
    const pngPreview = await previewChange(s, 'tiny.png', d.baseline, tmpDir);
    assert.equal(pngPreview.path, 'tiny.png');
    assert.match(pngPreview.image, /^data:image\/png;base64,/);

    await assertRejectsApiError(() => previewChange(s, 'raw.bin', d.baseline, tmpDir), 415, 'preview_type');
  });
});

test('Git apply rejects stale baseline (409 stale_patch) and dirty workspace (409 dirty_workspace)', async (t) => {
  const repoDir = await makeTempDir('shift-git-guards-');
  const tmpDir = await makeTempDir('shift-git-tmp-');
  t.after(async () => {
    await rm(repoDir, { recursive: true, force: true });
    await rm(tmpDir, { recursive: true, force: true });
  });

  await initGitRepo(repoDir, true);
  const sessionId = randomUUID();
  const iso = await isolate(repoDir, sessionId);
  const session = makeFakeSession({
    id: sessionId,
    workspacePath: repoDir,
    executionPath: iso.executionPath,
    baseline: iso.baseline,
    mode: 'isolated',
  });

  await writeFile(path.join(iso.executionPath, 'edit.txt'), 'version 1\n', 'utf8');
  const d1 = await diff(session, tmpDir);

  // Modify worktree after diff -> d1.baseline is now stale.
  await writeFile(path.join(iso.executionPath, 'edit.txt'), 'version 2\n', 'utf8');

  await assertRejectsApiError(
    () =>
      apply(session, d1.baseline, tmpDir, { originalRef: iso.originalRef, pending: null }, () => {}),
    409,
    'stale_patch',
  );
  await assertRejectsApiError(() => previewChange(session, 'edit.txt', d1.baseline, tmpDir), 409, 'stale_patch');

  const d2 = await diff(session, tmpDir);

  // Dirty original workspace -> apply must reject with 409 dirty_workspace.
  const dirtyFile = path.join(repoDir, 'untracked-user-file.txt');
  await writeFile(dirtyFile, 'user local edit\n', 'utf8');

  await assertRejectsApiError(
    () =>
      apply(session, d2.baseline, tmpDir, { originalRef: iso.originalRef, pending: null }, () => {}),
    409,
    'dirty_workspace',
  );

  // Clean up dirty file -> apply succeeds cleanly.
  await unlink(dirtyFile);
  let recorded = false;
  const applied = await apply(
    session,
    d2.baseline,
    tmpDir,
    { originalRef: iso.originalRef, pending: null },
    () => {
      recorded = true;
    },
  );
  assert.equal(applied.applied, true);
  assert.equal(recorded, true);
  assert.equal(await readFile(path.join(repoDir, 'edit.txt'), 'utf8'), 'version 2\n');
});

test('Apply retries verify both sides of renames, deletions, staged content and original branch', async t => {
  const dir = await makeTempDir('shift-retry-');
  t.after(() => rm(dir, { recursive: true, force: true }));
  await initGitRepo(dir);
  const id = randomUUID();
  const iso = await isolate(dir, id);
  const session = makeFakeSession({ id, mode: 'isolated', workspacePath: dir, ...iso });
  const original = await readFile(path.join(dir, 'old-name.txt'));
  await writeFile(path.join(iso.executionPath, 'new-name.txt'), original);
  await unlink(path.join(iso.executionPath, 'old-name.txt'));
  await unlink(path.join(iso.executionPath, 'to-delete.txt'));
  const { baseline } = await diff(session);
  let intents = 0;
  const replay = () => apply(session, baseline, os.tmpdir(),
    { originalRef: iso.originalRef, pending: null }, () => { intents++; });
  const result = await replay();
  session.applied = baseline;
  assert.deepEqual((await replay()).files, result.files);
  const unavailable = { ...session, workspacePath: path.join(dir, 'missing') };
  assert.equal((await diff(unavailable, os.tmpdir(), iso.originalRef)).applicationStatus, 'unverified');
  await writeFile(path.join(iso.executionPath, 'extra.txt'), 'later candidate edit\n');
  assert.equal((await diff(session, os.tmpdir(), iso.originalRef)).applicationStatus, undefined);
  await unlink(path.join(iso.executionPath, 'extra.txt'));
  for (const name of ['old-name.txt', 'to-delete.txt']) {
    await writeFile(path.join(dir, name), 'restored\n');
    await assertRejectsApiError(replay, 409, 'applied_patch_changed');
    assert.equal(await readFile(path.join(dir, name), 'utf8'), 'restored\n');
    await unlink(path.join(dir, name));
  }
  await writeFile(path.join(dir, 'new-name.txt'), 'staged edit\n');
  await git(dir, ['add', 'new-name.txt']);
  await writeFile(path.join(dir, 'new-name.txt'), original);
  await assertRejectsApiError(replay, 409, 'applied_patch_changed');
  assert.equal(await git(dir, ['show', ':new-name.txt']), 'staged edit\n');
  await git(dir, ['add', 'new-name.txt']);
  await git(dir, ['switch', '-c', 'other']);
  await assertRejectsApiError(replay, 409, 'moved_branch');
  await git(dir, ['switch', '--detach']);
  await assertRejectsApiError(replay, 409, 'moved_branch');
  await git(dir, ['switch', iso.originalRef.slice('refs/heads/'.length)]);
  await gitModule.cleanupWorktree(dir, iso.executionPath);
  assert.equal((await replay()).applied, true);
  await git(dir, ['commit', '-qm', 'accepted']);
  await assertRejectsApiError(replay, 409, 'moved_base');
  assert.equal(intents, 1);
});

test('Multi-parallel isolated branches: diffOverlap detection, stacked sequential apply, patch_conflict, and cleanupWorktree', async (t) => {
  const repoDir = await makeTempDir('shift-git-multi-');
  const tmpDir = await makeTempDir('shift-git-tmp-');
  t.after(async () => {
    await rm(repoDir, { recursive: true, force: true });
    await rm(tmpDir, { recursive: true, force: true });
  });

  await initGitRepo(repoDir, true);

  const id1 = randomUUID();
  const id2 = randomUUID();
  const id3 = randomUUID();
  const idClean = randomUUID();

  const iso1 = await isolate(repoDir, id1);
  const iso2 = await isolate(repoDir, id2);
  const iso3 = await isolate(repoDir, id3);
  const isoClean = await isolate(repoDir, idClean);

  const s1 = makeFakeSession({
    id: id1,
    workspacePath: repoDir,
    executionPath: iso1.executionPath,
    baseline: iso1.baseline,
    mode: 'isolated',
  });
  const s2 = makeFakeSession({
    id: id2,
    workspacePath: repoDir,
    executionPath: iso2.executionPath,
    baseline: iso2.baseline,
    mode: 'isolated',
  });
  const s3 = makeFakeSession({
    id: id3,
    workspacePath: repoDir,
    executionPath: iso3.executionPath,
    baseline: iso3.baseline,
    mode: 'isolated',
  });

  await writeFile(path.join(iso1.executionPath, 'alpha.txt'), 'from branch 1\n', 'utf8');
  await writeFile(path.join(iso2.executionPath, 'beta.txt'), 'from branch 2\n', 'utf8');
  await writeFile(path.join(iso3.executionPath, 'alpha.txt'), 'conflicting branch 3\n', 'utf8');

  // 1. Overlap detection across parallel isolated sessions.
  assert.equal(typeof gitModule.diffOverlap, 'function', 'git.ts must export diffOverlap');
  const overlap = await gitModule.diffOverlap([s1, s2, s3], tmpDir);
  assert.deepEqual(overlap.bySession[id1], ['alpha.txt']);
  assert.deepEqual(overlap.bySession[id2], ['beta.txt']);
  assert.deepEqual(overlap.bySession[id3], ['alpha.txt']);
  assert.equal(overlap.overlaps.length, 1);
  assert.equal(overlap.overlaps[0].path, 'alpha.txt');
  assert.deepEqual([...overlap.overlaps[0].sessionIds].sort(), [id1, id3].sort());

  // 2. Sequential stacked adoption of non-overlapping parallel patches.
  const d1 = await diff(s1, tmpDir);
  const d2 = await diff(s2, tmpDir);
  const d3 = await diff(s3, tmpDir);

  const r1 = await apply(s1, d1.baseline, tmpDir, { originalRef: iso1.originalRef, pending: null }, () => {});
  assert.equal(r1.applied, true);
  assert.equal(typeof r1.indexTree, 'string', 'apply() must return indexTree after applying patch');
  assert.deepEqual(r1.files, ['alpha.txt']);
  const actualTree1 = (await git(repoDir, ['write-tree'])).trim();
  assert.equal(r1.indexTree, actualTree1);

  // Without acceptedIndexTree option, second patch MUST still be rejected as 409 dirty_workspace.
  await assertRejectsApiError(
    () => apply(s2, d2.baseline, tmpDir, { originalRef: iso2.originalRef, pending: null }, () => {}),
    409,
    'dirty_workspace',
  );

  // With mismatched acceptedIndexTree, second patch MUST be rejected as 409 dirty_workspace.
  await assertRejectsApiError(
    () =>
      apply(
        s2,
        d2.baseline,
        tmpDir,
        { originalRef: iso2.originalRef, pending: null },
        () => {},
        { acceptedIndexTree: '0'.repeat(40), appliedFiles: ['alpha.txt'] },
      ),
    409,
    'dirty_workspace',
  );

  // Overlapping branch s3 (also modifies alpha.txt) MUST be rejected with 409 patch_conflict.
  await assertRejectsApiError(
    () =>
      apply(
        s3,
        d3.baseline,
        tmpDir,
        { originalRef: iso3.originalRef, pending: null },
        () => {},
        { acceptedIndexTree: r1.indexTree, appliedFiles: r1.files },
      ),
    409,
    'patch_conflict',
  );

  // Non-overlapping branch s2 with matching acceptedIndexTree SUCCEEDS sequentially!
  const r2 = await apply(
    s2,
    d2.baseline,
    tmpDir,
    { originalRef: iso2.originalRef, pending: null },
    () => {},
    { acceptedIndexTree: r1.indexTree, appliedFiles: r1.files },
  );
  assert.equal(r2.applied, true);
  assert.equal(typeof r2.indexTree, 'string');
  assert.deepEqual(r2.files, ['beta.txt']);
  assert.equal(await readFile(path.join(repoDir, 'alpha.txt'), 'utf8'), 'from branch 1\n');
  assert.equal(await readFile(path.join(repoDir, 'beta.txt'), 'utf8'), 'from branch 2\n');

  // If user adds an untracked file even when staged indexTree matches, apply MUST reject with 409 dirty_workspace.
  await writeFile(path.join(repoDir, 'stray.txt'), 'untracked\n', 'utf8');
  await assertRejectsApiError(
    () =>
      apply(
        s3,
        d3.baseline,
        tmpDir,
        { originalRef: iso3.originalRef, pending: null },
        () => {},
        { acceptedIndexTree: r2.indexTree, appliedFiles: ['alpha.txt', 'beta.txt'] },
      ),
    409,
    'dirty_workspace',
  );
  await unlink(path.join(repoDir, 'stray.txt'));

  // 3. Managed worktree safe cleanup via cleanupWorktree.
  assert.equal(typeof gitModule.cleanupWorktree, 'function', 'git.ts must export cleanupWorktree');
  await assert.rejects(() => gitModule.cleanupWorktree(repoDir, repoDir));

  const removedFirst = await gitModule.cleanupWorktree(repoDir, isoClean.executionPath);
  assert.equal(removedFirst.removed, true);
  await assert.rejects(() => access(isoClean.executionPath));

  // Idempotent second call when directory is already removed.
  const removedSecond = await gitModule.cleanupWorktree(repoDir, isoClean.executionPath);
  assert.equal(removedSecond.removed, false);
});

test('Built-in curated skills (product-review & tdd) are available in state, sessions, and teams', async (t) => {
  const dataDir = await makeTempDir('shift-bundled-skills-');
  const mock = await createMockModelServer({ models: ['mock-skill'] });
  const client = await createShiftClient({ dataDir });

  t.after(async () => {
    await client.close();
    await mock.close();
    await rm(dataDir, { recursive: true, force: true });
  });

  const conn = await client.addApiConnection({
    label: 'Mock Skill',
    baseUrl: mock.baseUrl,
    model: 'mock-skill',
  });

  const state = await client.getJson('/api/state');
  const skillIds = state.skills.map((s) => s.id);
  assert.ok(skillIds.includes('product-review'), `Expected product-review in available skills: ${JSON.stringify(skillIds)}`);
  assert.ok(skillIds.includes('tdd'), `Expected tdd in available skills: ${JSON.stringify(skillIds)}`);

  // Create sessions bound to product-review and tdd.
  const prSession = await client.createSession({
    connectionId: conn.id,
    model: 'mock-skill',
    skillId: 'product-review',
  });
  assert.equal(prSession.skillId, 'product-review');

  const tddSession = await client.createSession({
    connectionId: conn.id,
    model: 'mock-skill',
    skillId: 'tdd',
  });
  assert.equal(tddSession.skillId, 'tdd');

  // Verify bundled skill instructions are actually injected into the system prompt.
  mock.enqueue({ text: 'Product review response.' });
  await client.sendMessage(prSession.id, 'Review this plan');
  await client.waitForSessionStatus(prSession.id, 'completed', 10000);
  assert.match(mock.requests[0].systemText, /gstack|product reviewer/i);

  mock.enqueue({ text: 'TDD response.' });
  await client.sendMessage(tddSession.id, 'Build feature with TDD');
  await client.waitForSessionStatus(tddSession.id, 'completed', 10000);
  assert.match(mock.requests[1].systemText, /Matt Pocock|TDD/i);

  // Create team with workers using product-review and tdd.
  mock.when(
    (r) => r.lastUserText.includes('TEAM_PR_TASK'),
    async () => ({ text: 'PR team worker ok.' }),
  );
  mock.when(
    (r) => r.lastUserText.includes('TEAM_TDD_TASK'),
    async () => ({ text: 'TDD team worker ok.' }),
  );

  const teamId = randomUUID();
  const team = await client.postJson('/api/teams', {
    id: teamId,
    goal: 'Use bundled skills in team',
    planner: null,
    workers: [
      { id: 'w-pr', name: 'Reviewer', skillId: 'product-review', connectionId: conn.id, model: 'mock-skill' },
      { id: 'w-tdd', name: 'Builder', skillId: 'tdd', connectionId: conn.id, model: 'mock-skill' },
    ],
    workspacePath: null,
    mode: 'ask',
    tasks: [
      { id: 't1', workerId: 'w-pr', access: 'read', instruction: 'TEAM_PR_TASK', dependsOn: [] },
      { id: 't2', workerId: 'w-tdd', access: 'read', instruction: 'TEAM_TDD_TASK', dependsOn: [] },
    ],
  });
  assert.equal(team.id, teamId);
  const doneTeam = await client.waitForTeamStatus(teamId, ['completed', 'failed'], 15000);
  assert.equal(doneTeam.status, 'completed');
});

test('Disabling an installed skill blocks new sessions while preserving execution for existing bound sessions', async (t) => {
  const dataDir = await makeTempDir('shift-skill-disable-data-');
  const skillSourceDir = await makeTempDir('shift-skill-local-src-');
  const mock = await createMockModelServer({ models: ['mock-dis'] });
  const client = await createShiftClient({ dataDir });

  t.after(async () => {
    await client.close();
    await mock.close();
    await rm(dataDir, { recursive: true, force: true });
    await rm(skillSourceDir, { recursive: true, force: true });
  });

  // Create a local skill directory with SKILL.md and a bundled resource file.
  const skillPkgDir = path.join(skillSourceDir, 'custom-audit');
  await mkdir(skillPkgDir, { recursive: true });
  await writeFile(
    path.join(skillPkgDir, 'SKILL.md'),
    [
      '---',
      'name: custom-audit',
      'description: Local immutable audit skill',
      '---',
      '',
      'IMMUTABLE_AUDIT_METHOD_TOKEN: Always read checklist.md before concluding.',
    ].join('\n'),
    'utf8',
  );
  await writeFile(path.join(skillPkgDir, 'checklist.md'), 'CHECKLIST_PAYLOAD_ALPHA\n', 'utf8');

  // Register local skill source, inspect detail, and install.
  client.setNextPickedDir(skillSourceDir);
  const picked = await client.postJson('/api/market/pick-local', {});
  const detail = await client.getJson(
    `/api/market/detail?repository=${encodeURIComponent(picked.repository)}&name=custom-audit`,
  );
  const installed = await client.postJson('/api/market/install', {
    repository: picked.repository,
    name: 'custom-audit',
    revision: detail.revision,
  });
  assert.equal(installed.state, 'enabled');

  const conn = await client.addApiConnection({
    label: 'Mock Disable',
    baseUrl: mock.baseUrl,
    model: 'mock-dis',
  });

  // Bind Session 1 BEFORE disabling the skill.
  const boundSession = await client.createSession({
    connectionId: conn.id,
    model: 'mock-dis',
    skillId: installed.id,
  });

  // Now disable the skill.
  const disabled = await client.postJson('/api/market/state', {
    id: installed.id,
    state: 'disabled',
  });
  assert.equal(disabled.state, 'disabled');

  // New sessions must be rejected with 400 invalid_skill.
  const rejectedNew = await client.post('/api/sessions', {
    connectionId: conn.id,
    model: 'mock-dis',
    skillId: installed.id,
  });
  assert.equal(rejectedNew.status, 400);
  assert.equal(rejectedNew.error.code, 'invalid_skill');

  // Existing bound session MUST still receive its immutable skill prompt AND be able to read bundled resources!
  mock.when(
    (r) => r.lastUserText.includes('RUN_EXISTING_BOUND_SESSION'),
    async (r) => {
      if (r.toolResults.length === 0) {
        return {
          toolCalls: [{ id: 'res_1', name: 'read_skill_resource', arguments: { path: 'checklist.md' } }],
        };
      }
      return { text: 'Finished using preserved immutable skill.' };
    },
  );

  await client.sendMessage(boundSession.id, 'RUN_EXISTING_BOUND_SESSION');
  const finished = await client.waitForSessionStatus(boundSession.id, ['completed', 'failed'], 10000);
  assert.equal(finished.session.status, 'completed');

  const firstReq = mock.requests.find((r) => r.lastUserText.includes('RUN_EXISTING_BOUND_SESSION'));
  assert.match(
    firstReq.systemText,
    /IMMUTABLE_AUDIT_METHOD_TOKEN/,
    'Existing bound session must keep immutable skill instructions after skill is disabled',
  );

  const resourceToolResult = finished.events.find(
    (e) => e.kind === 'tool.result' && e.data.name === 'read_skill_resource',
  );
  assert.equal(resourceToolResult?.data.ok, true);
  assert.match(String(resourceToolResult?.data.output), /CHECKLIST_PAYLOAD_ALPHA/);
});

test('Dynamic use_skill activation is accurately counted in GET /api/market/report acceptedPatches', async (t) => {
  const dataDir = await makeTempDir('shift-skill-report-data-');
  const skillSourceDir = await makeTempDir('shift-skill-report-src-');
  const repoDir = await makeTempDir('shift-skill-report-repo-');
  await initGitRepo(repoDir, true);

  const mock = await createMockModelServer({ models: ['mock-rep'] });
  const client = await createShiftClient({ dataDir });

  t.after(async () => {
    await client.close();
    await mock.close();
    await rm(dataDir, { recursive: true, force: true });
    await rm(skillSourceDir, { recursive: true, force: true });
    await rm(repoDir, { recursive: true, force: true });
  });

  // Create and install a local skill.
  const skillPkgDir = path.join(skillSourceDir, 'dynamic-patcher');
  await mkdir(skillPkgDir, { recursive: true });
  await writeFile(
    path.join(skillPkgDir, 'SKILL.md'),
    [
      '---',
      'name: dynamic-patcher',
      'description: Dynamic skill loaded via use_skill',
      '---',
      '',
      'DYNAMIC_PATCHER_GUIDE: Apply minimal verified patch.',
    ].join('\n'),
    'utf8',
  );

  client.setNextPickedDir(skillSourceDir);
  const picked = await client.postJson('/api/market/pick-local', {});
  const detail = await client.getJson(
    `/api/market/detail?repository=${encodeURIComponent(picked.repository)}&name=dynamic-patcher`,
  );
  const installed = await client.postJson('/api/market/install', {
    repository: picked.repository,
    name: 'dynamic-patcher',
    revision: detail.revision,
  });

  const grantedRepo = await client.grantWorkspace(repoDir);
  const conn = await client.addApiConnection({
    label: 'Mock Report',
    baseUrl: mock.baseUrl,
    model: 'mock-rep',
  });

  // Isolated Git session with NO pre-bound skillId — skill will be dynamically activated via use_skill!
  const session = await client.createSession({
    connectionId: conn.id,
    model: 'mock-rep',
    workspacePath: grantedRepo,
    skillId: null,
    mode: 'isolated',
  });

  mock.when(
    (r) => r.lastUserText.includes('DYNAMIC_USE_SKILL_FLOW'),
    async (r) => {
      if (r.toolResults.length === 0) {
        return {
          toolCalls: [{ id: 'skill_1', name: 'use_skill', arguments: { id: installed.id } }],
        };
      }
      if (r.toolResults.length === 1) {
        return {
          toolCalls: [
            {
              id: 'write_1',
              name: 'write_file',
              arguments: { path: 'patched-by-skill.txt', content: 'patched via use_skill\n', expectedHash: null },
            },
          ],
        };
      }
      return { text: 'Loaded dynamic-patcher and wrote patched-by-skill.txt.' };
    },
  );

  await client.sendMessage(session.id, 'DYNAMIC_USE_SKILL_FLOW');

  // Approve write_file on the isolated session.
  const pendingApproval = await client.waitForApproval(session.id, 10000);
  await client.approve(session.id, pendingApproval.data.id, true);

  const completed = await client.waitForSessionStatus(session.id, ['completed', 'failed'], 10000);
  assert.equal(completed.session.status, 'completed');
  assert.ok(
    completed.events.some((e) => e.kind === 'skill.activated' && e.data.id === installed.id),
    'Session must record skill.activated event',
  );

  // Apply the isolated session patch (which writes patch.applied with turnId = null).
  const sessionDiff = await client.getJson(`/api/sessions/${session.id}/diff`);
  assert.equal(sessionDiff.isGit, true);
  assert.ok(sessionDiff.files.some((f) => f.path === 'patched-by-skill.txt'));

  const applied = await client.postJson(`/api/sessions/${session.id}/apply`, {
    baseline: sessionDiff.baseline,
  });
  assert.equal(applied.applied, true);

  // Query skill report and confirm dynamic use_skill receives accepted patch credit.
  const report = await client.getJson(`/api/market/report?id=${encodeURIComponent(installed.id)}`);
  assert.equal(report.taskCount, 1);
  assert.equal(report.completed, 1);
  assert.equal(
    report.acceptedPatches,
    1,
    `Expected acceptedPatches === 1 for dynamically activated skill, got ${report.acceptedPatches}`,
  );
  assert.equal(
    report.tasksWithAcceptedPatches,
    1,
    `Expected tasksWithAcceptedPatches === 1, got ${report.tasksWithAcceptedPatches}`,
  );
});

test('diff keeps truncated UTF-8 previews on a character boundary', async t => {
  const dir = await makeTempDir('shift-utf8-diff-');
  t.after(() => rm(dir, { recursive: true, force: true }));
  await initGitRepo(dir);
  const file = path.join(dir, 'large.txt');
  const session = { executionPath: dir, baseline: null };
  // Vary the alignment so at least one preview ends inside a multibyte character.
  for (const prefix of ['', 'x']) {
    await writeFile(file, prefix + '界'.repeat(150000) + '\n');
    const result = await diff(session);
    assert.equal(result.truncated, true);
    assert.ok(result.patch.endsWith('界'));
    assert.ok(Buffer.byteLength(result.patch) >= 449998);
    assert.ok(Buffer.byteLength(result.patch) <= 450000);
  }
});
