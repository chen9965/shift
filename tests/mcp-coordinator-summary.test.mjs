import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { HeadlessShift } from '../dist/mcp/runtime.js';
import { createMcpHandler } from '../dist/mcp/server.js';
import { currentPlannerDelivery } from '../dist/server/teams.js';
import { createMockModelServer } from './helpers/mock-model-server.mjs';

test('MCP parallel run and status return the coordinator synthesis across independent leaves', async t => {
  const dataDir = await mkdtemp(path.join(os.tmpdir(), 'shift-mcp-summary-'));
  const mock = await createMockModelServer({ models: ['local-model'] });
  const runtime = await HeadlessShift.open({
    dataDir, env: { SHIFT_BASE_URL: mock.baseUrl, SHIFT_MODEL: 'local-model' },
  });
  t.after(async () => {
    await runtime.close();
    await mock.close();
    await rm(dataDir, { recursive: true, force: true, maxRetries: 5 });
  });

  const synthesis = 'Choose B given the cost and latency constraints.';
  mock.when(() => true, async r => {
    if (r.toolResults.length) return { text: synthesis };
    if (r.lastUserText.includes('Evaluate cost')) return { text: 'A is cheaper.' };
    if (r.lastUserText.includes('Evaluate latency')) return { text: 'B is faster.' };
    const tasks = ['cost', 'latency'].map(id => ({
      id, title: id, instruction: 'Evaluate ' + id, access: 'read', dependsOn: [],
    }));
    return { toolCalls: [{ name: 'delegate_tasks', arguments: { tasks } }] };
  });

  const handle = createMcpHandler(runtime, 'test', null);
  const call = async (name, args) => (await handle({
    jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args },
  })).result;
  const response = await call('shift_parallel_run', { goal: 'Compare A and B', readOnly: true });
  const run = response.structuredContent;
  assert.equal(run.status, 'completed');
  assert.deepEqual(run.tasks.map(t => t.summary), ['A is cheaper.', 'B is faster.']);
  for (const result of [response, await call('shift_run_status', { runId: run.runId })]) {
    assert.equal(result.structuredContent.finalSummary, synthesis);
    assert.ok(result.content[0].text.includes(synthesis));
  }

  const saved = runtime.teams.get(run.runId);
  saved.tasks[0].attempts.at(-1).sessionId = 'retried-worker';
  assert.equal(currentPlannerDelivery(saved), undefined, 'a retry invalidates the old synthesis');
});
