import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, readdir, realpath, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import WebSocket from 'ws';
import {
  automaticProposal,
  readProposal,
  readyByDependencyDepth,
  validatePlan,
} from '../dist/server/team-plan.js';
import { Store } from '../dist/server/store.js';
import { ApiError } from '../dist/server/protocol.js';
import { createMockModelServer, createGate } from './helpers/mock-model-server.mjs';
import { createShiftClient, extractBootstrapToken } from './helpers/shift-client.mjs';

async function makeTempDir(prefix) {
  return realpath(await mkdtemp(path.join(os.tmpdir(), prefix)));
}

function assertApiError(fn, expectedStatus, expectedCode) {
  assert.throws(fn, (err) => {
    assert.ok(err instanceof ApiError, `Expected ApiError, got ${err?.constructor?.name}: ${err?.message}`);
    assert.equal(err.statusCode, expectedStatus, `Expected status ${expectedStatus}, got ${err.statusCode}`);
    assert.equal(err.code, expectedCode, `Expected code ${expectedCode}, got ${err.code}`);
    return true;
  });
}

test('readyByDependencyDepth prioritizes longest unfinished dependency chain and respects completed predecessors', () => {
  const mk = (id, dependsOn = [], status = 'queued') => ({
    id,
    workerId: 'w1',
    instruction: `Work ${id}`,
    dependsOn,
    status,
    attempts: [],
  });

  // critical -> c1 -> c2 -> c3 (depth 3)
  // medium -> m1 (depth 1)
  // short (depth 0)
  // blocked depends on critical (not ready yet)
  const tasks = [
    mk('short'),
    mk('medium'),
    mk('m1', ['medium']),
    mk('critical'),
    mk('c1', ['critical']),
    mk('c2', ['c1']),
    mk('c3', ['c2']),
  ];

  const ordered = readyByDependencyDepth(tasks);
  assert.deepEqual(
    ordered.map((t) => t.id),
    ['critical', 'medium', 'short'],
  );

  // Once critical finishes, c1 (depth 2) becomes ready and outranks medium (depth 1) and short (depth 0).
  tasks.find((t) => t.id === 'critical').status = 'completed';
  const afterCritical = readyByDependencyDepth(tasks);
  assert.deepEqual(
    afterCritical.map((t) => t.id),
    ['c1', 'medium', 'short'],
  );

  // Completed or running tasks are never returned as ready.
  tasks.find((t) => t.id === 'c1').status = 'running';
  const whileRunning = readyByDependencyDepth(tasks);
  assert.deepEqual(
    whileRunning.map((t) => t.id),
    ['medium', 'short'],
  );
});

test('validatePlan catches duplicate IDs, unknown workers, missing/duplicate predecessors, and dependency cycles', () => {
  const workers = [
    { id: 'w1', name: 'W1', skillId: null, connectionId: 'c1', model: 'm1' },
    { id: 'w2', name: 'W2', skillId: null, connectionId: 'c1', model: 'm1' },
  ];

  // Valid DAG
  const valid = validatePlan(
    [
      { id: 'a', workerId: 'w1', instruction: 'A', dependsOn: [] },
      { id: 'b', workerId: 'w2', instruction: 'B', dependsOn: [] },
      { id: 'c', workerId: 'w1', instruction: 'C', dependsOn: ['a', 'b'] },
    ],
    workers,
  );
  assert.equal(valid.length, 3);
  assert.ok(valid.every((t) => t.status === 'queued' && Array.isArray(t.attempts) && t.attempts.length === 0));

  // Duplicate task ID
  assertApiError(
    () =>
      validatePlan(
        [
          { id: 'dup', workerId: 'w1', instruction: 'A', dependsOn: [] },
          { id: 'dup', workerId: 'w2', instruction: 'B', dependsOn: [] },
        ],
        workers,
      ),
    400,
    'task_id',
  );

  // Unknown worker
  assertApiError(
    () => validatePlan([{ id: 'a', workerId: 'missing', instruction: 'A', dependsOn: [] }], workers),
    400,
    'worker_id',
  );

  // Missing predecessor
  assertApiError(
    () => validatePlan([{ id: 'a', workerId: 'w1', instruction: 'A', dependsOn: ['ghost'] }], workers),
    400,
    'dependency',
  );

  // Duplicate predecessor
  assertApiError(
    () =>
      validatePlan(
        [
          { id: 'a', workerId: 'w1', instruction: 'A', dependsOn: [] },
          { id: 'b', workerId: 'w2', instruction: 'B', dependsOn: ['a', 'a'] },
        ],
        workers,
      ),
    400,
    'dependency',
  );

  // Self-cycle
  assertApiError(
    () => validatePlan([{ id: 'a', workerId: 'w1', instruction: 'A', dependsOn: ['a'] }], workers),
    400,
    'cycle',
  );

  // Multi-node cycle (a -> b -> c -> a)
  assertApiError(
    () =>
      validatePlan(
        [
          { id: 'a', workerId: 'w1', instruction: 'A', dependsOn: ['c'] },
          { id: 'b', workerId: 'w2', instruction: 'B', dependsOn: ['a'] },
          { id: 'c', workerId: 'w1', instruction: 'C', dependsOn: ['b'] },
        ],
        workers,
      ),
    400,
    'cycle',
  );
});

test('automaticProposal rejects single-path plans unless singleTaskReason is provided', () => {
  const empId = randomUUID();
  const employees = [
    { id: empId, employeeId: empId, name: 'Reviewer', skillId: 'skill-1', connectionId: 'c1', model: 'worker-m' },
  ];

  // Single task without singleTaskReason -> rejected (422 serial_plan)
  assertApiError(
    () =>
      automaticProposal(
        JSON.stringify({ tasks: [{ id: 'only', instruction: 'Do it all', dependsOn: [] }] }),
        'worker-m',
        'c1',
        employees,
        true,
      ),
    422,
    'serial_plan',
  );

  // Serial chain A -> B (only 1 root) -> rejected (422 serial_plan)
  assertApiError(
    () =>
      automaticProposal(
        JSON.stringify({
          tasks: [
            { id: 'a', instruction: 'Step A', dependsOn: [] },
            { id: 'b', instruction: 'Step B', dependsOn: ['a'] },
          ],
        }),
        'worker-m',
        'c1',
        employees,
        true,
      ),
    422,
    'serial_plan',
  );

  // Two roots sharing the same employeeId (only 1 distinct worker seat) -> rejected (422 serial_plan)
  assertApiError(
    () =>
      automaticProposal(
        JSON.stringify({
          tasks: [
            { id: 'a', instruction: 'Step A', employeeId: empId, dependsOn: [] },
            { id: 'b', instruction: 'Step B', employeeId: empId, dependsOn: [] },
          ],
        }),
        'worker-m',
        'c1',
        employees,
        true,
      ),
    422,
    'serial_plan',
  );

  // Single task WITH singleTaskReason -> accepted, uses coordinatorModel when provided
  const allowedSingle = automaticProposal(
    JSON.stringify({
      singleTaskReason: 'Must modify one tightly coupled state machine sequentially',
      finalArtifactTaskId: 'only',
      tasks: [{ id: 'only', instruction: 'Do single task', dependsOn: [] }],
    }),
    'worker-m',
    'c1',
    employees,
    true,
    'coordinator-strong-m',
  );
  assert.equal(allowedSingle.tasks.length, 1);
  assert.equal(allowedSingle.singleTaskReason, 'Must modify one tightly coupled state machine sequentially');
  assert.equal(allowedSingle.finalArtifactTaskId, 'only');
  assert.equal(allowedSingle.workers[0].model, 'coordinator-strong-m');

  // Parallel A || B -> C with finalArtifactTaskId: C -> accepted
  const parallel = automaticProposal(
    JSON.stringify({
      finalArtifactTaskId: 'c',
      tasks: [
        { id: 'a', instruction: 'Part A', dependsOn: [] },
        { id: 'b', instruction: 'Part B', dependsOn: [] },
        { id: 'c', instruction: 'Merge A and B', dependsOn: ['a', 'b'] },
      ],
    }),
    'worker-m',
    'c1',
    employees,
    true,
  );
  assert.equal(parallel.tasks.length, 3);
  assert.equal(parallel.finalArtifactTaskId, 'c');
});

test('proposal extracts JSON tolerantly from fenced or raw responses with surrounding explanatory prose', () => {
  const workers = [
    { id: 'w1', name: 'W1', skillId: null, connectionId: 'c1', model: 'm1' },
    { id: 'w2', name: 'W2', skillId: null, connectionId: 'c1', model: 'm1' },
  ];

  const payload = {
    tasks: [
      { id: 'a', workerId: 'w1', instruction: 'Analyze {alpha} module', dependsOn: [] },
      { id: 'b', workerId: 'w2', instruction: 'Analyze {beta} module', dependsOn: [] },
    ],
  };

  // Pure JSON
  assert.equal(readProposal(JSON.stringify(payload), workers).length, 2);

  // Pure fenced JSON
  assert.equal(readProposal('```json\n' + JSON.stringify(payload) + '\n```', workers).length, 2);

  // Explanatory prose BEFORE and AFTER fenced ```json ... ``` block
  const proseWithFence = [
    'I analyzed the request and split it into two independent tasks:',
    '',
    '```json',
    JSON.stringify(payload, null, 2),
    '```',
    '',
    'Let me know if you want to adjust dependencies.',
  ].join('\n');
  const parsedFenced = readProposal(proseWithFence, workers);
  assert.deepEqual(
    parsedFenced.map((t) => t.id),
    ['a', 'b'],
  );

  // Explanatory prose BEFORE and AFTER unfenced balanced JSON object (with braces inside strings)
  const proseWithRawObject =
    'Here is the execution graph:\n' +
    JSON.stringify({
      tasks: [
        { id: 'x', instruction: 'Handle template {{foo}} cleanly', dependsOn: [] },
        { id: 'y', instruction: 'Handle object {"k": 1} cleanly', dependsOn: [] },
      ],
    }) +
    '\nHope this helps!';
  const parsedRaw = automaticProposal(proseWithRawObject, 'm1', 'c1');
  assert.deepEqual(
    parsedRaw.tasks.map((t) => t.id),
    ['x', 'y'],
  );

  // Completely invalid text still fails with 422 plan_json
  assertApiError(() => readProposal('Sorry, I cannot produce a plan right now.', workers), 422, 'plan_json');
});

test('Store schema migration (backup + v12), interrupted recovery, and previousRequest idempotency/conflict', async (t) => {
  await t.test('Store migrates from v10 to v12 with backup, model_context_v2 index, and workspace_applied table', async (st) => {
    const dir = await makeTempDir('shift-store-mig-');
    let store = null;
    st.after(async () => {
      store?.close();
      await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    });

    // Create a minimal realistic v10 database first.
    const raw = new DatabaseSync(path.join(dir, 'shift.sqlite'));
    raw.exec(`
      CREATE TABLE sessions(id TEXT PRIMARY KEY,title TEXT NOT NULL,connectionId TEXT NOT NULL,workspacePath TEXT,skillId TEXT,mode TEXT NOT NULL,status TEXT NOT NULL,updatedAt INTEGER NOT NULL,executionPath TEXT,baseline TEXT,applied TEXT,model TEXT,teamId TEXT);
      CREATE TABLE events(seq INTEGER PRIMARY KEY AUTOINCREMENT,sessionId TEXT NOT NULL REFERENCES sessions(id),turnId TEXT,kind TEXT NOT NULL,at INTEGER NOT NULL,data TEXT NOT NULL);
      CREATE INDEX model_context ON events(sessionId,seq) WHERE kind IN ('user.message','assistant.message','goal.continuation','tool.result');
      PRAGMA user_version=10;
    `);
    raw.close();

    store = new Store(dir);

    const version = Number(store.db.prepare('PRAGMA user_version').get().user_version);
    assert.equal(version, 12, 'Store must upgrade v10 database to schema v12');

    // Verify pre-migration backup was created under backups/.
    const backupFiles = await readdir(path.join(dir, 'backups'));
    assert.ok(
      backupFiles.some((f) => f.startsWith('shift-v10-') && f.endsWith('.sqlite')),
      `Expected v10 backup file, found: ${JSON.stringify(backupFiles)}`,
    );

    // Verify old model_context dropped, model_context_v2 created (with team.finished), workspace_applied created, and approvalPolicy added.
    const oldIdx = store.db.prepare("SELECT name FROM sqlite_master WHERE type='index' AND name='model_context'").get();
    assert.equal(oldIdx, undefined, 'Legacy model_context index must be dropped in v11');

    const newIdx = store.db
      .prepare("SELECT name, sql FROM sqlite_master WHERE type='index' AND name='model_context_v2'")
      .get();
    assert.ok(newIdx, 'model_context_v2 index must exist in v11');
    assert.match(String(newIdx.sql), /team\.finished/);

    const appliedTable = store.db
      .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='workspace_applied'")
      .get();
    assert.ok(appliedTable, 'workspace_applied table must exist in v11');

    const sessionCols = store.db.prepare('PRAGMA table_info(sessions)').all();
    assert.ok(
      sessionCols.some((c) => c.name === 'approvalPolicy'),
      'sessions.approvalPolicy column must be added in v12',
    );
  });

  await t.test('A late migration conflict rolls back earlier DDL, preserves rows and releases the writer', async st => {
    const dir=await makeTempDir('shift-store-rollback-');
    st.after(()=>rm(dir,{recursive:true,force:true,maxRetries:5,retryDelay:100}));
    const filename=path.join(dir,'shift.sqlite');
    const raw=new DatabaseSync(filename);
    // Simulate an incompatible build that already defined the v12 column.
    raw.exec(`
      CREATE TABLE sessions(id TEXT PRIMARY KEY,approvalPolicy TEXT NOT NULL);
      INSERT INTO sessions VALUES('kept','ask');
      CREATE TABLE events(sessionId TEXT,seq INTEGER,kind TEXT);
      CREATE INDEX model_context ON events(sessionId,seq);
      PRAGMA user_version=10;
    `);
    raw.close();
    assert.throws(()=>new Store(dir),/duplicate column name: approvalPolicy/i);
    const backups=await readdir(path.join(dir,'backups'));
    assert.equal(backups.filter(name=>name.endsWith('.sqlite')).length,1);
    const db=new DatabaseSync(filename);
    try {
      db.exec('BEGIN IMMEDIATE');
      assert.equal(db.prepare('PRAGMA user_version').get().user_version,10);
      assert.equal(db.prepare('SELECT approvalPolicy FROM sessions WHERE id=?').get('kept').approvalPolicy,'ask');
      assert.ok(db.prepare("SELECT 1 FROM sqlite_master WHERE name='model_context'").get());
      assert.equal(db.prepare("SELECT 1 FROM sqlite_master WHERE name IN ('workspace_applied','model_context_v2')").get(),undefined);
      db.exec('ROLLBACK');
      assert.equal(db.prepare('PRAGMA quick_check').get().quick_check,'ok');
    } finally {db.close();}
  });

  await t.test('Store rejects future schema version', async (st) => {
    const dir = await makeTempDir('shift-store-future-');
    st.after(() => rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));

    const raw = new DatabaseSync(path.join(dir, 'shift.sqlite'));
    raw.exec('PRAGMA user_version=999;');
    raw.close();

    assert.throws(() => new Store(dir), /更新版本/);
  });

  await t.test('Store.recover interrupts running & awaiting_approval sessions, resolves pending approvals, ignores external', async (st) => {
    const dir = await makeTempDir('shift-store-recover-');
    let store = null;
    st.after(async () => {
      store?.close();
      await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    });

    store = new Store(dir);

    const mkSession = (id, connectionId, status) =>
      store.create({
        id,
        title: id,
        connectionId,
        model: 'm1',
        workspacePath: null,
        skillId: null,
        mode: 'ask',
        status,
        updatedAt: Date.now(),
        executionPath: null,
        baseline: null,
        applied: null,
      });

    mkSession('s-run', 'conn-1', 'idle');
    const { turnId: runTurn } = store.begin('s-run', 'req-run', 'hello', { connectionId: 'conn-1', model: 'm1' }, null);

    mkSession('s-wait', 'conn-1', 'idle');
    const { turnId: waitTurn } = store.begin(
      's-wait',
      'req-wait',
      'write something',
      { connectionId: 'conn-1', model: 'm1' },
      null,
    );
    store.event('s-wait', waitTurn, 'approval.request', { id: 'appr-1', name: 'write_file', detail: '{}' });
    store.setStatus('s-wait', waitTurn, 'awaiting_approval');

    mkSession('s-ext', 'external', 'running');

    store.recover();

    assert.equal(store.session('s-run').status, 'interrupted');
    assert.equal(store.session('s-wait').status, 'interrupted');
    assert.equal(store.session('s-ext').status, 'running', 'External session must not be altered by recover()');

    const waitEvents = store.events('s-wait');
    const resolved = waitEvents.find((e) => e.kind === 'approval.resolved' && e.data.id === 'appr-1');
    assert.ok(resolved, 'Pending approval must be resolved on recover()');
    assert.equal(resolved.data.allow, false);
    assert.equal(resolved.data.reason, 'interrupted');

    // Verify previousRequest idempotency & conflict checks.
    const same = store.previousRequest('s-run', 'req-run', 'hello', null);
    assert.deepEqual(same, { turnId: runTurn });
    assert.equal(store.previousRequest('s-run', 'req-unknown', 'hello', null), null);
    assertApiError(() => store.previousRequest('s-run', 'req-run', 'modified text', null), 409, 'request_conflict');
    assertApiError(
      () => store.previousRequest('s-run', 'req-run', 'hello', JSON.stringify({ model: 'm2' })),
      409,
      'request_conflict',
    );
  });

  await t.test('Store.ephemeral avoids SQLite write amplification on live deltas and persists single snapshot on interrupt', async (st) => {
    const dataDir = await makeTempDir('shift-ephemeral-data-');
    const mock = await createMockModelServer({ models: ['mock-eph'] });
    const client = await createShiftClient({ dataDir });
    const interruptGate = createGate();
    const firstChunkGate = createGate();

    st.after(async () => {
      interruptGate.release();
      await client.close();
      await mock.close();
      await rm(dataDir, { recursive: true, force: true });
    });

    const conn = await client.addApiConnection({
      label: 'Mock Ephemeral',
      baseUrl: mock.baseUrl,
      model: 'mock-eph',
    });
    const session = await client.createSession({
      connectionId: conn.id,
      model: 'mock-eph',
      mode: 'ask',
    });

    const sub = client.subscribeSession(session.id);
    await sub.ready;

    // 1) Normal streaming turn: live WS receives ephemeral deltas (seq === -1), SQLite persists assistant.message without per-chunk delta rows.
    mock.enqueue({
      chunks: ['Hello ', 'streaming ', 'world!'],
      usage: { prompt_tokens: 40, completion_tokens: 12, cost_usd: 0.0035 },
    });

    const reqId = randomUUID();
    const firstSend = await client.sendMessage(session.id, 'Say hello', { requestId: reqId });
    // HTTP idempotency & conflict check on /messages
    const replaySend = await client.post(`/api/sessions/${session.id}/messages`, {
      text: 'Say hello',
      requestId: reqId,
    });
    assert.equal(replaySend.status, 200);
    assert.equal(replaySend.data.turnId, firstSend.turnId);
    const conflictSend = await client.post(`/api/sessions/${session.id}/messages`, {
      text: 'Different prompt',
      requestId: reqId,
    });
    assert.equal(conflictSend.status, 409);
    assert.equal(conflictSend.error.code, 'request_conflict');

    const completed = await client.waitForSessionStatus(session.id, ['completed', 'failed'], 10000);
    assert.equal(completed.session.status, 'completed');

    const liveDeltas = sub.events.filter((e) => e.turnId === firstSend.turnId && e.kind === 'assistant.delta');
    assert.ok(liveDeltas.length >= 3, 'Live WS must receive streamed assistant.delta chunks');
    assert.ok(
      liveDeltas.every((e) => e.seq === -1),
      `Live streamed assistant.delta must be ephemeral (seq === -1), got seqs: ${JSON.stringify(liveDeltas.map((d) => d.seq))}`,
    );

    const persistedDeltas = completed.events.filter(
      (e) => e.turnId === firstSend.turnId && e.kind === 'assistant.delta',
    );
    assert.equal(
      persistedDeltas.length,
      0,
      'Completed turn must NOT persist per-chunk assistant.delta rows to SQLite',
    );
    const persistedMsg = completed.events.find(
      (e) => e.turnId === firstSend.turnId && e.kind === 'assistant.message',
    );
    assert.equal(persistedMsg?.data.text, 'Hello streaming world!');

    // Verify reportedUsd captured from usage.cost_usd.
    const usageEv = completed.events
      .filter((e) => e.turnId === firstSend.turnId && e.kind === 'usage')
      .at(-1);
    assert.equal(usageEv?.data.reportedUsd, 0.0035, 'usage event must capture explicit cost_usd as reportedUsd');

    // 2) Interrupted turn: persists a SINGLE assistant.delta snapshot (seq > 0, data.snapshot === true).
    mock.enqueue({
      chunks: ['Partial ', 'before cancel'],
      afterFirstChunk: async (r) => {
        firstChunkGate.release();
        await interruptGate.wait(r.signal);
      },
    });

    const { turnId: cancelledTurn } = await client.sendMessage(session.id, 'Start long stream');
    await firstChunkGate.promise;
    await client.postJson(`/api/sessions/${session.id}/cancel`, {});
    const cancelled = await client.waitForSessionStatus(session.id, ['cancelled', 'interrupted'], 10000);
    assert.equal(cancelled.session.status, 'cancelled');

    const snapshotDeltas = cancelled.events.filter(
      (e) => e.turnId === cancelledTurn && e.kind === 'assistant.delta',
    );
    assert.equal(snapshotDeltas.length, 1, 'Cancelled mid-stream turn must persist exactly one delta snapshot');
    assert.ok(snapshotDeltas[0].seq > 0);
    assert.equal(snapshotDeltas[0].data.snapshot, true);
    assert.match(String(snapshotDeltas[0].data.text), /^Partial /);
  });
});

test('HTTP security checks: Host, Origin, auth Cookie, one-time Bootstrap token, and WebSocket upgrade guards', async (t) => {
  const dataDir = await makeTempDir('shift-sec-data-');
  const client = await createShiftClient({ dataDir });
  t.after(async () => {
    await client.close();
    await rm(dataDir, { recursive: true, force: true });
  });

  // 1. Wrong Host header -> 403 host
  const badHost = await client.rawRequest({
    method: 'GET',
    path: '/api/state',
    headers: {
      Host: 'evil.example:9999',
      Cookie: client.cookie,
    },
  });
  assert.equal(badHost.status, 403);
  assert.equal(badHost.error.code, 'host');

  // 2. POST with missing Origin -> 403 origin
  const missingOrigin = await client.rawRequest({
    method: 'POST',
    path: '/api/sessions',
    headers: {
      Host: client.host,
      Cookie: client.cookie,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({}),
  });
  assert.equal(missingOrigin.status, 403);
  assert.equal(missingOrigin.error.code, 'origin');

  // 3. POST with wrong Origin -> 403 origin
  const badOrigin = await client.rawRequest({
    method: 'POST',
    path: '/api/sessions',
    headers: {
      Host: client.host,
      Origin: 'http://evil.example',
      Cookie: client.cookie,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({}),
  });
  assert.equal(badOrigin.status, 403);
  assert.equal(badOrigin.error.code, 'origin');

  // 4. Unauthenticated GET /api/state (no Cookie) -> 401 authentication
  const noCookie = await client.rawRequest({
    method: 'GET',
    path: '/api/state',
    headers: { Host: client.host },
  });
  assert.equal(noCookie.status, 401);
  assert.equal(noCookie.error.code, 'authentication');

  // 5. Bootstrap token is strictly one-time: reusing initial token fails (401 bootstrap).
  const reuseOld = await client.rawRequest({
    method: 'POST',
    path: '/api/bootstrap',
    headers: {
      Host: client.host,
      Origin: client.origin,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ token: client.bootstrapToken }),
  });
  assert.equal(reuseOld.status, 401);
  assert.equal(reuseOld.error.code, 'bootstrap');

  // Minting a fresh launchUrl works exactly once, then fails on replay.
  const freshToken = extractBootstrapToken(client.instance.newLaunchUrl());
  const firstUse = await client.rawRequest({
    method: 'POST',
    path: '/api/bootstrap',
    headers: {
      Host: client.host,
      Origin: client.origin,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ token: freshToken }),
  });
  assert.equal(firstUse.status, 200);
  assert.match(String(firstUse.headers['set-cookie']), /HttpOnly; SameSite=Strict/i);

  const secondUse = await client.rawRequest({
    method: 'POST',
    path: '/api/bootstrap',
    headers: {
      Host: client.host,
      Origin: client.origin,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ token: freshToken }),
  });
  assert.equal(secondUse.status, 401);
  assert.equal(secondUse.error.code, 'bootstrap');

  // 6. WebSocket upgrade rejects missing Cookie and wrong Origin with 403.
  const wsUrl = client.origin.replace(/^http:/, 'ws:') + '/ws?scope=activity';
  await assert.rejects(
    () =>
      new Promise((resolve, reject) => {
        const ws = new WebSocket(wsUrl, { headers: { Origin: 'http://evil.example', Cookie: client.cookie } });
        ws.once('open', () => {
          ws.terminate();
          resolve();
        });
        ws.once('unexpected-response', (_req, res) => {
          reject(new Error('HTTP_' + res.statusCode));
        });
        ws.once('error', reject);
      }),
    /HTTP_403/,
  );

  await assert.rejects(
    () =>
      new Promise((resolve, reject) => {
        const ws = new WebSocket(wsUrl, { headers: { Origin: client.origin } });
        ws.once('open', () => {
          ws.terminate();
          resolve();
        });
        ws.once('unexpected-response', (_req, res) => {
          reject(new Error('HTTP_' + res.statusCode));
        });
        ws.once('error', reject);
      }),
    /HTTP_403/,
  );
});

test('Account group 429 failover: switches before generation starts, never switches after generation starts or on 500', async (t) => {
  const dataDir = await makeTempDir('shift-failover-data-');
  const mock = await createMockModelServer({ models: ['shared-model'] });
  const client = await createShiftClient({ dataDir });

  t.after(async () => {
    await client.close();
    await mock.close();
    await rm(dataDir, { recursive: true, force: true });
  });

  const primary = await client.addApiConnection({
    label: 'Primary Account',
    baseUrl: mock.baseUrl,
    model: 'shared-model',
    apiKey: 'key-primary',
  });
  const secondary = await client.addApiConnection({
    label: 'Secondary Account',
    baseUrl: mock.baseUrl,
    model: 'shared-model',
    apiKey: 'key-secondary',
  });

  const group = await client.postJson('/api/connection-groups', {
    label: 'Failover Group',
    model: 'shared-model',
    connectionIds: [primary.id, secondary.id],
  });

  // Case A: HTTP 429 BEFORE generation starts -> fails over cleanly to Secondary.
  mock.when(
    (r) => r.auth === 'Bearer key-primary' && r.lastUserText.includes('CASE_429_BEFORE_START'),
    async () => ({ status: 429, errorMessage: 'Rate limit exceeded on primary' }),
  );
  mock.when(
    (r) => r.auth === 'Bearer key-secondary' && r.lastUserText.includes('CASE_429_BEFORE_START'),
    async () => ({ text: 'Served by secondary after 429 failover.' }),
  );

  const s1 = await client.createSession({ connectionId: group.id, model: 'shared-model' });
  await client.sendMessage(s1.id, 'CASE_429_BEFORE_START');
  const s1Done = await client.waitForSessionStatus(s1.id, ['completed', 'failed'], 10000);
  assert.equal(s1Done.session.status, 'completed');

  const s1Attempts = s1Done.events.filter((e) => e.kind === 'route.attempt');
  const s1Results = s1Done.events.filter((e) => e.kind === 'route.result');
  assert.equal(s1Attempts.length, 2);
  assert.equal(s1Attempts[0].data.connectionId, primary.id);
  assert.equal(s1Attempts[1].data.connectionId, secondary.id);
  assert.equal(s1Results[0].data.retry, true);
  assert.equal(s1Results[1].data.completed, true);
  assert.equal(
    s1Done.events.find((e) => e.kind === 'assistant.message')?.data.text,
    'Served by secondary after 429 failover.',
  );

  // Case B: Failure AFTER generation starts (responseStarted already fired) -> MUST NOT switch to Secondary.
  mock.when(
    (r) => r.auth === 'Bearer key-primary' && r.lastUserText.includes('CASE_FAIL_AFTER_START'),
    async () => ({
      chunks: ['Started streaming from primary...'],
      abortAfterFirstChunk: true,
    }),
  );
  mock.when(
    (r) => r.auth === 'Bearer key-secondary' && r.lastUserText.includes('CASE_FAIL_AFTER_START'),
    async () => ({ text: 'SHOULD NEVER BE CALLED' }),
  );

  const s2 = await client.createSession({ connectionId: group.id, model: 'shared-model' });
  await client.sendMessage(s2.id, 'CASE_FAIL_AFTER_START');
  const s2Done = await client.waitForSessionStatus(s2.id, ['completed', 'failed'], 10000);
  assert.equal(s2Done.session.status, 'failed');

  const s2Attempts = s2Done.events.filter((e) => e.kind === 'route.attempt');
  const s2Results = s2Done.events.filter((e) => e.kind === 'route.result');
  assert.equal(s2Attempts.length, 1, 'Must not attempt secondary once response streaming started');
  assert.equal(s2Results[0].data.retry, false);
  assert.equal(
    mock.requests.filter((r) => r.auth === 'Bearer key-secondary' && r.lastUserText.includes('CASE_FAIL_AFTER_START'))
      .length,
    0,
  );

  // Case C: HTTP 500 BEFORE generation starts -> non-429 does NOT fail over to Secondary.
  mock.when(
    (r) => r.auth === 'Bearer key-primary' && r.lastUserText.includes('CASE_500_NO_FAILOVER'),
    async () => ({ status: 500, errorMessage: 'Upstream internal server error' }),
  );
  mock.when(
    (r) => r.auth === 'Bearer key-secondary' && r.lastUserText.includes('CASE_500_NO_FAILOVER'),
    async () => ({ text: 'SHOULD NEVER BE CALLED ON 500' }),
  );

  const s3 = await client.createSession({ connectionId: group.id, model: 'shared-model' });
  await client.sendMessage(s3.id, 'CASE_500_NO_FAILOVER');
  const s3Done = await client.waitForSessionStatus(s3.id, ['completed', 'failed'], 10000);
  assert.equal(s3Done.session.status, 'failed');
  assert.equal(
    mock.requests.filter((r) => r.auth === 'Bearer key-secondary' && r.lastUserText.includes('CASE_500_NO_FAILOVER'))
      .length,
    0,
  );
});

test('A successful API turn publishes its answer with durable health, route and status, after each request barrier',async t=>{
  const {Engine}=await import('../dist/server/engine.js');
  const {Connections}=await import('../dist/server/connections.js');
  const dir=await makeTempDir('shift-committed-turn-');
  const store=new Store(dir);
  const connections=new Connections(store);
  const market={execution:async()=>({instructions:''})};
  const engine=new Engine(store,connections,market);
  t.after(async()=>{await engine.close();store.close();await rm(dir,{recursive:true,force:true,maxRetries:5});});
  for(const id of ['first','second']) store.db.prepare(
    "INSERT INTO connections(id,label,kind,model,baseUrl) VALUES(?,?,'openai-responses','requested','https://example.invalid')"
  ).run(id,id);
  const group=connections.addGroup({label:'Example group',model:'requested',connectionIds:['first','second']});
  store.create({id:'test',title:'test',connectionId:group.id,model:'requested',workspacePath:dir,
    executionPath:dir,skillId:null,mode:'ask',status:'idle',updatedAt:Date.now(),baseline:null,applied:null});
  let calls=0;
  const snapshots=[],barriers=[],lookupTail=[];
  const health=()=>store.db.prepare('SELECT id,lastSuccessModel FROM connection_health ORDER BY id').all()
    .map(entry=>[entry.id,entry.lastSuccessModel]);
  store.listeners.add(event=>{
    if (event.kind==='tool.result') lookupTail.push(store.events('test').at(-1).kind);
    if (event.kind==='assistant.message') snapshots.push({
      status:store.session('test').status,health:health(),
      tail:store.events('test').slice(-4).map(row=>row.kind),
    });
  });
  t.mock.method(globalThis,'fetch',async()=>{
    barriers.push(store.events('test').map(event=>event.kind));
    const frames=++calls===1 ? [{type:'response.completed',response:{model:'actual',
      output:[{type:'function_call',call_id:'id',name:'model_info',arguments:'{}'}],
      usage:{input_tokens:13,output_tokens:5}}}] : [
      {type:'response.output_text.delta',delta:'ready'},
      {type:'response.completed',response:{model:'actual',usage:{input_tokens:18,output_tokens:2}}}
    ];
    return new Response(frames.map(frame=>'data: '+JSON.stringify(frame)+'\n\n').join(''),
      {headers:{'Content-Type':'text/event-stream'}});
  });
  const {turnId}=await engine.send('test','Check the model','request');
  await engine.settled('test');
  assert.equal(calls,2);
  assert.deepEqual(lookupTail,['model.request']);
  assert.deepEqual(barriers[0].slice(-2),['route.attempt','model.request']);
  assert.deepEqual(barriers[1].slice(-5),['model','usage','tool.start','tool.result','model.request']);
  assert.deepEqual(snapshots,[{status:'completed',health:[[group.id,'actual'],['first','actual']].sort(),
    tail:['usage','assistant.message','route.result','status']}]);
  const events=store.turnEvents('test',turnId);
  assert.equal(events.find(e=>e.kind==='tool.result').data.ok,true);
  assert.equal(events.filter(e=>e.kind==='usage').at(-1).data.inputTokens,31);
  assert.equal(events.filter(e=>e.kind==='usage').at(-1).data.outputTokens,7);
  assert.equal(events.at(-2).data.connectionId,'first');
  assert.equal(events.at(-2).data.actualModel,'actual');
});

test('store checkpoints commit before returning, skip cancelled starts and keep siblings and earlier usage', async t => {
  const dir=await mkdtemp(path.join(os.tmpdir(),'shift-checkpoints-'));
  const store=new Store(dir);
  t.after(async()=>{ store.close(); await rm(dir,{recursive:true,force:true,maxRetries:5}); });
  for(const id of ['a','b']) store.create({
    id,title:id,connectionId:'conn',model:'main',workspacePath:null,skillId:null,mode:'ask',status:'idle',
    updatedAt:Date.now(),executionPath:null,baseline:null,applied:null,
  });
  const seen=[];
  store.listeners.add(e=>seen.push([e.sessionId,e.kind,e.at]));
  const a=new AbortController(), b=new AbortController();
  const first=store.checkpoint('a','a1',[
    {kind:'usage',at:101,data:{inputTokens:7}},
    {kind:'model.request',at:102,data:{}},
  ],a.signal);
  const second=store.checkpoint('b','b1',[
    {kind:'model.request',at:103,data:{}},
    {kind:'tool.start',at:104,data:{name:'read_file'}},
  ],b.signal);
  a.abort();
  assert.deepEqual(seen,[]);
  await Promise.all([first,second]);
  assert.deepEqual(seen,[['a','usage',101],['b','model.request',103],['b','tool.start',104]]);
  assert.equal(store.turnEvents('b','b1').length,2);
  store.db.exec("CREATE TRIGGER reject_test BEFORE INSERT ON events WHEN NEW.turnId='fail' BEGIN SELECT RAISE(ABORT, 'write blocked'); END;");
  const item={kind:'tool.start',at:105,data:{}};
  const rejected=await Promise.allSettled([
    store.checkpoint('a','cancelled-sibling',[item],b.signal),
    store.checkpoint('b','fail',[item],b.signal),
  ]);
  assert.ok(rejected.every(entry=>entry.status==='rejected' && /write blocked/.test(entry.reason.message)));
  assert.equal(store.turnEvents('a','cancelled-sibling').length,0);
  assert.equal(seen.length,3);
  await store.checkpoint('a','recovered',[item],b.signal);
  assert.equal(store.turnEvents('a','recovered').length,1);
});
