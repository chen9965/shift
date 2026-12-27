import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createMockModelServer, createGate, sleep } from './helpers/mock-model-server.mjs';
import { createShiftClient } from './helpers/shift-client.mjs';
import { withMutation } from '../dist/server/workspace-access.js';

const execFileAsync = promisify(execFile);

function sha256(text) {
  return createHash('sha256').update(Buffer.from(text, 'utf8')).digest('hex');
}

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
  await git(dir, ['add', 'README.md']);
  await git(dir, ['commit', '-m', 'Initial commit']);
}

function parseHandoffFilesFromPrompt(promptText) {
  const marker = '前置任务写入的文件';
  const idx = promptText.indexOf(marker);
  assert.notEqual(idx, -1, `Expected handoff files section in prompt:\n${promptText}`);
  const newline = promptText.indexOf('\n', idx);
  assert.notEqual(newline, -1, 'Expected newline after handoff files header');
  const rest = promptText.slice(newline + 1).trim();
  const end = rest.indexOf('\n\n');
  const jsonText = end >= 0 ? rest.slice(0, end) : rest;
  return JSON.parse(jsonText);
}

test('Scenario 1: A and B run in true parallel overlap, C starts only after both and reads SHA-256 verified handoffs', async (t) => {
  const dataDir = await makeTempDir('shift-s1-data-');
  const workspaceDir = await makeTempDir('shift-s1-ws-');
  const mock = await createMockModelServer({ models: ['mock-s1'] });
  const client = await createShiftClient({ dataDir });
  const autoApprover = await client.startAutoApprover();

  t.after(async () => {
    await autoApprover.close();
    await client.close();
    await mock.close();
    await rm(dataDir, { recursive: true, force: true });
    await rm(workspaceDir, { recursive: true, force: true });
  });

  const grantedWs = await client.grantWorkspace(workspaceDir);
  const conn = await client.addApiConnection({
    label: 'Mock S1',
    baseUrl: mock.baseUrl,
    model: 'mock-s1',
  });
  const catalog = await client.getJson(`/api/connections/${conn.id}/models`);
  assert.ok(catalog.models.some((m) => m.id === 'mock-s1'), 'GET /models catalog must discover mock-s1');

  const parent = await client.createSession({
    connectionId: conn.id,
    model: 'mock-s1',
    workspacePath: grantedWs,
    mode: 'ask',
  });

  const CONTENT_A = 'Artifact from Branch A v1\nline-a-2\n';
  const CONTENT_B = 'Artifact from Branch B v1\nline-b-2\n';
  const abBarrier = mock.createBarrier(2, { timeoutMs: 10000, holdAfterMs: 45 });
  const observedHandoffs = [];

  mock.when(
    (r) => r.lastUserText.startsWith('工作任务\nTASK_A_PAYLOAD'),
    async (r) => {
      if (r.toolResults.length === 0) {
        return {
          beforeHeaders: async () => {
            await abBarrier.arrive('A', r.signal);
          },
          toolCalls: [
            {
              name: 'write_file',
              arguments: { path: 'branch-a.txt', content: CONTENT_A, expectedHash: null },
            },
          ],
          usage: { prompt_tokens: 60, completion_tokens: 20, cost_usd: 0.001 },
        };
      }
      return {
        text: 'Branch A wrote branch-a.txt successfully.',
        usage: { prompt_tokens: 80, completion_tokens: 15, cost_usd: 0.002 },
      };
    },
  );

  mock.when(
    (r) => r.lastUserText.startsWith('工作任务\nTASK_B_PAYLOAD'),
    async (r) => {
      if (r.toolResults.length === 0) {
        return {
          beforeHeaders: async () => {
            await abBarrier.arrive('B', r.signal);
          },
          toolCalls: [
            {
              name: 'write_file',
              arguments: { path: 'branch-b.txt', content: CONTENT_B, expectedHash: null },
            },
          ],
          usage: { prompt_tokens: 65, completion_tokens: 22, cost_usd: 0.001 },
        };
      }
      return {
        text: 'Branch B wrote branch-b.txt successfully.',
        usage: { prompt_tokens: 85, completion_tokens: 18, cost_usd: 0.002 },
      };
    },
  );

  mock.when(
    (r) => r.lastUserText.startsWith('工作任务\nTASK_C_INTEGRATE'),
    async (r) => {
      if (r.toolResults.length === 0) {
        const files = parseHandoffFilesFromPrompt(r.lastUserText);
        const fileA = files.find((f) => f.path === 'branch-a.txt');
        const fileB = files.find((f) => f.path === 'branch-b.txt');
        assert.ok(fileA, 'C prompt must include branch-a.txt handoff entry');
        assert.ok(fileB, 'C prompt must include branch-b.txt handoff entry');
        return {
          toolCalls: [
            { id: 'call_read_a', name: 'read_handoff', arguments: { seq: fileA.seq, offset: 0 } },
            { id: 'call_read_b', name: 'read_handoff', arguments: { seq: fileB.seq, offset: 0 } },
          ],
          usage: { prompt_tokens: 100, completion_tokens: 25, cost_usd: 0.001 },
        };
      }
      if (r.toolResults.length === 2) {
        const resA = r.toolResults.find((tr) => tr.toolCallId === 'call_read_a')?.parsed;
        const resB = r.toolResults.find((tr) => tr.toolCallId === 'call_read_b')?.parsed;
        observedHandoffs.push(resA, resB);
        const merged = `MERGED:\n${resA.text}---\n${resB.text}`;
        return {
          toolCalls: [
            {
              id: 'call_write_c',
              name: 'write_file',
              arguments: { path: 'final-c.txt', content: merged, expectedHash: null },
            },
          ],
          usage: { prompt_tokens: 120, completion_tokens: 30, cost_usd: 0.001 },
        };
      }
      return {
        text: 'Branch C verified both handoffs and delivered final-c.txt.',
        usage: { prompt_tokens: 130, completion_tokens: 20, cost_usd: 0.002 },
      };
    },
  );

  const teamId = randomUUID();
  await client.postJson('/api/teams', {
    id: teamId,
    goal: 'Run A and B in parallel then merge in C',
    parentSessionId: parent.id,
    planner: null,
    workers: [
      { id: 'wa', name: 'Worker A', skillId: null, connectionId: conn.id, model: 'mock-s1' },
      { id: 'wb', name: 'Worker B', skillId: null, connectionId: conn.id, model: 'mock-s1' },
      { id: 'wc', name: 'Worker C', skillId: null, connectionId: conn.id, model: 'mock-s1' },
    ],
    workspacePath: grantedWs,
    mode: 'ask',
    tasks: [
      { id: 'A', workerId: 'wa', title: 'Branch A', access: 'write', instruction: 'TASK_A_PAYLOAD', dependsOn: [] },
      { id: 'B', workerId: 'wb', title: 'Branch B', access: 'write', instruction: 'TASK_B_PAYLOAD', dependsOn: [] },
      {
        id: 'C',
        workerId: 'wc',
        title: 'Branch C',
        access: 'write',
        instruction: 'TASK_C_INTEGRATE',
        dependsOn: ['A', 'B'],
      },
    ],
  });

  const finished = await client.waitForTeamStatus(teamId, ['completed', 'failed'], 15000);
  assert.equal(finished.status, 'completed', `Expected completed team, got: ${JSON.stringify(finished.tasks)}`);

  // Prove wall-clock overlap between A and B.
  const reqsA = mock.requests.filter((r) => r.lastUserText.startsWith('工作任务\nTASK_A_PAYLOAD'));
  const reqsB = mock.requests.filter((r) => r.lastUserText.startsWith('工作任务\nTASK_B_PAYLOAD'));
  const reqsC = mock.requests.filter((r) => r.lastUserText.startsWith('工作任务\nTASK_C_INTEGRATE'));
  assert.ok(reqsA.length >= 2 && reqsB.length >= 2 && reqsC.length >= 3);

  const startA = reqsA[0].startedAt;
  const endA = reqsA[0].endedAt;
  const startB = reqsB[0].startedAt;
  const endB = reqsB[0].endedAt;
  assert.ok(
    Math.max(startA, startB) < Math.min(endA, endB),
    `Expected A [${startA}, ${endA}] and B [${startB}, ${endB}] to overlap in wall-clock time`,
  );

  // Shift execution receipt must report peak concurrency >= 2 and aggregated reportedUsd.
  assert.ok(finished.execution, 'Completed team must include execution metrics');
  assert.ok(
    finished.execution.peak >= 2,
    `Expected execution.peak >= 2, got ${finished.execution.peak}`,
  );
  assert.equal(finished.execution.priced, 3, 'All 3 attempts with cost_usd must be counted in execution.priced');
  assert.ok(finished.execution.usd > 0, `Expected positive execution.usd, got ${finished.execution.usd}`);

  // C must strictly start after both A and B finished.
  const finalEndA = reqsA.at(-1).endedAt;
  const finalEndB = reqsB.at(-1).endedAt;
  assert.ok(
    reqsC[0].startedAt >= Math.max(finalEndA, finalEndB),
    `Expected C start (${reqsC[0].startedAt}) >= max(endA=${finalEndA}, endB=${finalEndB})`,
  );

  // Verify C read exact SHA-256 verified handoffs from A and B.
  assert.equal(observedHandoffs.length, 2);
  assert.equal(observedHandoffs[0].path, 'branch-a.txt');
  assert.equal(observedHandoffs[0].sha256, sha256(CONTENT_A));
  assert.equal(observedHandoffs[0].text, CONTENT_A);
  assert.equal(observedHandoffs[1].path, 'branch-b.txt');
  assert.equal(observedHandoffs[1].sha256, sha256(CONTENT_B));
  assert.equal(observedHandoffs[1].text, CONTENT_B);

  // Verify final file on disk and parent session notice.
  const mergedDisk = await readFile(path.join(grantedWs, 'final-c.txt'), 'utf8');
  assert.equal(mergedDisk, `MERGED:\n${CONTENT_A}---\n${CONTENT_B}`);

  const parentDetail = await client.getJson(`/api/sessions/${parent.id}`);
  const finalNotice = parentDetail.events
    .filter((e) => e.kind === 'team.notice' && e.data.phase === 'completed')
    .at(-1);
  assert.ok(finalNotice, 'Parent session must receive completed team.notice');
  assert.equal(finalNotice.data.done, 3);
  assert.equal(finalNotice.data.total, 3);
  assert.ok(
    finalNotice.data.files?.some((f) => f.path === 'final-c.txt'),
    'Completed team.notice must list final-c.txt deliverable',
  );
});

test('Scenario 2: Shared plain directory concurrent write protection vs Git isolated worktree diffs & review', async (t) => {
  await t.test('2a: shared plain workspace serializes conflicting concurrent writes without corrupting file', async (st) => {
    // Directly verify withMutation guarantees strict serialization on overlapping paths.
    const intervals = [];
    const ac = new AbortController();
    const targetPath = path.join(os.tmpdir(), 'shift-mutex-check', 'file.txt');
    await Promise.all([
      withMutation(targetPath, ac.signal, async () => {
        const s = Date.now();
        await sleep(30);
        intervals.push({ label: 'm1', start: s, end: Date.now() });
      }),
      withMutation(targetPath, ac.signal, async () => {
        const s = Date.now();
        await sleep(30);
        intervals.push({ label: 'm2', start: s, end: Date.now() });
      }),
    ]);
    assert.equal(intervals.length, 2);
    assert.ok(
      intervals[0].end <= intervals[1].start,
      `Expected withMutation to serialize overlapping writes: ${JSON.stringify(intervals)}`,
    );

    const dataDir = await makeTempDir('shift-s2a-data-');
    const plainDir = await makeTempDir('shift-s2a-plain-');
    const mock = await createMockModelServer({ models: ['mock-s2a'] });
    const client = await createShiftClient({ dataDir });
    const autoApprover = await client.startAutoApprover();

    st.after(async () => {
      await autoApprover.close();
      await client.close();
      await mock.close();
      await rm(dataDir, { recursive: true, force: true });
      await rm(plainDir, { recursive: true, force: true });
    });

    const INITIAL = 'INITIAL_SHARED_V0\n';
    const PAYLOAD_A = 'WRITER_A_CLEAN_LINE\n'.repeat(40);
    const PAYLOAD_B = 'WRITER_B_CLEAN_LINE\n'.repeat(40);
    await writeFile(path.join(plainDir, 'shared.txt'), INITIAL, 'utf8');

    const grantedDir = await client.grantWorkspace(plainDir);
    const conn = await client.addApiConnection({
      label: 'Mock S2A',
      baseUrl: mock.baseUrl,
      model: 'mock-s2a',
    });
    const parent = await client.createSession({
      connectionId: conn.id,
      model: 'mock-s2a',
      workspacePath: grantedDir,
      mode: 'ask',
    });

    const readBarrier = mock.createBarrier(2, { timeoutMs: 10000, holdAfterMs: 20 });
    const writeBarrier = mock.createBarrier(2, { timeoutMs: 10000, holdAfterMs: 20 });
    const writeOutcomes = [];

    for (const [marker, payload] of [
      ['SHARED_WRITER_A', PAYLOAD_A],
      ['SHARED_WRITER_B', PAYLOAD_B],
    ]) {
      mock.when(
        (r) => r.lastUserText.includes(marker),
        async (r) => {
          if (r.toolResults.length === 0) {
            return {
              beforeHeaders: async () => {
                await readBarrier.arrive(marker, r.signal);
              },
              toolCalls: [{ id: 'read_1', name: 'read_file', arguments: { path: 'shared.txt' } }],
            };
          }
          if (r.toolResults.length === 1) {
            const readRes = r.toolResults[0].parsed;
            return {
              beforeHeaders: async () => {
                await writeBarrier.arrive(marker, r.signal);
              },
              toolCalls: [
                {
                  id: 'write_1',
                  name: 'write_file',
                  arguments: { path: 'shared.txt', content: payload, expectedHash: readRes.sha256 },
                },
              ],
            };
          }
          const writeRes = r.toolResults[1].parsed;
          writeOutcomes.push({ marker, writeRes });
          return {
            text: writeRes?.error
              ? `${marker} detected conflict: ${writeRes.error}`
              : `${marker} wrote shared.txt cleanly.`,
          };
        },
      );
    }

    const teamId = randomUUID();
    await client.postJson('/api/teams', {
      id: teamId,
      goal: 'Two branches concurrently update shared.txt',
      parentSessionId: parent.id,
      planner: null,
      workers: [
        { id: 'wa', name: 'Writer A', skillId: null, connectionId: conn.id, model: 'mock-s2a' },
        { id: 'wb', name: 'Writer B', skillId: null, connectionId: conn.id, model: 'mock-s2a' },
      ],
      workspacePath: grantedDir,
      mode: 'ask',
      tasks: [
        { id: 'wa', workerId: 'wa', access: 'write', instruction: 'SHARED_WRITER_A', dependsOn: [] },
        { id: 'wb', workerId: 'wb', access: 'write', instruction: 'SHARED_WRITER_B', dependsOn: [] },
      ],
    });

    const finished = await client.waitForTeamStatus(teamId, ['completed', 'failed'], 15000);
    assert.equal(finished.status, 'completed');
    assert.equal(writeOutcomes.length, 2);

    const winners = writeOutcomes.filter((o) => o.writeRes && !o.writeRes.error && o.writeRes.sha256);
    const rejected = writeOutcomes.filter((o) => o.writeRes && typeof o.writeRes.error === 'string');
    assert.equal(winners.length, 1, `Expected exactly 1 winning write, got: ${JSON.stringify(writeOutcomes)}`);
    assert.equal(rejected.length, 1, `Expected 1 conflict-protected rejection, got: ${JSON.stringify(writeOutcomes)}`);
    assert.match(rejected[0].writeRes.error, /已改变|已经改变/);

    const finalContent = await readFile(path.join(grantedDir, 'shared.txt'), 'utf8');
    const expectedWinnerPayload = winners[0].marker === 'SHARED_WRITER_A' ? PAYLOAD_A : PAYLOAD_B;
    assert.equal(finalContent, expectedWinnerPayload, 'File on disk must match exact winning payload without corruption');
  });

  await t.test('2b: Git repo isolated worktrees produce independent real diffs and baseline-verified reviews', async (st) => {
    const dataDir = await makeTempDir('shift-s2b-data-');
    const repoDir = await makeTempDir('shift-s2b-repo-');
    await initGitRepo(repoDir);

    const mock = await createMockModelServer({ models: ['mock-s2b'] });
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
      label: 'Mock S2B',
      baseUrl: mock.baseUrl,
      model: 'mock-s2b',
    });

    const isoBarrier = mock.createBarrier(2, { timeoutMs: 10000, holdAfterMs: 40 });
    mock.when(
      (r) => r.lastUserText.includes('ISO_BRANCH_A'),
      async (r) => {
        if (r.toolResults.length === 0) {
          return {
            beforeHeaders: async () => {
              await isoBarrier.arrive('isoA', r.signal);
            },
            toolCalls: [
              {
                name: 'write_file',
                arguments: { path: 'feature-a.txt', content: 'isolated branch A\n', expectedHash: null },
              },
            ],
          };
        }
        return { text: 'Isolated branch A done.' };
      },
    );
    mock.when(
      (r) => r.lastUserText.includes('ISO_BRANCH_B'),
      async (r) => {
        if (r.toolResults.length === 0) {
          return {
            beforeHeaders: async () => {
              await isoBarrier.arrive('isoB', r.signal);
            },
            toolCalls: [
              {
                name: 'write_file',
                arguments: { path: 'feature-b.txt', content: 'isolated branch B\n', expectedHash: null },
              },
            ],
          };
        }
        return { text: 'Isolated branch B done.' };
      },
    );

    const teamId = randomUUID();
    await client.postJson('/api/teams', {
      id: teamId,
      goal: 'Parallel isolated Git worktree edits',
      planner: null,
      workers: [
        { id: 'wa', name: 'Iso A', skillId: null, connectionId: conn.id, model: 'mock-s2b' },
        { id: 'wb', name: 'Iso B', skillId: null, connectionId: conn.id, model: 'mock-s2b' },
      ],
      workspacePath: grantedRepo,
      mode: 'isolated',
      tasks: [
        { id: 'isoA', workerId: 'wa', access: 'write', instruction: 'ISO_BRANCH_A', dependsOn: [] },
        { id: 'isoB', workerId: 'wb', access: 'write', instruction: 'ISO_BRANCH_B', dependsOn: [] },
      ],
    });

    const finished = await client.waitForTeamStatus(teamId, ['completed', 'failed'], 15000);
    assert.equal(finished.status, 'completed');
    assert.ok(finished.execution.peak >= 2, `Expected peak >= 2 in isolated worktrees, got ${finished.execution.peak}`);

    // Main repo must remain completely clean before any patch is applied.
    const mainStatusBefore = (
      await git(grantedRepo, ['status', '--porcelain', '--untracked-files=all'])
    ).trim();
    assert.equal(mainStatusBefore, '', 'Original repo working tree must stay clean while edits live in worktrees');

    const sessionA = finished.tasks.find((t) => t.id === 'isoA').attempts.at(-1).sessionId;
    const sessionB = finished.tasks.find((t) => t.id === 'isoB').attempts.at(-1).sessionId;

    for (const id of [sessionA, sessionB]) {
      assert.match(await readFile(path.join(dataDir, 'worktrees', id, '.git'), 'utf8'), /^gitdir: /);
    }
    const diffA = await client.getJson(`/api/sessions/${sessionA}/diff`);
    const diffB = await client.getJson(`/api/sessions/${sessionB}/diff`);
    assert.equal(diffA.isGit, true);
    assert.deepEqual(diffA.files, [{ path: 'feature-a.txt', status: 'A' }]);
    assert.match(diffA.patch, /\+isolated branch A/);

    assert.equal(diffB.isGit, true);
    assert.deepEqual(diffB.files, [{ path: 'feature-b.txt', status: 'A' }]);
    assert.match(diffB.patch, /\+isolated branch B/);
    assert.notEqual(diffA.baseline, diffB.baseline);

    // Baseline-bound review & change preview work; stale baseline is rejected.
    const previewA = await client.getJson(
      `/api/sessions/${sessionA}/changes/preview?path=feature-a.txt&baseline=${encodeURIComponent(diffA.baseline)}`,
    );
    assert.equal(previewA.text, 'isolated branch A\n');

    const reviewOk = await client.post(`/api/sessions/${sessionA}/review`, {
      path: 'feature-a.txt',
      baseline: diffA.baseline,
    });
    assert.equal(reviewOk.status, 200);

    const staleReview = await client.post(`/api/sessions/${sessionA}/review`, {
      path: 'feature-a.txt',
      baseline: 'deadbeef:deadbeef',
    });
    assert.equal(staleReview.status, 409);
    assert.equal(staleReview.error.code, 'stale_review');

    // Applying Branch A lands feature-a.txt in the original repo.
    const applyA = await client.postJson(`/api/sessions/${sessionA}/apply`, { baseline: diffA.baseline });
    assert.equal(applyA.applied, true);
    assert.equal(await readFile(path.join(grantedRepo, 'feature-a.txt'), 'utf8'), 'isolated branch A\n');
  });
});

test('Scenario 3: Dynamic delegate_tasks append, replay dedup, clean cancel, and restart recovery without re-billing', async (t) => {
  await t.test('3a: delegate_tasks dynamic second batch append and identical payload replay deduplication', async (st) => {
    const dataDir = await makeTempDir('shift-s3a-data-');
    const workspaceDir = await makeTempDir('shift-s3a-ws-');
    const mock = await createMockModelServer({ models: ['mock-s3a'] });
    const client = await createShiftClient({ dataDir });
    const autoApprover = await client.startAutoApprover();

    st.after(async () => {
      await autoApprover.close();
      await client.close();
      await mock.close();
      await rm(dataDir, { recursive: true, force: true });
      await rm(workspaceDir, { recursive: true, force: true });
    });

    const grantedWs = await client.grantWorkspace(workspaceDir);
    const conn = await client.addApiConnection({
      label: 'Mock S3A',
      baseUrl: mock.baseUrl,
      model: 'mock-s3a',
    });
    const parent = await client.createSession({
      connectionId: conn.id,
      model: 'mock-s3a',
      workspacePath: grantedWs,
      mode: 'ask',
    });

    const batch1Args = {
      background: false,
      tasks: [
        {
          id: 'step1',
          title: 'Step 1',
          access: 'write',
          instruction: 'CHILD_STEP_1_WORK',
          dependsOn: [],
        },
      ],
    };
    const batch2Args = {
      background: true,
      tasks: [
        {
          id: 'step2',
          title: 'Step 2',
          access: 'write',
          instruction: 'CHILD_STEP_2_WORK',
          dependsOn: ['step1'],
        },
      ],
    };

    let parentRound = 0;
    const parentToolOutputs = [];

    mock.when(
      (r) => r.lastUserText === 'PARENT_DYNAMIC_DELEGATE',
      async (r) => {
        parentRound++;
        if (parentRound === 1) {
          return {
            toolCalls: [{ id: 'del_1', name: 'delegate_tasks', arguments: batch1Args }],
          };
        }
        if (parentRound === 2) {
          parentToolOutputs.push(r.toolResults.at(-1)?.parsed);
          // Replay the exact same Batch 1 payload to verify deduplication.
          return {
            toolCalls: [{ id: 'del_1_replay', name: 'delegate_tasks', arguments: batch1Args }],
          };
        }
        if (parentRound === 3) {
          parentToolOutputs.push(r.toolResults.at(-1)?.parsed);
          // Append a new Batch 2 task depending on step1 in background mode.
          return {
            toolCalls: [{ id: 'del_2', name: 'delegate_tasks', arguments: batch2Args }],
          };
        }
        if (parentRound === 4) {
          const bgOut = r.toolResults.at(-1)?.parsed;
          parentToolOutputs.push(bgOut);
          return {
            toolCalls: [{ id: 'collect_1', name: 'collect_results', arguments: { runId: bgOut.runId } }],
          };
        }
        parentToolOutputs.push(r.toolResults.at(-1)?.parsed);
        return { text: 'Parent completed dynamic two-batch delegation cleanly.' };
      },
    );

    mock.when(
      (r) => r.lastUserText.startsWith('工作任务\nCHILD_STEP_1_WORK'),
      async (r) => {
        if (r.toolResults.length === 0) {
          return {
            toolCalls: [
              {
                name: 'write_file',
                arguments: { path: 'step1.txt', content: 'from step 1\n', expectedHash: null },
              },
            ],
          };
        }
        return { text: 'Step 1 complete.' };
      },
    );

    mock.when(
      (r) => r.lastUserText.startsWith('工作任务\nCHILD_STEP_2_WORK'),
      async (r) => {
        if (r.toolResults.length === 0) {
          return {
            toolCalls: [
              {
                name: 'write_file',
                arguments: { path: 'step2.txt', content: 'from step 2\n', expectedHash: null },
              },
            ],
          };
        }
        return { text: 'Step 2 complete.' };
      },
    );

    const { turnId } = await client.sendMessage(parent.id, 'PARENT_DYNAMIC_DELEGATE');
    const doneParent = await client.waitForSessionStatus(parent.id, ['completed', 'failed'], 15000);
    assert.equal(doneParent.session.status, 'completed');

    assert.equal(parentToolOutputs.length, 4);
    assert.equal(parentToolOutputs[0].dispatched, 1);
    assert.equal(parentToolOutputs[1].dispatched, 1, 'Replaying identical payload must not duplicate tasks');
    assert.equal(parentToolOutputs[2].dispatched, 2, 'Appending new batch must add step2 to the same run');
    assert.equal(parentToolOutputs[3].dispatched, 2, 'collect_results must return receipts for both tasks');
    assert.equal(parentToolOutputs[3].tasks.length, 2);

    const step1InitialRequests = mock.requests.filter(
      (r) => r.lastUserText.startsWith('工作任务\nCHILD_STEP_1_WORK') && r.toolResults.length === 0,
    );
    assert.equal(step1InitialRequests.length, 1, 'step1 must be executed only once (deduped on replay)');

    const team = await client.getJson(`/api/teams/${turnId}`);
    assert.equal(team.status, 'completed');
    assert.deepEqual(
      team.tasks.map((task) => [task.id, task.status, task.attempts.length]),
      [
        ['step1', 'completed', 1],
        ['step2', 'completed', 1],
      ],
    );
  });

  await t.test('3b: cancelling a running team cleanly stops running and queued child tasks', async (st) => {
    const dataDir = await makeTempDir('shift-s3b-data-');
    const workspaceDir = await makeTempDir('shift-s3b-ws-');
    const mock = await createMockModelServer({ models: ['mock-s3b'] });
    const client = await createShiftClient({ dataDir });
    const autoApprover = await client.startAutoApprover();
    const hangGate = createGate();

    st.after(async () => {
      hangGate.release();
      await autoApprover.close();
      await client.close();
      await mock.close();
      await rm(dataDir, { recursive: true, force: true });
      await rm(workspaceDir, { recursive: true, force: true });
    });

    const grantedWs = await client.grantWorkspace(workspaceDir);
    const conn = await client.addApiConnection({
      label: 'Mock S3B',
      baseUrl: mock.baseUrl,
      model: 'mock-s3b',
    });
    const parent = await client.createSession({
      connectionId: conn.id,
      model: 'mock-s3b',
      workspacePath: grantedWs,
      mode: 'ask',
    });

    mock.when(
      (r) => r.lastUserText.includes('CANCEL_FAST_TASK'),
      async (r) => {
        if (r.toolResults.length === 0) {
          return {
            toolCalls: [
              {
                name: 'write_file',
                arguments: { path: 'fast.txt', content: 'fast deliverable\n', expectedHash: null },
              },
            ],
          };
        }
        return { text: 'Fast task finished.' };
      },
    );
    mock.when(
      (r) => r.lastUserText.includes('CANCEL_SLOW_TASK'),
      async (r) => ({
        chunks: ['Working slowly...'],
        afterFirstChunk: async () => {
          await hangGate.wait(r.signal);
        },
      }),
    );
    mock.when(
      (r) => r.lastUserText.includes('CANCEL_DOWNSTREAM_TASK'),
      async () => ({ text: 'Should never run.' }),
    );

    const teamId = randomUUID();
    await client.postJson('/api/teams', {
      id: teamId,
      goal: 'Cancel in-flight parallel run',
      parentSessionId: parent.id,
      planner: null,
      workers: [
        { id: 'w1', name: 'Fast', skillId: null, connectionId: conn.id, model: 'mock-s3b' },
        { id: 'w2', name: 'Slow', skillId: null, connectionId: conn.id, model: 'mock-s3b' },
        { id: 'w3', name: 'Downstream', skillId: null, connectionId: conn.id, model: 'mock-s3b' },
      ],
      workspacePath: grantedWs,
      mode: 'ask',
      tasks: [
        { id: 'fast', workerId: 'w1', access: 'write', instruction: 'CANCEL_FAST_TASK', dependsOn: [] },
        { id: 'slow', workerId: 'w2', access: 'read', instruction: 'CANCEL_SLOW_TASK', dependsOn: [] },
        { id: 'downstream', workerId: 'w3', access: 'read', instruction: 'CANCEL_DOWNSTREAM_TASK', dependsOn: ['slow'] },
      ],
    });

    await client.waitUntil(
      async () => {
        const team = await client.getJson(`/api/teams/${teamId}`);
        const fastDone = team.tasks.find((task) => task.id === 'fast')?.status === 'completed';
        const slowReq = mock.requests.some((r) => r.lastUserText.includes('CANCEL_SLOW_TASK'));
        return fastDone && slowReq;
      },
      { timeoutMs: 10000, label: 'fast completed and slow in-flight' },
    );

    const stopReqId = randomUUID();
    await client.postJson(`/api/teams/${teamId}`, { action: 'stop', requestId: stopReqId });

    // Idempotent replay of stop command succeeds; conflicting command with same requestId returns 409 team_conflict.
    const replay = await client.post(`/api/teams/${teamId}`, { action: 'stop', requestId: stopReqId });
    assert.equal(replay.status, 200);
    const conflict = await client.post(`/api/teams/${teamId}`, { action: 'resume', requestId: stopReqId });
    assert.equal(conflict.status, 409);
    assert.equal(conflict.error.code, 'team_conflict');

    const cancelledTeam = await client.waitUntil(
      async () => {
        const team = await client.getJson(`/api/teams/${teamId}`);
        const slow = team.tasks.find((task) => task.id === 'slow');
        return team.status === 'cancelled' && slow.status === 'cancelled' ? team : null;
      },
      { timeoutMs: 10000, label: 'team and slow child cancelled' },
    );

    const slowReq = mock.requests.find((r) => r.lastUserText.includes('CANCEL_SLOW_TASK'));
    assert.equal(slowReq.aborted, true, 'Cancelled child HTTP stream must be aborted');
    assert.equal(cancelledTeam.tasks.find((task) => task.id === 'fast').status, 'completed');
    assert.equal(cancelledTeam.tasks.find((task) => task.id === 'downstream').status, 'cancelled');
    assert.equal(cancelledTeam.tasks.find((task) => task.id === 'downstream').attempts.length, 0);
    assert.equal(
      mock.requests.filter((r) => r.lastUserText.includes('CANCEL_DOWNSTREAM_TASK')).length,
      0,
      'Queued downstream task must never send a model request after cancel',
    );
  });

  await t.test('3c: restart with same dataDir distinguishes completed vs interrupted, preserves artifacts, and sends zero auto-billed requests', async (st) => {
    const dataDir = await makeTempDir('shift-s3c-data-');
    const workspaceDir = await makeTempDir('shift-s3c-ws-');
    const mock = await createMockModelServer({ models: ['mock-s3c'] });
    const inflightGate = createGate();
    const inflightStarted = createGate();
    let client1 = await createShiftClient({ dataDir });
    let autoApprover1 = await client1.startAutoApprover();
    let client2 = null;

    st.after(async () => {
      inflightGate.release();
      if (autoApprover1) await autoApprover1.close();
      if (client1) await client1.close();
      if (client2) await client2.close();
      await mock.close();
      await rm(dataDir, { recursive: true, force: true });
      await rm(workspaceDir, { recursive: true, force: true });
    });

    const grantedWs = await client1.grantWorkspace(workspaceDir);
    const conn = await client1.addApiConnection({
      label: 'Mock S3C',
      baseUrl: mock.baseUrl,
      model: 'mock-s3c',
    });
    const parent = await client1.createSession({
      connectionId: conn.id,
      model: 'mock-s3c',
      workspacePath: grantedWs,
      mode: 'ask',
    });

    const DONE_CONTENT = 'Persisted artifact before restart\n';
    mock.when(
      (r) => r.lastUserText.includes('RESTART_DONE_TASK'),
      async (r) => {
        if (r.toolResults.length === 0) {
          return {
            toolCalls: [
              {
                name: 'write_file',
                arguments: { path: 'persisted.txt', content: DONE_CONTENT, expectedHash: null },
              },
            ],
          };
        }
        return { text: 'Completed before restart.' };
      },
    );
    mock.when(
      (r) => r.lastUserText.includes('RESTART_INFLIGHT_TASK'),
      async (r) => ({
        chunks: ['Partial streaming before shutdown...'],
        afterFirstChunk: async () => {
          inflightStarted.release();
          await inflightGate.wait(r.signal);
        },
      }),
    );

    const teamId = randomUUID();
    await client1.postJson('/api/teams', {
      id: teamId,
      goal: 'Survive restart cleanly',
      parentSessionId: parent.id,
      planner: null,
      workers: [
        { id: 'w1', name: 'Done', skillId: null, connectionId: conn.id, model: 'mock-s3c' },
        { id: 'w2', name: 'Inflight', skillId: null, connectionId: conn.id, model: 'mock-s3c' },
        { id: 'w3', name: 'Queued', skillId: null, connectionId: conn.id, model: 'mock-s3c' },
      ],
      workspacePath: grantedWs,
      mode: 'ask',
      tasks: [
        { id: 'doneTask', workerId: 'w1', access: 'write', instruction: 'RESTART_DONE_TASK', dependsOn: [] },
        { id: 'inflightTask', workerId: 'w2', access: 'read', instruction: 'RESTART_INFLIGHT_TASK', dependsOn: [] },
        { id: 'queuedTask', workerId: 'w3', access: 'read', instruction: 'RESTART_QUEUED_TASK', dependsOn: ['inflightTask'] },
      ],
    });

    await inflightStarted.promise;
    await client1.waitUntil(
      async () => {
        const team = await client1.getJson(`/api/teams/${teamId}`);
        return team.tasks.find((task) => task.id === 'doneTask')?.status === 'completed';
      },
      { timeoutMs: 10000, label: 'doneTask completed before restart' },
    );
    await sleep(30);

    const requestsBeforeShutdown = mock.requests.length;

    // Close Shift while inflightTask is still running.
    await autoApprover1.close();
    autoApprover1 = null;
    await client1.close();
    client1 = null;

    // Restart Shift on the exact same dataDir.
    client2 = await createShiftClient({ dataDir });
    await sleep(250);

    assert.equal(
      mock.requests.length,
      requestsBeforeShutdown,
      'Restart must NOT automatically dispatch any new model/billing requests',
    );

    const recoveredTeam = await client2.getJson(`/api/teams/${teamId}`);
    assert.equal(recoveredTeam.status, 'paused', 'Interrupted team run must recover into paused state');
    assert.equal(recoveredTeam.parentSessionId, parent.id);

    const doneTask = recoveredTeam.tasks.find((task) => task.id === 'doneTask');
    const inflightTask = recoveredTeam.tasks.find((task) => task.id === 'inflightTask');
    const queuedTask = recoveredTeam.tasks.find((task) => task.id === 'queuedTask');

    assert.equal(doneTask.status, 'completed');
    assert.equal(inflightTask.status, 'interrupted');
    assert.equal(queuedTask.status, 'queued');

    // Prior deliverable from doneTask must still be readable via artifact preview endpoint.
    const doneAttempt = doneTask.attempts.at(-1);
    assert.ok(doneAttempt.artifacts?.length === 1);
    const art = doneAttempt.artifacts[0];
    const preview = await client2.getJson(
      `/api/sessions/${doneAttempt.sessionId}/artifacts/${art.seq}/preview`,
    );
    assert.equal(preview.path, 'persisted.txt');
    assert.equal(preview.text, DONE_CONTENT);
    assert.equal(preview.sha256, sha256(DONE_CONTENT));
  });
});

test('Scenario 4: Switch sessions during parallel run with branch A approval and branch B failure keeps timelines isolated', async (t) => {
  const dataDir = await makeTempDir('shift-s4-data-');
  const workspaceDir = await makeTempDir('shift-s4-ws-');
  const mock = await createMockModelServer({ models: ['mock-s4'] });
  const client = await createShiftClient({ dataDir });

  t.after(async () => {
    await client.close();
    await mock.close();
    await rm(dataDir, { recursive: true, force: true });
    await rm(workspaceDir, { recursive: true, force: true });
  });

  const grantedWs = await client.grantWorkspace(workspaceDir);
  const conn = await client.addApiConnection({
    label: 'Mock S4',
    baseUrl: mock.baseUrl,
    model: 'mock-s4',
  });
  const parent = await client.createSession({
    connectionId: conn.id,
    model: 'mock-s4',
    workspacePath: grantedWs,
    mode: 'ask',
  });
  const unrelated = await client.createSession({
    connectionId: conn.id,
    model: 'mock-s4',
    workspacePath: null,
    mode: 'ask',
  });

  const parentSub = client.subscribeSession(parent.id);
  const unrelatedSub = client.subscribeSession(unrelated.id);
  const activitySub = client.subscribeActivity();
  await Promise.all([parentSub.ready, unrelatedSub.ready, activitySub.ready]);

  mock.when(
    (r) => r.lastUserText.includes('S4_BRANCH_A'),
    async (r) => {
      if (r.toolResults.length === 0) {
        return {
          toolCalls: [
            {
              name: 'write_file',
              arguments: { path: 'partial-a.txt', content: 'partial delivery from A\n', expectedHash: null },
            },
          ],
        };
      }
      return { text: 'Branch A delivered partial-a.txt after manual approval.' };
    },
  );
  mock.when(
    (r) => r.lastUserText.includes('S4_BRANCH_B'),
    async () => ({
      status: 500,
      errorMessage: 'Simulated branch B upstream failure',
    }),
  );
  mock.when(
    (r) => r.lastUserText.includes('UNRELATED_PING'),
    async () => ({
      chunks: ['Unrelated ', 'session ', 'response.'],
    }),
  );

  const teamId = randomUUID();
  await client.postJson('/api/teams', {
    id: teamId,
    goal: 'Branch A needs approval while Branch B fails',
    parentSessionId: parent.id,
    planner: null,
    workers: [
      { id: 'wa', name: 'Branch A', skillId: null, connectionId: conn.id, model: 'mock-s4' },
      { id: 'wb', name: 'Branch B', skillId: null, connectionId: conn.id, model: 'mock-s4' },
    ],
    workspacePath: grantedWs,
    mode: 'ask',
    tasks: [
      { id: 'branchA', workerId: 'wa', title: 'Branch A', access: 'write', instruction: 'S4_BRANCH_A', dependsOn: [] },
      { id: 'branchB', workerId: 'wb', title: 'Branch B', access: 'read', instruction: 'S4_BRANCH_B', dependsOn: [] },
    ],
  });

  // Wait for approval notice for Branch A on parent session (and activity WS).
  const approvalNotice = await parentSub.waitFor(
    (ev) => ev.kind === 'team.notice' && ev.data?.phase === 'approval',
    10000,
  );
  assert.ok(approvalNotice.data.childSessionId, 'Approval notice must point to child session A');
  assert.ok(approvalNotice.data.approvalId, 'Approval notice must carry approvalId');

  // Also wait until Branch B has failed while Branch A is still awaiting approval.
  await client.waitUntil(
    async () => {
      const team = await client.getJson(`/api/teams/${teamId}`);
      const bFailed = team.tasks.find((task) => task.id === 'branchB')?.status === 'failed';
      const aAttention = team.attention?.branchA?.approval === true;
      return bFailed && aAttention ? team : null;
    },
    { timeoutMs: 10000, label: 'branchB failed while branchA awaits approval' },
  );

  // Switch to unrelated session while team is running & awaiting approval.
  await client.sendMessage(unrelated.id, 'UNRELATED_PING');
  const unrelatedDone = await client.waitForSessionStatus(unrelated.id, ['completed', 'failed'], 10000);
  assert.equal(unrelatedDone.session.status, 'completed');

  // Verify child session A is indeed awaiting approval, then approve it directly on child session A.
  const childSessionId = approvalNotice.data.childSessionId;
  const approvalId = approvalNotice.data.approvalId;
  const childBefore = await client.getJson(`/api/sessions/${childSessionId}`);
  assert.equal(childBefore.session.status, 'awaiting_approval');

  await client.approve(childSessionId, approvalId, true);

  // Wait for team to finish in 'failed' state (A succeeded, B failed).
  const finishedTeam = await client.waitForTeamStatus(teamId, ['failed', 'completed'], 15000);
  assert.equal(finishedTeam.status, 'failed');
  assert.equal(finishedTeam.tasks.find((task) => task.id === 'branchA').status, 'completed');
  assert.equal(finishedTeam.tasks.find((task) => task.id === 'branchB').status, 'failed');

  // Parent must receive team.approval.resolved and final team.notice with real failure status AND partial deliverable from A.
  const finalNotice = await parentSub.waitFor(
    (ev) => ev.kind === 'team.notice' && ev.data?.phase === 'failed',
    10000,
  );
  assert.equal(finalNotice.data.done, 1);
  assert.equal(finalNotice.data.total, 2);
  assert.match(finalNotice.data.detail || '', /500|Simulated branch B upstream failure/);
  assert.ok(
    finalNotice.data.files?.some((f) => f.path === 'partial-a.txt' && f.sessionId === childSessionId),
    `Final notice must include partial delivery file from branch A: ${JSON.stringify(finalNotice.data)}`,
  );

  const parentEvents = (await client.getJson(`/api/sessions/${parent.id}`)).events;
  assert.ok(
    parentEvents.some((e) => e.kind === 'team.approval.resolved' && e.data.approvalId === approvalId),
    'Parent session must record team.approval.resolved',
  );
  assert.equal(
    await readFile(path.join(grantedWs, 'partial-a.txt'), 'utf8'),
    'partial delivery from A\n',
  );

  // Unrelated session timeline must remain strictly isolated (zero team/approval/cross-session events).
  const unrelatedEvents = (await client.getJson(`/api/sessions/${unrelated.id}`)).events;
  assert.ok(
    unrelatedEvents.every((e) => e.sessionId === unrelated.id),
    'All events on unrelated session must belong to unrelated session',
  );
  assert.equal(
    unrelatedEvents.filter((e) => e.kind.startsWith('team.') || e.kind.startsWith('approval.')).length,
    0,
    'Unrelated session must have zero team or approval events',
  );
  assert.equal(
    unrelatedSub.events.filter((e) => e.sessionId && e.sessionId !== unrelated.id).length,
    0,
    'Unrelated WebSocket stream must never receive events from other sessions',
  );
});

test('Scenario 5: Single-file interactive HTML deliverable with preview, sandboxed CSP frame, session switch & restart persistence', async (t) => {
  const dataDir = await makeTempDir('shift-s5-data-');
  const mock = await createMockModelServer({ models: ['mock-s5'] });
  let client1 = await createShiftClient({ dataDir });
  let autoApprover = await client1.startAutoApprover();
  let client2 = null;

  t.after(async () => {
    if (autoApprover) await autoApprover.close();
    if (client1) await client1.close();
    if (client2) await client2.close();
    await mock.close();
    await rm(dataDir, { recursive: true, force: true });
  });

  const conn = await client1.addApiConnection({
    label: 'Mock S5',
    baseUrl: mock.baseUrl,
    model: 'mock-s5',
  });
  const parent = await client1.createSession({
    connectionId: conn.id,
    model: 'mock-s5',
    workspacePath: null,
    mode: 'ask',
  });
  const other = await client1.createSession({
    connectionId: conn.id,
    model: 'mock-s5',
    workspacePath: null,
    mode: 'ask',
  });

  const HTML_CONTENT = [
    '<!doctype html>',
    '<html lang="en">',
    '<head><meta charset="utf-8"><title>Interactive Widget</title><style>button{padding:8px}</style></head>',
    '<body>',
    '  <button id="counter" type="button">Clicks: 0</button>',
    '  <script>',
    '    let count = 0;',
    '    const btn = document.getElementById("counter");',
    '    btn.addEventListener("click", () => { count += 1; btn.textContent = "Clicks: " + count; });',
    '  </script>',
    '</body>',
    '</html>',
  ].join('\n');

  // Automatic coordinator delegates single HTML deliverable with finalArtifactTaskId.
  mock.when(
    (r) => r.lastUserText.includes('BUILD_INTERACTIVE_HTML_GOAL') && !r.lastUserText.includes('HTML_WORKER_BUILD'),
    async () => ({
      toolCalls: [
        {
          id: 'del_html',
          name: 'delegate_tasks',
          arguments: {
            background: false,
            singleTaskReason: 'Single self-contained HTML artifact requires one coherent file write',
            finalArtifactTaskId: 'html_widget',
            tasks: [
              {
                id: 'html_widget',
                title: 'Build interactive HTML widget',
                access: 'write',
                instruction: 'HTML_WORKER_BUILD: Write widget.html with interactive button and inline script.',
                dependsOn: [],
              },
            ],
          },
        },
      ],
    }),
  );

  mock.when(
    (r) => r.lastUserText.includes('HTML_WORKER_BUILD'),
    async (r) => {
      if (r.toolResults.length === 0) {
        return {
          toolCalls: [
            {
              id: 'write_html',
              name: 'write_file',
              arguments: { path: 'widget.html', content: HTML_CONTENT, expectedHash: null },
            },
          ],
        };
      }
      return { text: '已生成单文件交互页面 `widget.html`。' };
    },
  );

  mock.when(
    (r) => r.lastUserText.includes('OTHER_SESSION_CHECK'),
    async () => ({ text: 'Other session ok.' }),
  );

  const teamId = randomUUID();
  await client1.postJson('/api/teams', {
    id: teamId,
    automatic: true,
    goal: 'BUILD_INTERACTIVE_HTML_GOAL',
    parentSessionId: parent.id,
    selection: { connectionId: conn.id, model: 'mock-s5' },
    mode: 'ask',
    workspacePath: null,
  });

  const finishedTeam = await client1.waitForTeamStatus(teamId, ['completed', 'failed'], 15000);
  assert.equal(finishedTeam.status, 'completed');

  const parentDetail = await client1.getJson(`/api/sessions/${parent.id}`);
  const notice = parentDetail.events
    .filter((e) => e.kind === 'team.notice' && e.data.phase === 'completed')
    .at(-1);
  assert.ok(notice, 'Parent conversation must receive completed team.notice');
  const htmlFileReceipt = notice.data.files?.find((f) => f.path === 'widget.html');
  assert.ok(htmlFileReceipt, `Parent team.notice must contain widget.html file receipt: ${JSON.stringify(notice.data)}`);

  const assistantDelivery = parentDetail.events
    .filter((e) => e.kind === 'assistant.message' && e.data.teamRunId === teamId)
    .at(-1);
  assert.ok(assistantDelivery, 'Parent conversation must receive assistant.message for deliverable');
  assert.equal(assistantDelivery.data.deliverySessionId, htmlFileReceipt.sessionId);

  // Verify artifact preview returns exact SHA-256 verified HTML containing button & inline script.
  const preview = await client1.getJson(
    `/api/sessions/${htmlFileReceipt.sessionId}/artifacts/${htmlFileReceipt.seq}/preview`,
  );
  assert.equal(preview.path, 'widget.html');
  assert.equal(preview.sha256, sha256(HTML_CONTENT));
  assert.equal(preview.text, HTML_CONTENT);
  assert.match(preview.text, /<button\b/);
  assert.match(preview.text, /<script>[\s\S]*addEventListener\("click"/);

  // Verify file-references resolution from parent conversation forwards cleanly to child receipt.
  const refs = await client1.postJson(`/api/sessions/${parent.id}/file-references`, {
    turnId: teamId,
    seq: assistantDelivery.seq,
    paths: ['widget.html'],
  });
  assert.equal(refs.sessionId, htmlFileReceipt.sessionId);
  assert.ok(refs.files.some((f) => f.path === 'widget.html' && f.produced === true && f.receipt === htmlFileReceipt.seq));

  // Verify /preview/frame returns strict sandbox CSP.
  const frameRes = await client1.get('/preview/frame');
  assert.equal(frameRes.status, 200);
  assert.match(frameRes.headers.get('content-type') || '', /text\/html/);
  const csp = frameRes.headers.get('content-security-policy') || '';
  assert.match(csp, /sandbox allow-scripts/);
  assert.match(csp, /default-src 'none'/);
  assert.match(csp, /script-src 'unsafe-inline'/);
  assert.match(csp, /connect-src 'none'/);
  assert.match(csp, /frame-src 'none'/);
  assert.match(csp, /form-action 'none'/);
  assert.match(csp, /frame-ancestors 'self'/);
  assert.match(frameRes.text, /shift:preview-ready/);
  assert.match(frameRes.text, /document\.write\(e\.data\.html\)/);

  // Switch to another session, complete a turn there, then restart the Shift service on the same dataDir.
  await client1.sendMessage(other.id, 'OTHER_SESSION_CHECK');
  await client1.waitForSessionStatus(other.id, 'completed', 10000);

  await autoApprover.close();
  autoApprover = null;
  await client1.close();
  client1 = null;

  client2 = await createShiftClient({ dataDir });

  // After switching back and restarting, original HTML deliverable is still verifiable, previewable, and openable.
  const reloadedParent = await client2.getJson(`/api/sessions/${parent.id}`);
  const reloadedNotice = reloadedParent.events
    .filter((e) => e.kind === 'team.notice' && e.data.phase === 'completed')
    .at(-1);
  const reloadedReceipt = reloadedNotice?.data.files?.find((f) => f.path === 'widget.html');
  assert.ok(reloadedReceipt);

  const previewAfterRestart = await client2.getJson(
    `/api/sessions/${reloadedReceipt.sessionId}/artifacts/${reloadedReceipt.seq}/preview`,
  );
  assert.equal(previewAfterRestart.text, HTML_CONTENT);
  assert.equal(previewAfterRestart.sha256, sha256(HTML_CONTENT));

  const openRes = await client2.postJson(
    `/api/sessions/${reloadedReceipt.sessionId}/artifacts/${reloadedReceipt.seq}/open`,
    {},
  );
  assert.equal(openRes.opened, true);
  assert.equal(client2.openedDocuments.length, 1);
  assert.ok(client2.openedDocuments[0].endsWith('widget.html'));
});
