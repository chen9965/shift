import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DeepSeekClient,
  PROVIDER_PRESETS,
  buildAssistantHistoryMessage,
  createLedger,
  estimateCallCostUsd,
  extractUsage,
  isDeepSeekPeakHour,
  recordLedgerCall,
  resolveProviderConfig,
  summarizeLedger,
} from '../experiments/swebench-pro/providers.mjs';
import { parseTaskToml, truncateHeadTail } from '../experiments/swebench-pro/sandbox.mjs';
import {
  ShiftLoopGuard,
  looksMutatingBash,
  parseVerifierVerdict,
  runShiftTeam,
  runSingleBaseline,
} from '../experiments/swebench-pro/agents.mjs';
import {
  SMOKE5_IDS,
  buildSummaryReport,
  parseCliArgs,
  renderMarkdownReport,
} from '../experiments/swebench-pro/runner.mjs';

test('providers: peak vs off-peak schedule and cost accounting', () => {
  // Saturday 02:00 UTC -> off-peak (weekend)
  assert.equal(isDeepSeekPeakHour(new Date('2026-12-05T02:00:00Z')), false);
  // Monday 02:00 UTC (Beijing 10:00) -> peak
  assert.equal(isDeepSeekPeakHour(new Date('2026-12-07T02:00:00Z')), true);
  // Monday 05:00 UTC (Beijing 13:00) -> off-peak
  assert.equal(isDeepSeekPeakHour(new Date('2026-12-07T05:00:00Z')), false);
  // Monday 07:00 UTC (Beijing 15:00) -> peak
  assert.equal(isDeepSeekPeakHour(new Date('2026-12-07T07:00:00Z')), true);

  const usage = extractUsage({
    prompt_tokens: 100_000,
    completion_tokens: 10_000,
    prompt_tokens_details: { cached_tokens: 90_000 },
    completion_tokens_details: { reasoning_tokens: 7_000 },
  });
  assert.equal(usage.uncachedInputTokens, 10_000);
  assert.equal(usage.cachedTokens, 90_000);
  assert.equal(usage.reasoningTokens, 7_000);

  const offPeakUsd = estimateCallCostUsd(usage, PROVIDER_PRESETS.deepseek.pricing, new Date('2026-12-05T10:00:00Z'));
  // 0.01M * 0.15 + 0.09M * 0.003 + 0.01M * 0.60 = 0.0015 + 0.00027 + 0.006 = 0.00777
  assert.ok(Math.abs(offPeakUsd - 0.00777) < 1e-9);

  const ledger = createLedger(PROVIDER_PRESETS.deepseek.pricing);
  recordLedgerCall(ledger, usage, 1250, new Date('2026-12-05T10:00:00Z'));
  const summary = summarizeLedger(ledger);
  assert.equal(summary.calls, 1);
  assert.equal(summary.cacheHitRate, 0.9);
  assert.ok(summary.estimatedUsd > 0.007 && summary.estimatedUsd < 0.008);
});

test('providers: preserves reasoning_content and injects x-opencode-session / cache_preference', async () => {
  const seenRequests = [];
  const fakeFetch = async (url, init) => {
    seenRequests.push({ url, headers: init.headers, body: JSON.parse(init.body) });
    return {
      ok: true,
      status: 200,
      headers: new Map(),
      text: async () =>
        JSON.stringify({
          id: 'chatcmpl-1',
          model: 'deepseek-v4.1-flash',
          choices: [
            {
              finish_reason: 'stop',
              message: {
                role: 'assistant',
                content: 'done',
                reasoning_content: 'step by step thinking',
              },
            },
          ],
          usage: {
            prompt_tokens: 1000,
            completion_tokens: 100,
            prompt_tokens_details: { cached_tokens: 800 },
          },
        }),
    };
  };

  const ocCfg = resolveProviderConfig({ provider: 'opencode-go', apiKey: 'test-key' }, {});
  assert.equal(ocCfg.sendOpencodeSession, true);
  assert.equal(ocCfg.baseUrl, 'https://opencode.ai/zen/go/v1');

  const client = new DeepSeekClient(ocCfg, { fetchImpl: fakeFetch });
  const res = await client.chat({
    messages: [{ role: 'user', content: 'hi' }],
    tools: [{ type: 'function', function: { name: 'noop', parameters: { type: 'object', properties: {} } } }],
    sessionId: 'sess-sticky-1',
    reasoningEffort: 'max',
  });

  assert.equal(seenRequests.length, 1);
  assert.equal(seenRequests[0].headers['x-opencode-session'], 'sess-sticky-1');
  assert.equal(seenRequests[0].body.tool_choice, 'auto');
  assert.equal(seenRequests[0].body.reasoning_effort, 'max');
  assert.equal(res.message.reasoning_content, 'step by step thinking');

  const historyMsg = buildAssistantHistoryMessage({
    content: '',
    reasoning_content: 'keep me',
    tool_calls: [{ id: 'tc_1', type: 'function', function: { name: 'read_file', arguments: '{"path":"a.py"}' } }],
  });
  assert.equal(historyMsg.reasoning_content, 'keep me');
  assert.equal(historyMsg.tool_calls[0].id, 'tc_1');
});

test('sandbox helpers & loop guard & read-only bash guard', () => {
  const parsed = parseTaskToml(`
[agent]
network_mode = "no-network"
timeout_sec = 3000.0
[environment]
docker_image = "ghcr.io/scaleapi/swe-bench_pro-v2:instance_test"
cpus = 2
memory_mb = 4096
`);
  assert.equal(parsed.dockerImage, 'ghcr.io/scaleapi/swe-bench_pro-v2:instance_test');
  assert.equal(parsed.cpus, 2);
  assert.equal(parsed.memoryMb, 4096);

  const trunc = truncateHeadTail('A'.repeat(200) + 'B'.repeat(200), 180);
  assert.match(trunc, /truncated/);

  assert.equal(looksMutatingBash('pytest -q tests/test_a.py'), false);
  assert.equal(looksMutatingBash('rg foo src/ > /dev/null 2>&1'), false);
  assert.equal(looksMutatingBash('rm -rf src/'), true);
  assert.equal(looksMutatingBash('sed -i "s/a/b/" file.py'), true);
  assert.equal(looksMutatingBash('echo hi > repo_file.txt'), true);

  const guard = new ShiftLoopGuard();
  assert.equal(guard.checkAndRecord('read_file', { path: 'a.py' }), null);
  const nudge = guard.checkAndRecord('read_file', { path: 'a.py' });
  assert.match(nudge, /SHIFT LOOP GUARD/);
  assert.equal(guard.interventions, 1);

  assert.equal(parseVerifierVerdict('All checks green.\nVERDICT: PASS'), 'PASS');
  assert.equal(parseVerifierVerdict('Found bug #1.\nVERDICT: REVISE'), 'REVISE');
  assert.equal(parseVerifierVerdict('Ambiguous output without tag'), 'REVISE');
});

test('agents: deterministic end-to-end shift-team (Parallel Scouts -> Implementer -> Verifier REVISE -> Refiner -> Verifier PASS)', async () => {
  const files = new Map([['app.py', 'def add(a, b):\n    return a - b\n']]);
  let revisionApplied = false;

  const fakeSandbox = {
    async readFile(p) {
      return { exitCode: 0, stdout: `FILE: ${p}\n1 | ${files.get(p) || ''}` };
    },
    async searchCode() {
      return { exitCode: 0, output: 'app.py:1:def add(a, b):' };
    },
    async listFiles() {
      return { exitCode: 0, output: 'app.py\ntest_app.py' };
    },
    async editFile(p, oldStr, newStr) {
      const cur = files.get(p) || '';
      if (!cur.includes(oldStr)) return { exitCode: 3, output: 'ERROR: not found' };
      files.set(p, cur.replace(oldStr, newStr));
      if (newStr.includes('int(a) + int(b)')) revisionApplied = true;
      return { exitCode: 0, output: `OK: updated ${p}` };
    },
    async writeFile(p, content) {
      files.set(p, content);
      return { exitCode: 0, output: `OK: wrote ${p}` };
    },
    async exec(cmd) {
      if (cmd.includes('git status')) {
        return { exitCode: 0, stdout: ' M app.py\n', stderr: '', output: ' M app.py' };
      }
      return { exitCode: 0, stdout: '1 passed', stderr: '', output: '1 passed' };
    },
    async getGitDiff() {
      return `diff --git a/app.py b/app.py\n+ ${files.get('app.py')}`;
    },
    async capturePatch() {
      const patch = `diff --git a/app.py b/app.py\n+${files.get('app.py')}`;
      return { patch, bytes: patch.length, sha256: 'deadbeef1234', diffStat: 'app.py | 2 +-', changedFiles: ['app.py'] };
    },
  };

  // Track which assistant roles were invoked and verify reasoning_content roundtrips cleanly
  const roleTurnCounts = new Map();
  let verifierRounds = 0;

  const fakeFetch = async (_url, init) => {
    const body = JSON.parse(init.body);
    const sys = body.messages[0].content;
    // Check that every prior assistant message carrying reasoning_content was preserved
    for (const m of body.messages) {
      if (m.role === 'assistant') {
        assert.ok(typeof m.reasoning_content === 'string' && m.reasoning_content.length > 0);
      }
    }

    let roleKey = 'single';
    if (sys.includes('Codebase & Interface Scout')) roleKey = 'scout-code';
    else if (sys.includes('Test & Requirements Scout')) roleKey = 'scout-tests';
    else if (sys.includes('Focused Implementer')) roleKey = 'implementer';
    else if (sys.includes('Targeted Patch Refiner')) roleKey = 'refiner';
    else if (sys.includes('Adversarial Verifier')) roleKey = 'verifier';

    const n = (roleTurnCounts.get(roleKey) || 0) + 1;
    roleTurnCounts.set(roleKey, n);

    let msg;
    if (roleKey === 'scout-code') {
      msg = n === 1
        ? { role: 'assistant', content: '', reasoning_content: 'find add()', tool_calls: [{ id: 'sc1', type: 'function', function: { name: 'search_code', arguments: '{"pattern":"def add"}' } }] }
        : { role: 'assistant', content: 'Architecture Map: `app.py` defines `add(a, b)`.', reasoning_content: 'mapped' };
    } else if (roleKey === 'scout-tests') {
      msg = n === 1
        ? { role: 'assistant', content: '', reasoning_content: 'discover tests', tool_calls: [{ id: 'st1', type: 'function', function: { name: 'run_readonly_bash', arguments: '{"command":"pytest -q"}' } }] }
        : { role: 'assistant', content: 'Test cmd: `pytest -q`. Checklist: 1) return sum; 2) coerce numeric strings.', reasoning_content: 'checked' };
    } else if (roleKey === 'implementer') {
      msg = n === 1
        ? { role: 'assistant', content: '', reasoning_content: 'fix minus to plus', tool_calls: [{ id: 'im1', type: 'function', function: { name: 'edit_file', arguments: JSON.stringify({ path: 'app.py', old_string: 'return a - b', new_string: 'return a + b' }) } }] }
        : { role: 'assistant', content: 'Implemented sum fix in app.py.', reasoning_content: 'done' };
    } else if (roleKey === 'verifier') {
      if (!revisionApplied) {
        verifierRounds += 1;
        msg = { role: 'assistant', content: 'Defect 1: numeric string coercion missing.\nVERDICT: REVISE', reasoning_content: 'found edge case' };
      } else {
        verifierRounds += 1;
        msg = { role: 'assistant', content: 'All checklist items verified.\nVERDICT: PASS', reasoning_content: 'all good' };
      }
    } else if (roleKey === 'refiner') {
      msg = n === 1
        ? { role: 'assistant', content: '', reasoning_content: 'add int coercion', tool_calls: [{ id: 'rf1', type: 'function', function: { name: 'edit_file', arguments: JSON.stringify({ path: 'app.py', old_string: 'return a + b', new_string: 'return int(a) + int(b)' }) } }] }
        : { role: 'assistant', content: 'Fixed edge case and re-ran pytest.', reasoning_content: 'fixed' };
    } else {
      msg = n === 1
        ? { role: 'assistant', content: '', reasoning_content: 'single edit', tool_calls: [{ id: 'sg1', type: 'function', function: { name: 'edit_file', arguments: JSON.stringify({ path: 'app.py', old_string: 'return a - b', new_string: 'return a + b' }) } }] }
        : { role: 'assistant', content: 'Fixed.', reasoning_content: 'done' };
    }

    return {
      ok: true,
      status: 200,
      headers: new Map(),
      text: async () =>
        JSON.stringify({
          id: `resp-${roleKey}-${n}`,
          model: 'deepseek-v4.1-flash',
          choices: [{ finish_reason: msg.tool_calls ? 'tool_calls' : 'stop', message: msg }],
          usage: { prompt_tokens: 500, completion_tokens: 80, prompt_tokens_details: { cached_tokens: 400 } },
        }),
    };
  };

  const client = new DeepSeekClient(resolveProviderConfig({ provider: 'deepseek', apiKey: 'fake' }, {}), { fetchImpl: fakeFetch });

  const teamRes = await runShiftTeam(client, fakeSandbox, 'Fix add(a, b) to return int(a) + int(b)', { maxVerifyRounds: 2 });
  assert.equal(teamRes.mode, 'shift-team');
  assert.equal(teamRes.finalVerdict, 'PASS');
  assert.equal(verifierRounds, 2);
  assert.equal(revisionApplied, true);
  assert.deepEqual(
    teamRes.workers.map((w) => w.role),
    ['scout-code', 'scout-tests', 'implementer', 'verifier-r1', 'refiner-r1', 'verifier-r2'],
  );

  // Also test single baseline & report generation
  files.set('app.py', 'def add(a, b):\n    return a - b\n');
  const singleRes = await runSingleBaseline(client, fakeSandbox, 'Fix add(a, b)');
  assert.equal(singleRes.mode, 'single');
  assert.equal(singleRes.workers.length, 1);

  const summary = buildSummaryReport(
    [
      { instanceId: SMOKE5_IDS[0], mode: 'single', wallMs: 10_000, ledgerSummary: singleRes.ledgerSummary, patchInfo: singleRes.patchInfo, verifier: { passed: false, reward: 0, applyRc: 0 } },
      { instanceId: SMOKE5_IDS[0], mode: 'shift-team', wallMs: 12_000, ledgerSummary: teamRes.ledgerSummary, patchInfo: teamRes.patchInfo, verifier: { passed: true, reward: 1, applyRc: 0 } },
    ],
    { provider: 'deepseek', model: 'deepseek-flash' },
  );
  assert.equal(summary.modes.single.passRatePct, 0);
  assert.equal(summary.modes['shift-team'].passRatePct, 100);
  const md = renderMarkdownReport(summary);
  assert.match(md, /shift-team/);
  assert.match(md, /GPT-6 Astra/);

  const parsedArgs = parseCliArgs(['--mode', 'both', '--tasks', 'hard51', '--prune-image']);
  assert.equal(parsedArgs.mode, 'both');
  assert.equal(parsedArgs.tasks, 'hard51');
  assert.equal(parsedArgs.pruneImage, true);
});

test('agents: shift-arena runs 3 parallel scouts, dual isolated candidates, dual verifiers, and selects passing winner', async () => {
  const { runShiftArena, parseJudgeWinner } = await import('../experiments/swebench-pro/agents.mjs');
  assert.equal(parseJudgeWinner('Both clean.\nWINNER: B\nNONE'), 'B');

  const makeBox = (label) => {
    const files = new Map([['calc.py', 'def mul(x, y):\n    return x + y\n']]);
    return {
      async readFile(p) { return { exitCode: 0, stdout: `FILE: ${p}\n1 | ${files.get(p) || ''}` }; },
      async searchCode() { return { exitCode: 0, output: 'calc.py:1:def mul' }; },
      async listFiles() { return { exitCode: 0, output: 'calc.py' }; },
      async editFile(p, o, n) {
        files.set(p, (files.get(p) || '').replace(o, n));
        return { exitCode: 0, output: `OK(${label})` };
      },
      async writeFile(p, c) { files.set(p, c); return { exitCode: 0, output: `OK(${label})` }; },
      async writeTempFile(p, c) { files.set(p, c); return { exitCode: 0, output: `OK_TMP(${label}:${p})` }; },
      async exec(cmd) {
        if (cmd.includes('shift_spec_run.sh')) {
          const ok = (files.get('calc.py') || '').includes('return x * y\n');
          return { exitCode: ok ? 0 : 1, stdout: ok ? '[PASS] R1 mul' : '[FAIL] R1 mul', stderr: '', output: ok ? '[PASS] R1 mul' : '[FAIL] R1 mul' };
        }
        return { exitCode: 0, stdout: cmd.includes('git status') ? ' M calc.py\n' : 'ok', stderr: '', output: 'ok' };
      },
      async getGitDiff() { return `diff(${label}): ${files.get('calc.py')}`; },
      async capturePatch() {
        const patch = `PATCH_${label}:${files.get('calc.py')}`;
        return { patch, bytes: patch.length, sha256: `sha_${label}`, diffStat: 'calc.py | 1 +-', changedFiles: ['calc.py'] };
      },
    };
  };

  const sandboxA = makeBox('A');
  const sandboxB = makeBox('B');
  const seenSessions = new Set();

  const fakeFetch = async (_url, init) => {
    const body = JSON.parse(init.body);
    const sys = body.messages[0].content;
    const usr = body.messages[1].content;
    seenSessions.add(init.headers['x-opencode-session'] || 'none');

    let msg;
    if (sys.includes('Codebase & Interface Scout')) {
      msg = { role: 'assistant', content: 'Map: calc.py', reasoning_content: 'mapped' };
    } else if (sys.includes('Test & Requirements Scout')) {
      msg = { role: 'assistant', content: 'Cmd: pytest', reasoning_content: 'tested' };
    } else if (sys.includes('Edge-Case, Caller & Regression Scout')) {
      msg = { role: 'assistant', content: 'Edge: zero and negative ints', reasoning_content: 'edge' };
    } else if (sys.includes('Blind Adversarial Spec-Test Author')) {
      msg = body.messages.length === 2
        ? { role: 'assistant', content: '', reasoning_content: 'write blind spec', tool_calls: [{ id: 'sp1', type: 'function', function: { name: 'write_temp_file', arguments: JSON.stringify({ path: '/tmp/shift_spec_run.sh', content: '#!/bin/bash\necho [PASS] R1' }) } }] }
        : { role: 'assistant', content: 'Wrote /tmp/shift_spec_run.sh', reasoning_content: 'spec ready' };
    } else if (sys.includes('Candidate B')) {
      msg = body.messages.length === 2
        ? { role: 'assistant', content: '', reasoning_content: 'fix B', tool_calls: [{ id: 'b1', type: 'function', function: { name: 'edit_file', arguments: JSON.stringify({ path: 'calc.py', old_string: 'return x + y', new_string: 'return x * y' }) } }] }
        : { role: 'assistant', content: 'Candidate B done', reasoning_content: 'done B' };
    } else if (sys.includes('Focused Implementer')) {
      msg = body.messages.length === 2
        ? { role: 'assistant', content: '', reasoning_content: 'fix A buggy', tool_calls: [{ id: 'a1', type: 'function', function: { name: 'edit_file', arguments: JSON.stringify({ path: 'calc.py', old_string: 'return x + y', new_string: 'return x * y + 1' }) } }] }
        : { role: 'assistant', content: 'Candidate A done', reasoning_content: 'done A' };
    } else if (sys.includes('Adversarial Verifier')) {
      if (usr.includes('Candidate A Patch')) {
        assert.match(usr, /\[FAIL\] R1 mul/);
        msg = { role: 'assistant', content: 'Bug: +1 offset!\nVERDICT: REVISE', reasoning_content: 'caught A bug' };
      } else {
        assert.match(usr, /\[PASS\] R1 mul/);
        msg = { role: 'assistant', content: 'Spotless!\nVERDICT: PASS', reasoning_content: 'verified B' };
      }
    } else {
      msg = { role: 'assistant', content: 'WINNER: B\nNONE', reasoning_content: 'judge' };
    }

    return {
      ok: true,
      status: 200,
      headers: new Map(),
      text: async () =>
        JSON.stringify({
          id: 'arena-1',
          model: 'deepseek-v4.1-flash',
          choices: [{ finish_reason: msg.tool_calls ? 'tool_calls' : 'stop', message: msg }],
          usage: { prompt_tokens: 400, completion_tokens: 60, prompt_tokens_details: { cached_tokens: 300 } },
        }),
    };
  };

  const client = new DeepSeekClient(resolveProviderConfig({ provider: 'opencode-go', apiKey: 'fake' }, {}), { fetchImpl: fakeFetch });
  const res = await runShiftArena(client, sandboxA, sandboxB, 'Fix mul(x, y)');
  assert.equal(res.mode, 'shift-arena');
  assert.equal(res.winner, 'B');
  assert.equal(res.blindSpecAuthored, true);
  assert.equal(res.finalVerdict, 'PASS');
  assert.match(res.patchInfo.patch, /^PATCH_B:/);
  assert.deepEqual(
    res.workers.map((w) => w.role),
    ['scout-code', 'scout-tests', 'scout-edge', 'candidate-a', 'candidate-b', 'spec-tester', 'verifier-a', 'verifier-b'],
  );
  assert.ok(seenSessions.size >= 8);
});

test('agents: shift-arena v4 runs 3 diverse candidates (A/B/C), parallel verifiers + diff-tester matrix, judge POLISH_NEEDED cross-pollination, and re-verify', async () => {
  const { runShiftArena, parseJudgeWinner, parseJudgePolishNeeded } = await import('../experiments/swebench-pro/agents.mjs');
  assert.equal(parseJudgeWinner('WINNER: C\nPOLISH_NEEDED: YES'), 'C');
  assert.equal(parseJudgePolishNeeded('WINNER: C\nPOLISH_NEEDED: YES'), true);
  assert.equal(parseJudgePolishNeeded('WINNER: A\nPOLISH_NEEDED: NO'), false);

  const makeBox = (label) => {
    const files = new Map([['calc.py', 'def div(x, y):\n    return x / y\n']]);
    return {
      async readFile(p) { return { exitCode: 0, stdout: `FILE: ${p}\n1 | ${files.get(p) || ''}` }; },
      async searchCode() { return { exitCode: 0, output: 'calc.py:1:def div' }; },
      async listFiles() { return { exitCode: 0, output: 'calc.py' }; },
      async editFile(p, o, n) {
        files.set(p, (files.get(p) || '').replace(o, n));
        return { exitCode: 0, output: `OK(${label})` };
      },
      async writeFile(p, c) { files.set(p, c); return { exitCode: 0, output: `OK(${label})` }; },
      async writeTempFile(p, c) { files.set(p, c); return { exitCode: 0, output: `OK_TMP(${label}:${p})` }; },
      async exec(cmd) {
        if (cmd.includes('shift_spec_run.sh')) {
          const ok = (files.get('calc.py') || '').includes('y == 0');
          return { exitCode: ok ? 0 : 1, stdout: ok ? '[PASS] R1 zero guard' : '[FAIL] R1 zero guard', stderr: '', output: ok ? '[PASS] R1 zero guard' : '[FAIL] R1 zero guard' };
        }
        if (cmd.includes('shift_diff_run.sh')) {
          const ok = (files.get('calc.py') || '').includes('float(x)');
          return { exitCode: ok ? 0 : 1, stdout: ok ? '[PASS] D1 float division' : '[FAIL] D1 float division', stderr: '', output: ok ? '[PASS] D1 float division' : '[FAIL] D1 float division' };
        }
        return { exitCode: 0, stdout: cmd.includes('git status') ? ' M calc.py\n' : 'ok', stderr: '', output: cmd.includes('git status') ? ' M calc.py' : 'ok' };
      },
      async getGitDiff() { return `diff(${label}): ${files.get('calc.py')}`; },
      async capturePatch() {
        const patch = `PATCH_${label}:${files.get('calc.py')}`;
        return { patch, bytes: patch.length, sha256: `sha_${label}`, diffStat: 'calc.py | 2 +-', changedFiles: ['calc.py'] };
      },
    };
  };

  const sandboxA = makeBox('A');
  const sandboxB = makeBox('B');
  const sandboxC = makeBox('C');

  const fakeFetch = async (_url, init) => {
    const body = JSON.parse(init.body);
    const sys = body.messages[0].content;
    const usr = body.messages[1].content;

    let msg;
    if (sys.includes('Codebase & Interface Scout')) {
      msg = { role: 'assistant', content: 'Map: calc.py' };
    } else if (sys.includes('Test & Requirements Scout')) {
      msg = { role: 'assistant', content: 'Cmd: pytest' };
    } else if (sys.includes('Edge-Case, Caller & Regression Scout')) {
      msg = { role: 'assistant', content: 'Edge: y == 0 and NaN' };
    } else if (sys.includes('Blind Adversarial Spec-Test Author')) {
      msg = body.messages.length === 2
        ? { role: 'assistant', content: '', tool_calls: [{ id: 'sp1', type: 'function', function: { name: 'write_temp_file', arguments: JSON.stringify({ path: '/tmp/shift_spec_run.sh', content: '#!/bin/bash\necho ok' }) } }] }
        : { role: 'assistant', content: 'Blind spec written' };
    } else if (sys.includes('Differential Discriminating Test Author')) {
      msg = body.messages.length === 2
        ? { role: 'assistant', content: '', tool_calls: [{ id: 'dt1', type: 'function', function: { name: 'write_temp_file', arguments: JSON.stringify({ path: '/tmp/shift_diff_run.sh', content: '#!/bin/bash\necho diff-check' }) } }] }
        : { role: 'assistant', content: 'Divergence D1: float division between B and C.' };
    } else if (sys.includes('Candidate C')) {
      msg = body.messages.length === 2
        ? { role: 'assistant', content: '', tool_calls: [{ id: 'c1', type: 'function', function: { name: 'edit_file', arguments: JSON.stringify({ path: 'calc.py', old_string: 'return x / y', new_string: 'if y == 0: raise ValueError("zero")\n    return x / y' }) } }] }
        : { role: 'assistant', content: 'Candidate C done' };
    } else if (sys.includes('Candidate B')) {
      msg = body.messages.length === 2
        ? { role: 'assistant', content: '', tool_calls: [{ id: 'b1', type: 'function', function: { name: 'edit_file', arguments: JSON.stringify({ path: 'calc.py', old_string: 'return x / y', new_string: 'if y == 0: raise ValueError("zero")\n    return float(x) / float(y)' }) } }] }
        : { role: 'assistant', content: 'Candidate B done' };
    } else if (sys.includes('Focused Implementer')) {
      msg = body.messages.length === 2
        ? { role: 'assistant', content: '', tool_calls: [{ id: 'a1', type: 'function', function: { name: 'edit_file', arguments: JSON.stringify({ path: 'calc.py', old_string: 'return x / y', new_string: 'return x / y # unchanged' }) } }] }
        : { role: 'assistant', content: 'Candidate A done' };
    } else if (sys.includes('Cross-Audit Patch Judge')) {
      assert.match(usr, /Candidate C/);
      assert.match(usr, /Differential Discriminating Test Result C/);
      assert.match(usr, /\[FAIL\] D1 float division/);
      msg = { role: 'assistant', content: 'Candidate C cleanest, borrow float cast from B.\nWINNER: C\nPOLISH_NEEDED: YES\n1. Cast float(x) from B.' };
    } else if (sys.includes('Targeted Patch Refiner')) {
      assert.match(usr, /Rival Candidate B Diff/);
      assert.match(usr, /\[FAIL\] D1 float division/);
      msg = body.messages.length === 2
        ? { role: 'assistant', content: '', tool_calls: [{ id: 'r1', type: 'function', function: { name: 'edit_file', arguments: JSON.stringify({ path: 'calc.py', old_string: 'return x / y', new_string: 'return float(x) / float(y)' }) } }] }
        : { role: 'assistant', content: 'Merged float cast from B' };
    } else if (sys.includes('Adversarial Verifier')) {
      if (usr.includes('C-polish-r1')) {
        assert.match(usr, /\[PASS\] D1 float division/);
      }
      msg = usr.includes('Candidate A Patch')
        ? { role: 'assistant', content: 'Missing zero guard\nVERDICT: REVISE' }
        : { role: 'assistant', content: 'All green\nVERDICT: PASS' };
    } else {
      msg = { role: 'assistant', content: 'VERDICT: PASS' };
    }

    return {
      ok: true,
      status: 200,
      headers: new Map(),
      text: async () =>
        JSON.stringify({
          id: 'arena-v4',
          model: 'deepseek-v4.1-flash',
          choices: [{ finish_reason: msg.tool_calls ? 'tool_calls' : 'stop', message: msg }],
          usage: { prompt_tokens: 400, completion_tokens: 60, prompt_tokens_details: { cached_tokens: 300 } },
        }),
    };
  };

  const client = new DeepSeekClient(resolveProviderConfig({ provider: 'opencode-go', apiKey: 'fake' }, {}), { fetchImpl: fakeFetch });
  const res = await runShiftArena(client, sandboxA, sandboxB, 'Fix div(x, y)', { sandboxC });
  assert.equal(res.arenaVersion, 'v5-cleanroom-difftest');
  assert.equal(res.diffTestAuthored, true);
  assert.equal(res.winner, 'C');
  assert.equal(res.judgePolishNeeded, true);
  assert.equal(res.finalVerdict, 'PASS');
  assert.match(res.patchInfo.patch, /^PATCH_C:.*float\(x\)/s);
  assert.deepEqual(
    res.workers.map((w) => w.role),
    [
      'scout-code', 'scout-tests', 'scout-edge',
      'candidate-a', 'candidate-b', 'candidate-c', 'spec-tester',
      'verifier-a', 'verifier-b', 'verifier-c', 'diff-tester',
      'patch-judge', 'refiner-wC-r1', 'reverifier-wC-r1',
    ],
  );
});

