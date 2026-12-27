import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { HeadlessShift } from '../dist/mcp/runtime.js';
import { createMockModelServer } from './helpers/mock-model-server.mjs';

async function fixture(t) {
  const dataDir = await realpath(await mkdtemp(path.join(tmpdir(), 'shift-worker-commit-')));
  const mock = await createMockModelServer({ models: ['local-worker'] });
  const saved = Object.fromEntries(['SHIFT_BASE_URL','SHIFT_API_KEY','SHIFT_PROTOCOL'].map(k => [k, process.env[k]]));
  for (const key of Object.keys(saved)) delete process.env[key];
  let app;
  t.after(async () => {
    try {
      await app?.close();
      await mock.close();
      await rm(dataDir, { recursive: true, force: true, maxRetries: 4 });
    } finally {
      for (const [k, v] of Object.entries(saved)) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
    }
  });
  app = await HeadlessShift.open({ dataDir, env: { SHIFT_BASE_URL: mock.baseUrl, SHIFT_MODEL: 'local-worker' } });
  const { store, teams } = app;
  const connectionId = app.connections.list().find(c => c.label === 'Shift Custom (env)').id;
  const snapshots = [], sent = [];
  mock.setDefault(req => {
    sent.push({ inTransaction: store.db.isTransaction, text: req.lastUserText });
    return { text: 'Reviewed the assigned section.', usage: { prompt_tokens: 84, completion_tokens: 7 } };
  });
  const id = randomUUID();
  store.listeners.add(event => {
    if (event.kind !== 'session.created' || store.session(event.sessionId).teamId !== id) return;
    const events = store.events(event.sessionId);
    const assignment = events.find(e => e.kind === 'team.assigned');
    const attempt = teams.get(id).tasks.find(task => task.id === assignment?.data.taskId)?.attempts.at(-1);
    snapshots.push({
      inTransaction: store.db.isTransaction,
      kinds: events.map(e => e.kind),
      status: store.session(event.sessionId).status,
      turnId: assignment?.turnId,
      attemptTurnId: attempt?.turnId,
    });
  });
  async function run(names, approvalPolicy = 'ask') {
    const workers = names.map(name => ({ id: name, name, skillId: null, connectionId, model: 'local-worker' }));
    const tasks = names.map(name => ({ id: name, workerId: name, access: 'read', instruction: 'Review ' + name, dependsOn: [] }));
    await teams.create({ id, goal: 'Inspect this document. ' + 'x'.repeat(3200), mode: 'plan', planner: null,
      workspacePath: null, approvalPolicy, workers, tasks }, realpath);
    return app.waitForTerminal(id, 0);
  }
  return { store, teams, run, sent, snapshots };
}

test('A shared worker and its paged input, request and assignment appear together before dispatch', async t => {
  const { store, run, snapshots, sent } = await fixture(t);
  const result = await run(['one', 'two']);
  assert.equal(result.status, 'completed', JSON.stringify(result.tasks));
  assert.equal(snapshots.length, 2);
  for (const item of snapshots) {
    assert.equal(item.inTransaction, false);
    assert.equal(item.status, 'running');
    assert.deepEqual(item.kinds, ['session.created','team.inputs','user.message','status','team.assigned','team.link']);
    assert.ok(item.turnId);
    assert.equal(item.attemptTurnId, item.turnId);
  }
  assert.equal(sent.length, 2);
  assert.ok(sent.every(request => !request.inTransaction));
  const events = store.events(result.parentSessionId);
  assert.equal(events.filter(e => e.kind === 'assistant.message').length, 1);
  assert.equal(events.filter(e => e.kind === 'team.notice' && e.data.phase === 'completed').length, 1);
});

test('An assignment rollback leaves no worker or request and does not abort a sibling', async t => {
  const { store, run, snapshots, sent } = await fixture(t);
  store.db.exec(`CREATE TEMP TRIGGER fail_assignment BEFORE INSERT ON events
    WHEN new.kind='team.assigned' AND json_extract(new.data, '$.taskId')='rejected'
    BEGIN SELECT RAISE(ABORT, 'assignment unavailable'); END`);
  const result = await run(['rejected','sibling']);
  assert.equal(result.status, 'failed');
  const bad = result.tasks.find(task => task.id === 'rejected').attempts.at(-1);
  assert.match(bad.error, /assignment unavailable/);
  assert.equal(store.list().some(s => s.id === bad.sessionId), false);
  assert.equal(store.db.prepare('SELECT 1 FROM requests WHERE sessionId=?').get(bad.sessionId), undefined);
  assert.deepEqual(store.events(bad.sessionId), []);
  assert.equal(result.tasks.find(task => task.id === 'sibling').status, 'completed');
  assert.equal(snapshots.length, 1);
  assert.equal(sent.length, 1);
  assert.match(sent[0].text, /Review sibling/);
});

test('The last worker status and the matching parent receipt are visible in the same commit', async t => {
  const { store, run, teams } = await fixture(t);
  const seen = [];
  store.listeners.add(event => {
    if (event.kind !== 'status' || event.data.status !== 'completed') return;
    const session = store.session(event.sessionId);
    if (!session.teamId) return;
    const detail = teams.get(session.teamId);
    seen.push({
      transaction: store.db.isTransaction,
      status: detail.status,
      output: detail.tasks[0].attempts.at(-1).result,
      notices: store.events(detail.parentSessionId).filter(e => e.kind === 'team.notice').map(e => e.data.phase),
    });
  });
  const result = await run(['last']);
  assert.equal(result.status, 'completed');
  assert.deepEqual(seen, [{ transaction: false, status: 'completed', output: 'Reviewed the assigned section.', notices: ['completed'] }]);
});

test('A rejected parent completion cannot leak a success notification or leave a running child', async t => {
  const { store, run, teams, sent } = await fixture(t);
  store.db.exec(`CREATE TEMP TRIGGER fail_receipt BEFORE INSERT ON events
    WHEN new.kind='team.notice' AND json_extract(new.data,'$.phase')='completed'
    BEGIN SELECT RAISE(ABORT, 'receipt unavailable'); END`);
  const seen = [];
  store.listeners.add(event => {
    if (event.kind === 'team.notice') seen.push(event.data.phase);
    if (event.kind === 'status' && event.data.status === 'completed') seen.push('leaked success');
  });
  const result = await run(['report']);
  assert.equal(result.status, 'failed');
  const attempt = result.tasks[0].attempts.at(-1);
  assert.match(attempt.error, /receipt unavailable/);
  assert.equal(store.session(attempt.sessionId).status, 'failed');
  assert.equal(teams.jobs.has(attempt.sessionId), false);
  assert.equal(attempt.result, 'Reviewed the assigned section.');
  const usage = store.events(attempt.sessionId).filter(event => event.kind === 'usage');
  assert.equal(usage.length, 1);
  assert.equal(usage[0].data.inputTokens, 84);
  assert.equal(sent.length, 1);
  assert.deepEqual(seen, ['failed']);
  assert.equal(store.events(attempt.sessionId).some(e => e.kind === 'status' && e.data.status === 'completed'), false);
});

test('Ready siblings share one commit and a rejected savepoint discards only its own effects', async t => {
  const { store } = await fixture(t);
  const seen = [], rollback = [], committed = [];
  store.listeners.add(event => {
    seen.push([event.sessionId, store.list().map(s => s.id).sort(), store.db.isTransaction]);
  });
  const launch = id => store.startWorker('batch', () => {
    store.create({ id, teamId: 'batch', title: id, mode: 'plan', status: 'idle', connectionId: 'local',
      workspacePath: null, executionPath: null, skillId: null, model: 'local-worker', baseline: null,
      applied: null, updatedAt: Date.now() });
    store.event(id, null, 'session.created', {});
    store.onRollback(() => rollback.push(id));
    store.afterCommit(() => committed.push(id));
    if (id === 'bad') throw new Error('cannot assign');
    return id;
  });
  const pending = [launch('first'), launch('bad'), launch('last')];
  assert.deepEqual(seen, []);
  const outcomes = await Promise.allSettled(pending);
  assert.deepEqual(outcomes.map(o => o.status === 'fulfilled' ? o.value : o.reason.message), ['first','cannot assign','last']);
  assert.deepEqual(rollback, ['bad']);
  assert.deepEqual(committed, ['first','last']);
  assert.deepEqual(seen, [['first',['first','last'],false], ['last',['first','last'],false]]);
});

test('A failed outer commit starts no workers and publishes no events', async t => {
  const { store } = await fixture(t);
  const published = [], started = [], rollback = [];
  store.listeners.add(event => published.push(event.kind));
  store.db.exec(`CREATE TEMP TABLE owners (id INTEGER PRIMARY KEY);
    CREATE TEMP TABLE assigned (id INTEGER REFERENCES owners(id) DEFERRABLE INITIALLY DEFERRED);`);
  const results = await Promise.allSettled(['a','b'].map(name => store.startWorker('batch', () => {
    store.onRollback(() => rollback.push(name));
    store.create({ id: name, teamId: 'batch', title: name, mode: 'plan', status: 'idle', connectionId: 'local',
      workspacePath: null, executionPath: null, skillId: null, model: 'local-worker', baseline: null,
      applied: null, updatedAt: Date.now() });
    store.event(name, null, 'session.created', {});
    if (name === 'b') store.db.exec('INSERT INTO assigned VALUES (1)');
  }).then(() => started.push(name))));
  assert.ok(results.every(o => o.status === 'rejected' && /foreign key/i.test(o.reason.message)));
  assert.deepEqual(published, []);
  assert.deepEqual(started, []);
  assert.deepEqual(rollback, ['b','a']);
  assert.deepEqual(store.list(), []);
  assert.equal(store.db.isTransaction, false);
});

test('Stopping before the batch commits prevents model calls and leaves no child', async t => {
  const { store, run, teams, sent, snapshots } = await fixture(t);
  const start = store.startWorker.bind(store);
  let stop;
  store.startWorker = (id, prepare) => {
    const queued = start(id, prepare);
    stop ??= teams.act(id, { action: 'stop', requestId: randomUUID() });
    return queued;
  };
  const result = await run(['one', 'two']);
  await stop;
  await teams.drain();
  assert.equal(result.status, 'cancelled');
  assert.deepEqual(sent, []);
  assert.deepEqual(snapshots, []);
  assert.equal(teams.jobs.size, 0);
});

test('A stricter permission change while queued applies before the first model request', async t => {
  const { store, run, teams, sent } = await fixture(t);
  const start = store.startWorker.bind(store);
  store.startWorker = (id, prepare) => {
    const queued = start(id, prepare);
    teams.setApprovalPolicy(id, 'ask');
    return queued;
  };
  const result = await run(['one'], 'auto');
  const child = result.tasks[0].attempts.at(-1).sessionId;
  assert.equal(result.status, 'completed');
  assert.equal(sent.length, 1);
  assert.equal(store.session(child).approvalPolicy, 'ask');
  const events = store.events(child).map(e => e.kind);
  assert.ok(events.includes('session.approval_policy'));
  assert.ok(events.indexOf('session.approval_policy') < events.indexOf('model.request'));
});
