import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { auditUnifiedDiff, formatPatchAuditMarkdown } from '../dist/core/patch-audit.js';
import { compactHandoffText } from '../dist/core/handoff-compact.js';
import { buildPresetPlan, readyByDependencyDepth } from '../dist/server/team-plan.js';
import { HeadlessShift } from '../dist/mcp/runtime.js';
import { createMcpHandler } from '../dist/mcp/server.js';
import { createMockModelServer } from './helpers/mock-model-server.mjs';

test('handoff-compact: strips ANSI noise, deduplicates repeated lines, and preserves high-signal evidence under budget', () => {
  const noisy = [
    '\x1b[32m### Scout Summary\x1b[0m',
    ...Array.from({ length: 40 }, () => 'verbose downloading progress line...'),
    '[R1] Must validate null workspacePath cleanly',
    'src/server/teams.ts:522 handle null workspacePath',
    ...Array.from({ length: 40 }, () => 'more filler output chunk abcdefghijklmnopqrstuvwxyz'),
    'VERDICT: PASS — all checks green',
  ].join('\n');

  const compact = compactHandoffText(noisy, 450);
  assert.ok(!compact.includes('\x1b['), 'ANSI escape codes must be stripped');
  assert.match(compact, /repeated \d+ more times/);
  assert.match(compact, /\[R1\] Must validate null workspacePath/);
  assert.match(compact, /VERDICT: PASS/);
  assert.ok(compact.length < noisy.length / 4);
});

test('patch-audit: detects skipped tests, dropped assertions, secrets, empty catch, and passes clean diffs', () => {
  const dirtyDiff = [
    'diff --git a/tests/app.test.mjs b/tests/app.test.mjs',
    '--- a/tests/app.test.mjs',
    '+++ b/tests/app.test.mjs',
    '@@ -1,6 +1,5 @@',
    '-assert.equal(run(1), 2);',
    '-assert.equal(run(2), 4);',
    '+it.skip("broken edge case", () => {});',
    'diff --git a/src/handler.ts b/src/handler.ts',
    '--- a/src/handler.ts',
    '+++ b/src/handler.ts',
    '@@ -10,2 +10,5 @@',
    '+const token = "sk-proj-1234567890abcdefghijklmnop";',
    '+try { doWork(); } catch (e) {}',
  ].join('\n');

  const dirty = auditUnifiedDiff(dirtyDiff, [], { untrackedFiles: ['probe_tmp.js'] });
  assert.equal(dirty.verdict, 'FAIL');
  const rules = new Set(dirty.findings.map((f) => f.rule));
  assert.ok(rules.has('test-skip-added'));
  assert.ok(rules.has('assertions-weakened'));
  assert.ok(rules.has('secret-leak'));
  assert.ok(rules.has('empty-catch-block'));
  assert.ok(rules.has('untracked-probe-file'));
  assert.match(formatPatchAuditMarkdown(dirty), /FAIL/);

  const cleanDiff = [
    'diff --git a/src/math.ts b/src/math.ts',
    '--- a/src/math.ts',
    '+++ b/src/math.ts',
    '@@ -1,2 +1,3 @@',
    '+export const double = (n: number) => n * 2;',
    'diff --git a/tests/math.test.mjs b/tests/math.test.mjs',
    '--- a/tests/math.test.mjs',
    '+++ b/tests/math.test.mjs',
    '@@ -1,1 +1,2 @@',
    '+assert.equal(double(3), 6);',
  ].join('\n');

  const clean = auditUnifiedDiff(cleanDiff);
  assert.equal(clean.verdict, 'PASS');
  assert.equal(clean.score, 100);
  assert.equal(clean.findings.length, 0);
});

test('arena-fast: builds validated 5-seat 3-wave parallel DAG', () => {
  const plan = buildPresetPlan('arena-fast', 'Fix retry timeout edge case', {
    connectionId: 'deepseek',
    model: 'deepseek-chat',
  });
  assert.equal(plan.workers.length, 5);
  assert.equal(plan.tasks.length, 5);
  assert.equal(plan.finalArtifactTaskId, 'judge_fast');

  const wave1 = readyByDependencyDepth(plan.tasks);
  assert.deepEqual(wave1.map((t) => t.id), ['scout_fast']);
  for (const t of wave1) t.status = 'completed';

  const wave2 = readyByDependencyDepth(plan.tasks);
  assert.deepEqual(new Set(wave2.map((t) => t.id)), new Set(['candidate_a', 'candidate_b', 'spec_tester']));
  assert.equal(plan.tasks.find((t) => t.id === 'candidate_a')?.access, 'write');
  assert.equal(plan.tasks.find((t) => t.id === 'candidate_b')?.access, 'write');
  assert.equal(plan.tasks.find((t) => t.id === 'spec_tester')?.access, 'read');
  for (const t of wave2) t.status = 'completed';

  const wave3 = readyByDependencyDepth(plan.tasks);
  assert.deepEqual(wave3.map((t) => t.id), ['judge_fast']);
});

test('mcp: JSON-RPC handler executes initialize, tools/list, shift_connections, shift_arena_solve (fast), and shift_run_status', async (t) => {
  const dataDir = await realpath(await mkdtemp(path.join(os.tmpdir(), 'shift-mcp-test-')));
  const mock = await createMockModelServer({ models: ['mock-cheap-flash'] });
  const prevKey = process.env.SHIFT_API_KEY;
  process.env.SHIFT_API_KEY = 'mock-key';
  const runtime = await HeadlessShift.open({
    dataDir,
    env: {
      SHIFT_BASE_URL: mock.baseUrl,
      SHIFT_API_KEY: 'mock-key',
      SHIFT_MODEL: 'mock-cheap-flash',
    },
  });
  t.after(async () => {
    if (prevKey === undefined) delete process.env.SHIFT_API_KEY;
    else process.env.SHIFT_API_KEY = prevKey;
    await runtime.close();
    await mock.close();
    await rm(dataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  });

  mock.when(
    () => true,
    async () => ({
      text: 'WINNER: A — verified all acceptance criteria and edge cases.',
      usage: { inputTokens: 120, outputTokens: 45 },
    }),
  );

  const handle = createMcpHandler(runtime, '0.3.0', null);

  const init = await handle({
    jsonrpc: '2.0',
    id: 1,
    method: 'initialize',
    params: { protocolVersion: '2025-03-26', clientInfo: { name: 'test-agent', version: '1.0' } },
  });
  assert.equal(init.result.protocolVersion, '2025-03-26');
  assert.equal(init.result.serverInfo.name, 'shift');

  const toolsResp = await handle({ jsonrpc: '2.0', id: 2, method: 'tools/list' });
  const toolNames = toolsResp.result.tools.map((item) => item.name);
  assert.deepEqual(toolNames, ['shift_arena_solve', 'shift_parallel_run', 'shift_run_status', 'shift_connections']);

  const connResp = await handle({
    jsonrpc: '2.0',
    id: 3,
    method: 'tools/call',
    params: { name: 'shift_connections', arguments: {} },
  });
  assert.ok(connResp.result.structuredContent.recommended);
  assert.equal(connResp.result.structuredContent.recommended.model, 'mock-cheap-flash');

  const solveResp = await handle({
    jsonrpc: '2.0',
    id: 4,
    method: 'tools/call',
    params: {
      name: 'shift_arena_solve',
      arguments: {
        goal: 'Implement safe JSON parser with fallback',
        tier: 'fast',
        readOnly: true,
        wait: true,
      },
    },
  });
  assert.ok(!solveResp.result.isError, `Unexpected MCP tool error: ${JSON.stringify(solveResp.result)}`);
  const runData = solveResp.result.structuredContent;
  assert.equal(runData.preset, 'arena-fast');
  assert.equal(runData.workspacePath, null);
  assert.equal(runData.status, 'completed');
  assert.equal(runData.progress.done, 5);
  assert.equal(runData.progress.total, 5);
  assert.match(solveResp.result.content[0].text, /WINNER: A/);

  const statusResp = await handle({
    jsonrpc: '2.0',
    id: 5,
    method: 'tools/call',
    params: { name: 'shift_run_status', arguments: { runId: runData.runId } },
  });
  assert.equal(statusResp.result.structuredContent.runId, runData.runId);
  assert.equal(statusResp.result.structuredContent.status, 'completed');
});

test('cli & skills: shift mcp stdio subprocess responds cleanly and shift setup --install-skills installs valid SKILL.md', async (t) => {
  const tmpDir = await realpath(await mkdtemp(path.join(os.tmpdir(), 'shift-cli-mcp-')));
  const dataDir = path.join(tmpDir, 'mcp-data');
  const skillsTarget = path.join(tmpDir, 'installed-skills');
  t.after(async () => {
    await rm(tmpDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  });

  // 1. Validate portable skills pack frontmatter (all 3 skills)
  for (const name of ['shift-arena', 'shift-parallel', 'shift-worktree-review']) {
    const skillRaw = await readFile(path.resolve('skills', name, 'SKILL.md'), 'utf8');
    assert.match(skillRaw, new RegExp(`^---\\r?\\nname:\\s*${name}\\r?\\n`));
    assert.match(skillRaw, /description:\s*.+/);
    assert.match(skillRaw, /license:\s*MIT/);
  }

  // 2. Test `shift setup --install-skills --target <dir>` installs all 3 skills
  await new Promise((resolve, reject) => {
    const setupProc = spawn(process.execPath, ['dist/cli.js', 'setup', '--install-skills', '--target', skillsTarget], {
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let out = '';
    setupProc.stdout.on('data', (d) => (out += d.toString()));
    setupProc.on('error', reject);
    setupProc.on('close', (code) => {
      try {
        assert.equal(code, 0);
        assert.match(out, /npx skills add chen9965\/shift/);
        for (const name of ['shift-arena', 'shift-parallel', 'shift-worktree-review']) {
          assert.ok(existsSync(path.join(skillsTarget, name, 'SKILL.md')), `Expected installed ${name}/SKILL.md`);
        }
        resolve();
      } catch (e) {
        reject(e);
      }
    });
  });

  // 3. Use the generated configuration unchanged, including from a different cwd.
  const setup = spawnSync(process.execPath, ['dist/cli.js', 'setup', '--mcp-json', '--data-dir', dataDir], {encoding:'utf8'});
  assert.equal(setup.status, 0, setup.stderr);
  const { command, args } = JSON.parse(setup.stdout).mcpServers.shift;
  assert.equal(command, process.execPath);
  assert.deepEqual(args, [await realpath('dist/cli.js'), 'mcp', '--no-workspace', '--data-dir', dataDir]);
  const responses = await new Promise((resolve, reject) => {
    const proc = spawn(command, args, {
      cwd: tmpDir,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    const received = [];
    let buffer = '';
    const timer = setTimeout(() => {
      proc.kill();
      reject(new Error(`Timed out waiting for MCP stdio responses. Got: ${JSON.stringify(received)}`));
    }, 10000);

    proc.stdout.on('data', (chunk) => {
      buffer += chunk.toString('utf8');
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() ?? '';
      for (const line of lines) {
        if (!line.trim()) continue;
        received.push(JSON.parse(line));
        if (received.length >= 2) {
          clearTimeout(timer);
          proc.stdin.end();
          resolve(received);
        }
      }
    });
    proc.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });

    proc.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 10, method: 'initialize', params: { protocolVersion: '2024-11-05' } }) + '\n');
    proc.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 11, method: 'tools/list' }) + '\n');
  });

  assert.equal(responses[0].id, 10);
  assert.equal(responses[0].result.serverInfo.name, 'shift');
  assert.equal(responses[0].result.serverInfo.version, JSON.parse(await readFile('package.json', 'utf8')).version);
  assert.equal(responses[1].id, 11);
  assert.equal(responses[1].result.tools.length, 4);
});

test('setup never overwrites an existing skill, leaks secrets into config, or mixes JSON with writes', async t => {
  const target = await realpath(await mkdtemp(path.join(os.tmpdir(), 'shift existing skills ')));
  t.after(() => rm(target, { recursive:true, force:true, maxRetries:5, retryDelay:100 }));
  const invoke = (...args) => spawnSync(process.execPath, ['dist/cli.js','setup',...args], {
    encoding:'utf8', env:{ ...process.env, AIMLAPI_API_KEY:'private-test-value' },
  });
  const install = ['--install-skills','--target',target];
  const rejected = invoke('--mcp-json', ...install);
  assert.notEqual(rejected.status, 0);
  assert.match(rejected.stderr, /separately/);
  assert.ok(!existsSync(path.join(target, 'shift-arena')));
  const config = invoke('--mcp-json','--data-dir',target);
  assert.equal(config.status, 0, config.stderr);
  assert.equal(JSON.parse(config.stdout).mcpServers.shift.args.at(-1), target);
  assert.doesNotMatch(config.stdout, /private-test-value|AIMLAPI_API_KEY|@shift-run\/cli/);
  assert.equal(invoke(...install).status, 0);
  const skill = path.join(target, 'shift-arena', 'SKILL.md');
  await writeFile(skill, 'Custom local instructions.');
  const second = invoke(...install);
  assert.equal(second.status, 0, second.stderr);
  assert.match(second.stdout, /Kept existing/);
  assert.equal(await readFile(skill,'utf8'), 'Custom local instructions.');
});

test('MCP respects --no-workspace across prompts and tools and rejects ambiguous flags before dispatch', async () => {
  const seen = [];
  const runtime = {
    runParallel: async opts => { seen.push(opts); throw new Error('stop before dispatch'); },
    getRunStatus: async () => { throw new Error('unexpected lookup'); },
  };
  const call = (handle,name,args) => handle({jsonrpc:'2.0',id:2,method:'tools/call',params:{name,arguments:args}});
  const handle=createMcpHandler(runtime,'test',null);
  const prompt=await handle({jsonrpc:'2.0',id:1,method:'prompts/get',params:{name:'shift-arena-fast',arguments:{goal:'inspect'}}});
  const text=prompt.result.messages[0].content.text;
  assert.ok(!text.includes(process.cwd()));
  assert.match(text,/readOnly=true/);
  for(const name of ['shift_arena_solve','shift_parallel_run']) {
    await call(handle,name,{goal:'inspect'});
    assert.equal(seen.pop().workspacePath,null);
    await call(handle,name,{goal:'inspect',workspacePath:os.tmpdir()});
    assert.equal(seen.pop().workspacePath,os.tmpdir());
    await call(createMcpHandler(runtime,'test',os.tmpdir()),name,{goal:'inspect'});
    assert.equal(seen.pop().workspacePath,os.tmpdir());
    for(const invalid of [{workspacePath:''},{workspacePath:'relative'},{readOnly:'false'},{wait:1}]) {
      assert.ok((await call(handle,name,invalid)).result.isError);
    }
  }
  assert.match((await call(handle,'shift_arena_solve',{tier:'invalid'})).result.content[0].text,/tier must/);
  assert.match((await call(handle,'shift_run_status',{runId:'x',includeDiff:'false'})).result.content[0].text,/includeDiff must/);
  assert.equal(seen.length,0);
});

test('MCP wait rejects a failed timeout lookup and releases its listener', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  const runtime = Object.create(HeadlessShift.prototype);
  runtime.listeners = new Set();
  let reads = 0;
  runtime.teams = { details() {
    if (++reads > 1) throw new Error('run no longer available');
    return { status: 'running', tasks: [], planning: [] };
  } };
  const waiting = runtime.waitForTerminal('run', 100);
  const rejected = assert.rejects(waiting, /run no longer available/);
  t.mock.timers.tick(100);
  await rejected;
  assert.equal(runtime.listeners.size, 0);
  t.mock.timers.tick(500);
  assert.equal(reads, 2);
});

test('MCP wait returns the latest running snapshot at the deadline', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  const runtime = Object.create(HeadlessShift.prototype);
  runtime.listeners = new Set();
  const latest = { status: 'running', tasks: [], planning: [] };
  runtime.teams = { details: () => latest };
  const waiting = runtime.waitForTerminal('run', 100);
  t.mock.timers.tick(100);
  assert.equal(await waiting, latest);
  assert.equal(runtime.listeners.size, 0);
});

test('MCP wait respects stopOnApproval when the deadline beats the first poll', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  const runtime = Object.create(HeadlessShift.prototype);
  runtime.listeners = new Set();
  const run = { status: 'running', tasks: [{ id: 'worker' }], planning: [] };
  runtime.teams = { details: () => run };
  const waiting = runtime.waitForTerminal('run', 100, true);
  run.attention = { worker: { approval: true } };
  const rejected = assert.rejects(waiting, /Approval required/);
  t.mock.timers.tick(100);
  await rejected;
  assert.equal(runtime.listeners.size, 0);
});

test('MCP uses exact worker accounts, rejects ambiguous matches and returns the live model receipt', async t => {
  const dataDir=await realpath(await mkdtemp(path.join(os.tmpdir(),'shift-mcp-workers-')));
  const main=await createMockModelServer({models:['main']});
  const pool=await createMockModelServer({models:['small']});
  const runtime=await HeadlessShift.open({dataDir,env:{}});
  t.after(async()=>{
    await runtime.close();
    await Promise.all([main.close(),pool.close()]);
    await rm(dataDir,{recursive:true,force:true,maxRetries:5});
  });
  const register=(label,server,model)=>runtime.connections.add({
    kind:'openai-compatible',baseUrl:server.baseUrl,label,model,
  },()=>false);
  const one=register('Primary',main,'main');
  const two=register('Primary',pool,'small');
  const handle=createMcpHandler(runtime,'0.4.0',dataDir);
  const schema=await handle({jsonrpc:'2.0',id:1,method:'tools/list'});
  for(const tool of schema.result.tools.filter(x=>['shift_parallel_run','shift_arena_solve'].includes(x.name))){
    const p=tool.inputSchema.properties;
    assert.ok(p.workerConnectionId && p.workerModel && p.taskSkillId);
  }
  const run=(options={})=>handle({jsonrpc:'2.0',id:2,method:'tools/call',params:{
    name:'shift_parallel_run',arguments:{connectionId:one.id,goal:'Compare sizes',readOnly:true,wait:true,...options},
  }});
  for (const bad of [{workerConnectionId:'Primary'},{workerConnectionId:'openai-compatible'},{workerModel:' '},{workerConnectionId:'absent'},{workerModel:55}]) {
    const invalid=await run(bad);
    assert.ok(invalid.result.isError);
  }
  assert.equal(main.requests.length+pool.requests.length,0);
  main.setDefault(r=>r.toolResults.length ? {text:'Two answers checked.'} : {
    toolCalls:[{id:'first',name:'delegate_tasks',arguments:{tasks:['a','b'].map(id=>({
      id,access:'read',instruction:'Inspect '+id,dependsOn:[],
    }))}}],
  });
  pool.setDefault({text:'Inspected'});
  const out=await run({workerConnectionId:two.id,workerModel:'small',taskSkillId:'product-review'});
  assert.ok(!out.result.isError,JSON.stringify(out.result.content));
  const report=out.result.structuredContent;
  assert.equal(report.status,'completed');
  assert.equal(report.execution.apiRequests,4);
  assert.deepEqual(main.requests.map(r=>r.model),['main','main']);
  assert.deepEqual(pool.requests.map(r=>r.model),['small','small']);
  assert.match(out.result.content[0].text,/4 API attempts/);
  assert.match(out.result.content[0].text,/cost unreported/);
  for (const entry of [...main.requests,...pool.requests]) assert.match(entry.systemText,/Act as a product reviewer/);
});
