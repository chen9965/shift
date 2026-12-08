import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { ToolLoopGuard, apiTurn } from '../dist/server/api-model.js';
import { automaticTeam, buildShiftArenaPlan, readyByDependencyDepth } from '../dist/server/team-plan.js';

test('team-plan: buildShiftArenaPlan creates validated 12-worker 4-wave Shift Arena v4 parallel DAG', () => {
  const parsed = automaticTeam.parse({
    id: '11111111-1111-4111-8111-111111111111',
    goal: 'Fix mount_facts across Linux, Solaris, BSD and AIX',
    automatic: true,
    preset: 'arena',
    selection: { connectionId: 'deepseek', model: 'deepseek-flash' },
    mode: 'ask',
    workspacePath: '/tmp/repo',
  });
  assert.equal(parsed.preset, 'arena');

  const plan = buildShiftArenaPlan(parsed.goal, { connectionId: 'deepseek', model: 'deepseek-flash' }, false);
  assert.equal(plan.workers.length, 12);
  assert.equal(plan.tasks.length, 12);
  assert.equal(plan.finalArtifactTaskId, 'judge_synthesis');

  // Wave 1: all 3 scouts ready concurrently
  const wave1 = readyByDependencyDepth(plan.tasks);
  assert.deepEqual(
    new Set(wave1.map((t) => t.id)),
    new Set(['scout_code', 'scout_tests', 'scout_edge']),
  );

  // Mark Wave 1 completed -> Wave 2 (candidate_a, candidate_b, candidate_c, spec_tester) ready concurrently
  for (const t of wave1) t.status = 'completed';
  const wave2 = readyByDependencyDepth(plan.tasks);
  assert.deepEqual(
    new Set(wave2.map((t) => t.id)),
    new Set(['candidate_a', 'candidate_b', 'candidate_c', 'spec_tester']),
  );
  assert.equal(plan.tasks.find((t) => t.id === 'candidate_a')?.access, 'write');
  assert.equal(plan.tasks.find((t) => t.id === 'candidate_b')?.access, 'write');
  assert.deepEqual(plan.tasks.find((t) => t.id === 'candidate_b')?.dependsOn, ['scout_tests']);
  assert.equal(plan.tasks.find((t) => t.id === 'candidate_c')?.access, 'write');
  assert.equal(plan.tasks.find((t) => t.id === 'spec_tester')?.access, 'read');

  // Mark Wave 2 completed -> Wave 3 (verifier_a, verifier_b, verifier_c, diff_tester) ready concurrently
  for (const t of wave2) t.status = 'completed';
  const wave3 = readyByDependencyDepth(plan.tasks);
  assert.deepEqual(
    new Set(wave3.map((t) => t.id)),
    new Set(['verifier_a', 'verifier_b', 'verifier_c', 'diff_tester']),
  );
  assert.equal(plan.tasks.find((t) => t.id === 'diff_tester')?.access, 'read');

  // Read-only mode clamps write seats to read
  const roPlan = buildShiftArenaPlan('Audit only', { connectionId: 'deepseek', model: 'deepseek-flash' }, true);
  assert.ok(roPlan.tasks.every((t) => t.access === 'read'));
});

test('api-model: ToolLoopGuard catches repeated identical calls', () => {
  const guard = new ToolLoopGuard();
  assert.equal(guard.check('read_file', '{"path":"a.ts"}'), null);
  assert.equal(guard.check('read_file', '{"path":"a.ts"}'), null);
  const warning = guard.check('read_file', '{"path":"a.ts"}');
  assert.match(warning || '', /Shift Loop Guard/);
  assert.equal(guard.interventions, 1);
});

test('api-model: apiTurn preserves reasoning_content across tool calls and recovers from finish_reason=length', async () => {
  const seenBodies = [];
  const server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => {
      const body = JSON.parse(raw);
      seenBodies.push(body);
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });

      if (seenBodies.length === 1) {
        // Turn 1: emits reasoning_content + tool call (model_info)
        res.write(`data: ${JSON.stringify({ model: 'deepseek-flash', choices: [{ index: 0, delta: { reasoning_content: 'thinking turn 1' }, finish_reason: null }] })}\n\n`);
        res.write(`data: ${JSON.stringify({ model: 'deepseek-flash', choices: [{ index: 0, delta: { tool_calls: [{ index: 0, id: 'call_1', type: 'function', function: { name: 'model_info', arguments: '{}' } }] }, finish_reason: null }] })}\n\n`);
        res.write(`data: ${JSON.stringify({ model: 'deepseek-flash', choices: [{ index: 0, delta: {}, finish_reason: 'tool_calls' }], usage: { prompt_tokens: 100, completion_tokens: 20 } })}\n\n`);
        res.end('data: [DONE]\n\n');
      } else if (seenBodies.length === 2) {
        // Turn 2: verify prior assistant message carried reasoning_content back, then simulate finish_reason=length
        const priorAssistant = body.messages.find((m) => m.role === 'assistant');
        assert.equal(priorAssistant?.reasoning_content, 'thinking turn 1');
        res.write(`data: ${JSON.stringify({ model: 'deepseek-flash', choices: [{ index: 0, delta: { reasoning_content: 'cut off mid-thought' }, finish_reason: null }] })}\n\n`);
        res.write(`data: ${JSON.stringify({ model: 'deepseek-flash', choices: [{ index: 0, delta: {}, finish_reason: 'length' }], usage: { prompt_tokens: 150, completion_tokens: 40 } })}\n\n`);
        res.end('data: [DONE]\n\n');
      } else {
        // Turn 3: final text answer after graceful continuation
        res.write(`data: ${JSON.stringify({ model: 'deepseek-flash', choices: [{ index: 0, delta: { content: 'ALL_DONE' }, finish_reason: null }] })}\n\n`);
        res.write(`data: ${JSON.stringify({ model: 'deepseek-flash', choices: [{ index: 0, delta: {}, finish_reason: 'stop' }], usage: { prompt_tokens: 180, completion_tokens: 10 } })}\n\n`);
        res.end('data: [DONE]\n\n');
      }
    });
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();

  try {
    const emitted = [];
    const ctx = {
      session: {
        id: 'sess-arena-test',
        title: 'test',
        status: 'running',
        updatedAt: Date.now(),
        connectionId: 'deepseek',
        model: 'deepseek-flash',
        mode: 'ask',
        workspacePath: null,
        executionPath: '/tmp',
        baseline: null,
        applied: null,
        skillId: null,
      },
      turnId: 'turn-1',
      signal: new AbortController().signal,
      pendingTools: new Set(),
      modelIdentity: () => ({ requestedModel: 'deepseek-flash', reportedModel: 'deepseek-flash' }),
      emit: (kind, data) => emitted.push({ kind, data }),
      approve: async () => true,
    };

    const profile = {
      id: 'deepseek',
      label: 'DeepSeek',
      kind: 'openai-compatible',
      baseUrl: `http://127.0.0.1:${port}/v1`,
      model: 'deepseek-flash',
    };

    await apiTurn(ctx, profile, 'test-key', [{ seq: 1, sessionId: 'sess-arena-test', turnId: 'turn-1', at: Date.now(), kind: 'user.message', data: { text: 'check model' } }], '');
    assert.equal(seenBodies.length, 3);
    assert.ok(emitted.some((e) => e.kind === 'assistant.message' && e.data.text === 'ALL_DONE'));
  } finally {
    server.close();
  }
});
