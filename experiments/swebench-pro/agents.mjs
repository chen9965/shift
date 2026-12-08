import { randomUUID } from 'node:crypto';
import { createLedger, mergeLedgers, summarizeLedger } from './providers.mjs';

export const READONLY_TOOLS = [
  {
    type: 'function',
    function: {
      name: 'read_file',
      description: 'Read a file from the repository with 1-indexed line numbers.',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'Path relative to repo root.' },
          start_line: { type: 'integer', description: '1-indexed start line (default 1).' },
          end_line: { type: 'integer', description: '1-indexed end line (default start_line + 249, max +500).' },
        },
        required: ['path'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'search_code',
      description: 'Search literal text across the repository using ripgrep/grep.',
      parameters: {
        type: 'object',
        properties: {
          pattern: { type: 'string', description: 'Literal search string.' },
          sub_path: { type: 'string', description: 'Optional subdirectory or file path (default ".").' },
          max_matches: { type: 'integer', description: 'Max lines to return (default 80).' },
        },
        required: ['pattern'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'list_files',
      description: 'List files and directories under a repo path.',
      parameters: {
        type: 'object',
        properties: {
          sub_path: { type: 'string', description: 'Directory relative to repo root (default ".").' },
          max_depth: { type: 'integer', description: 'Max depth (default 3, max 6).' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'run_readonly_bash',
      description: 'Run a read-only inspection or test-discovery command inside the offline repo container. Do NOT modify repository files.',
      parameters: {
        type: 'object',
        properties: {
          command: { type: 'string', description: 'Bash command to execute in repo root.' },
          timeout_sec: { type: 'integer', description: 'Command timeout in seconds (default 90, max 240).' },
        },
        required: ['command'],
      },
    },
  },
];

export const VERIFIER_TOOLS = [
  ...READONLY_TOOLS.slice(0, 3),
  {
    type: 'function',
    function: {
      name: 'git_diff',
      description: 'Inspect git status and full git diff relative to base HEAD.',
      parameters: {
        type: 'object',
        properties: {},
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'run_bash',
      description: 'Run tests, linters, builds, or temporary /tmp/shift_verify_* probe scripts (always delete /tmp/shift_verify_* afterward; never edit repo source files).',
      parameters: {
        type: 'object',
        properties: {
          command: { type: 'string', description: 'Bash command to execute in repo root.' },
          timeout_sec: { type: 'integer', description: 'Command timeout in seconds (default 180, max 420).' },
        },
        required: ['command'],
      },
    },
  },
];

export const CODING_TOOLS = [
  ...READONLY_TOOLS.slice(0, 3),
  {
    type: 'function',
    function: {
      name: 'edit_file',
      description: 'Replace an exact unique string in an existing file. Always read the file first so old_string matches verbatim.',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'Path relative to repo root.' },
          old_string: { type: 'string', description: 'Exact existing text to replace.' },
          new_string: { type: 'string', description: 'Replacement text.' },
          replace_all: { type: 'boolean', description: 'Replace all occurrences (default false).' },
        },
        required: ['path', 'old_string', 'new_string'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'write_file',
      description: 'Create a new file or completely overwrite a file with UTF-8 content.',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'Path relative to repo root.' },
          content: { type: 'string', description: 'Complete file content.' },
        },
        required: ['path', 'content'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'git_diff',
      description: 'Inspect git status and current unified diff relative to base HEAD.',
      parameters: {
        type: 'object',
        properties: {},
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'run_bash',
      description: 'Execute a bash command inside the offline repo container (build, run unit tests, inspect environment).',
      parameters: {
        type: 'object',
        properties: {
          command: { type: 'string', description: 'Bash command to execute in repo root.' },
          timeout_sec: { type: 'integer', description: 'Command timeout in seconds (default 180, max 420).' },
        },
        required: ['command'],
      },
    },
  },
];

/**
 * Guard specifically targeting DeepSeek-V4.1-Flash-1017's empirical ~12.7% tool-loop rate:
 * detects consecutive identical calls, repeated calls in a sliding window, or identical repeated errors.
 */
export class ShiftLoopGuard {
  constructor({ windowSize = 6, maxRepeatInWindow = 3, maxConsecutive = 2 } = {}) {
    this.windowSize = windowSize;
    this.maxRepeatInWindow = maxRepeatInWindow;
    this.maxConsecutive = maxConsecutive;
    this.recentCalls = [];
    this.interventions = 0;
  }

  checkAndRecord(toolName, args) {
    const fingerprint = `${toolName}:${JSON.stringify(args ?? {})}`;
    let consecutive = 0;
    for (let i = this.recentCalls.length - 1; i >= 0; i--) {
      if (this.recentCalls[i] === fingerprint) consecutive += 1;
      else break;
    }
    const windowSlice = this.recentCalls.slice(-this.windowSize);
    const countInWindow = windowSlice.filter((x) => x === fingerprint).length;

    this.recentCalls.push(fingerprint);
    if (this.recentCalls.length > 40) {
      this.recentCalls.shift();
    }

    if (consecutive >= this.maxConsecutive - 1 || countInWindow >= this.maxRepeatInWindow - 1) {
      this.interventions += 1;
      return `[SHIFT LOOP GUARD] You already called ${toolName} with these exact arguments (${countInWindow + 1}x recently). Do NOT repeat identical tool calls. Change your approach, inspect a different location, or move to implementing/verifying.`;
    }
    return null;
  }
}

const MUTATING_BASH_RE = /\b(git\s+(commit|checkout|reset|clean|apply|stash|rm|mv)|rm\s+-|mv\s+|cp\s+|sed\s+-i|perl\s+-i|tee\s+|chmod\s+|chown\s+)\b|(^|[^2&])>{1,2}\s*[^&\s/]/;

export function looksMutatingBash(command) {
  const cmd = String(command || '').trim();
  // Allow redirects to /dev/null or /tmp/
  const sanitized = cmd.replace(/2?>&1/g, '').replace(/>+\s*\/(dev\/null|tmp\/[^\s;]+)/g, '');
  return MUTATING_BASH_RE.test(sanitized);
}

function safeParseArgs(raw) {
  if (!raw) return {};
  if (typeof raw === 'object') return raw;
  try {
    return JSON.parse(raw);
  } catch {
    return { _parseError: String(raw).slice(0, 300) };
  }
}

async function dispatchTool(sandbox, name, args, { readOnly = false } = {}) {
  if (args && args._parseError) {
    return `ERROR: Invalid JSON tool arguments: ${args._parseError}`;
  }

  switch (name) {
    case 'read_file': {
      const res = await sandbox.readFile(args.path, args.start_line, args.end_line);
      return (res.stdout || res.stderr || '(empty file)').trim();
    }
    case 'search_code': {
      const res = await sandbox.searchCode(args.pattern, args.sub_path, args.max_matches);
      return res.output || '(no matches)';
    }
    case 'list_files': {
      const res = await sandbox.listFiles(args.sub_path, args.max_depth);
      return res.output || '(no files)';
    }
    case 'git_diff': {
      return await sandbox.getGitDiff();
    }
    case 'edit_file': {
      if (readOnly) return 'ERROR: edit_file is forbidden in read-only mode.';
      const res = await sandbox.editFile(args.path, args.old_string, args.new_string, args.replace_all);
      return res.output;
    }
    case 'write_file': {
      if (readOnly) return 'ERROR: write_file is forbidden in read-only mode.';
      const res = await sandbox.writeFile(args.path, args.content);
      return res.output;
    }
    case 'write_temp_file': {
      if (typeof sandbox.writeTempFile !== 'function') {
        return 'ERROR: write_temp_file is not supported in this sandbox.';
      }
      const res = await sandbox.writeTempFile(args.path, args.content);
      return res.output;
    }
    case 'run_readonly_bash': {
      if (looksMutatingBash(args.command)) {
        return 'ERROR: Mutating bash command blocked in read-only scout mode. Only inspect files, git log/status, or run non-mutating test discovery.';
      }
      const timeoutSec = Math.max(10, Math.min(240, Number(args.timeout_sec) || 90));
      const res = await sandbox.exec(args.command, { timeoutSec });
      return `exit_code=${res.exitCode}${res.timedOut ? ' (TIMED OUT)' : ''}\n${res.output}`;
    }
    case 'run_bash': {
      const timeoutSec = Math.max(10, Math.min(420, Number(args.timeout_sec) || 180));
      const res = await sandbox.exec(args.command, { timeoutSec });
      return `exit_code=${res.exitCode}${res.timedOut ? ' (TIMED OUT)' : ''}\n${res.output}`;
    }
    default:
      return `ERROR: Unknown tool "${name}"`;
  }
}

export async function runAgentLoop({
  role,
  phase,
  parallelGroup = null,
  client,
  sandbox,
  systemPrompt,
  userPrompt,
  tools,
  readOnly = false,
  maxSteps = 30,
  maxWallMs = 420_000,
  reasoningEffort = 'high',
  maxTokens = 16384,
  enableLoopGuard = true,
  requireNonEmptyDiffOnExit = false,
  requireFinalText = false,
  onStep = null,
}) {
  const startedAt = Date.now();
  const sessionId = `shift-${role}-${randomUUID().slice(0, 10)}`;
  const ledger = createLedger(client.config.pricing);
  const loopGuard = enableLoopGuard ? new ShiftLoopGuard() : null;

  // Keep system + initial user message byte-identical across turns to maximize 98%-off prompt caching
  const messages = [
    { role: 'system', content: systemPrompt },
    { role: 'user', content: userPrompt },
  ];

  const transcript = [];
  let finalText = '';
  let steps = 0;
  let emptyDiffNudges = 0;
  let lengthNudges = 0;
  let stopReason = 'completed';

  for (let step = 1; step <= maxSteps; step++) {
    if (maxWallMs > 0 && Date.now() - startedAt > maxWallMs) {
      stopReason = 'wall_budget_reached';
      break;
    }
    steps = step;
    const response = await client.chat({
      messages,
      tools,
      reasoningEffort,
      maxTokens,
      sessionId,
      ledger,
    });

    messages.push(response.message);
    const toolCalls = response.message.tool_calls || [];

    transcript.push({
      step,
      finishReason: response.finishReason,
      latencyMs: response.latencyMs,
      usage: response.usage,
      toolCalls: toolCalls.map((tc) => ({ id: tc.id, name: tc.function?.name, argsPreview: String(tc.function?.arguments || '').slice(0, 220) })),
      contentPreview: String(response.message.content || '').slice(0, 400),
    });

    if (onStep) {
      onStep({ role, phase, step, maxSteps, toolCount: toolCalls.length, usage: response.usage, latencyMs: response.latencyMs });
    }

    if (toolCalls.length === 0) {
      finalText = String(response.message.content || '').trim();
      if (response.finishReason === 'length' && lengthNudges < 3 && step < maxSteps) {
        lengthNudges += 1;
        messages.push({
          role: 'user',
          content: 'Your previous response hit the max_tokens limit mid-thought. Do NOT repeat long reasoning—immediately emit your concrete tool call(s) or concise final summary/verdict now.',
        });
        continue;
      }
      // Guard against DeepSeek occasionally announcing intent without actually applying edits
      if (requireNonEmptyDiffOnExit && emptyDiffNudges < 1 && step < maxSteps) {
        const diffCheck = await sandbox.exec('git status --porcelain', { timeoutSec: 20 });
        if (!diffCheck.stdout.trim()) {
          emptyDiffNudges += 1;
          messages.push({
            role: 'user',
            content: 'You have not modified or created any files yet (`git status` is empty). Please use edit_file/write_file to implement the required changes and run tests before concluding.',
          });
          continue;
        }
      }
      stopReason = 'natural_stop';
      break;
    }

    // Execute requested tools sequentially inside the sandbox so order is deterministic
    for (const tc of toolCalls) {
      const toolName = tc.function?.name || '';
      const parsedArgs = safeParseArgs(tc.function?.arguments);
      let output = await dispatchTool(sandbox, toolName, parsedArgs, { readOnly });
      if (loopGuard) {
        const warning = loopGuard.checkAndRecord(toolName, parsedArgs);
        if (warning) {
          output = `${output}\n\n${warning}`;
        }
      }
      messages.push({
        role: 'tool',
        tool_call_id: tc.id,
        content: output,
      });
    }

    // On penultimate step, ask for final concise wrap-up if still calling tools
    if (step === maxSteps - 1) {
      messages.push({
        role: 'user',
        content: 'You have 1 turn remaining. Do NOT start new explorations—verify your current state and output your final structured summary/verdict now.',
      });
    }
    if (step === maxSteps) {
      stopReason = 'max_steps_reached';
    }
  }

  // If a scout/verifier/judge exhausted its tool budget on a tool call, force one tools:[] synthesis turn so verdicts/briefs are NEVER lost.
  if (!finalText && requireFinalText && messages.length > 2) {
    messages.push({
      role: 'user',
      content:
        'Tool execution budget is complete. Do NOT call any tools—immediately write your complete final structured brief or explicit `VERDICT: PASS` / `VERDICT: REVISE` with numbered concrete defects based strictly on everything you already verified above.',
    });
    const wrapResp = await client.chat({
      messages,
      tools: [],
      reasoningEffort: 'medium',
      maxTokens: 16384,
      sessionId,
      ledger,
    });
    messages.push(wrapResp.message);
    finalText = String(wrapResp.message.content || '').trim();
    steps += 1;
    transcript.push({
      step: steps,
      finishReason: wrapResp.finishReason,
      latencyMs: wrapResp.latencyMs,
      usage: wrapResp.usage,
      toolCalls: [],
      contentPreview: finalText.slice(0, 400),
      forcedSynthesis: true,
    });
    if (onStep) {
      onStep({ role, phase, step: steps, maxSteps: steps, toolCount: 0, usage: wrapResp.usage, latencyMs: wrapResp.latencyMs });
    }
  }

  const endedAt = Date.now();
  return {
    role,
    phase,
    parallelGroup,
    stopReason,
    steps,
    wallMs: endedAt - startedAt,
    startedAt: new Date(startedAt).toISOString(),
    endedAt: new Date(endedAt).toISOString(),
    loopGuardInterventions: loopGuard ? loopGuard.interventions : 0,
    ledger,
    ledgerSummary: summarizeLedger(ledger),
    finalText,
    transcript,
  };
}

export function parseVerifierVerdict(text) {
  const str = String(text || '');
  const match = str.match(/VERDICT\s*:\s*(PASS|REVISE)/i);
  if (match) {
    return match[1].toUpperCase();
  }
  // Conservative default: if verifier didn't explicitly declare PASS, treat as REVISE
  return 'REVISE';
}

const SINGLE_SYSTEM_PROMPT = `You are an expert software engineer solving a real repository issue inside an offline Linux container.
Rules:
- Read the PR description, Requirements, and New Interfaces carefully—every bullet point matters (exact names, defaults, error messages, ordering, edge cases).
- Use the provided tools to inspect the codebase, implement clean minimal changes, and run the repository's existing test suite + new unit tests covering every requirement.
- Be crisp and surgical in edits and reasoning; avoid bloated rewrites or repeating identical commands.
- Keep your working tree clean: do not leave temporary scratch files or unrelated formatting changes.
- When all requirements are implemented and verified with passing tests, provide a concise summary of your changes and test results.`;

export async function runSingleBaseline(client, sandbox, instruction, opts = {}) {
  const startedAt = Date.now();
  const worker = await runAgentLoop({
    role: 'single-agent',
    phase: 'solve',
    client,
    sandbox,
    systemPrompt: SINGLE_SYSTEM_PROMPT,
    userPrompt: `${instruction}\n\nImplement the full solution in the repository, run relevant unit tests to verify every requirement, and inspect \`git_diff\` before finishing.`,
    tools: CODING_TOOLS,
    readOnly: false,
    maxSteps: opts.maxSteps ?? 45,
    maxWallMs: opts.maxWallMs ?? 900_000,
    maxTokens: opts.maxTokens ?? 20480,
    reasoningEffort: opts.reasoningEffort ?? 'max',
    enableLoopGuard: opts.enableLoopGuard ?? false,
    requireNonEmptyDiffOnExit: true,
    onStep: opts.onStep,
  });

  const patchInfo = await sandbox.capturePatch();
  return {
    mode: 'single',
    wallMs: Date.now() - startedAt,
    workers: [worker],
    ledgerSummary: summarizeLedger(worker.ledger),
    patchInfo,
  };
}

const SCOUT_CODE_SYSTEM = `You are Shift's Read-Only Codebase & Interface Scout.
Your job is to inspect the repository in parallel with a Test Scout and return a dense, accurate, file-and-line-cited Architecture Brief so the Implementer can edit immediately without wasted turns.
Rules:
- STRICTLY READ-ONLY. Never modify files.
- Locate every existing file, class, function, type, export, and sibling pattern relevant to the PR description, Requirements, and New Interfaces.
- Identify exact file paths to create or modify, exact symbol signatures/conventions, and any existing callers or backward-compatibility constraints (PASS_TO_PASS risks).
- Finish in <= 11 turns with a crisp structured Markdown brief (max ~1,200 words).`;

const SCOUT_TEST_SYSTEM = `You are Shift's Read-Only Test & Requirements Scout.
Your job is to inspect the repository in parallel with a Codebase Scout and return:
1. The EXACT working command(s) AND required env vars/flags (e.g. \`QT_QPA_PLATFORM=offscreen\`, \`xvfb-run -a\`, \`GOWORK\`, Go build tags, Jest \`--runInBand\`, \`tsc --noEmit\` / \`go vet\`) to run targeted unit tests and build/typecheck inside this offline container—verify by actually executing one fast existing sibling test!
2. Sibling test file paths, fixture patterns, and helpers the Implementer should follow.
3. A complete, numbered **Requirement-to-Assertion Checklist** extracting EVERY single requirement, default value, exact error message string, ordering rule, interface signature, and edge case from the PR description so NOTHING can be missed.
Rules:
- STRICTLY READ-ONLY. Never modify repository files.
- Finish in <= 11 turns with a crisp structured Markdown brief (max ~1,200 words).`;

const IMPLEMENTER_SYSTEM = `You are Shift's Focused Implementer.
Two parallel Scouts have already mapped the codebase, runnable test commands, and a requirement-by-requirement checklist.
Rules:
- Implement ALL requirements and interfaces cleanly, matching existing repo idioms and exact names/defaults/error messages/edge cases.
- Prefer surgical \`edit_file\` edits over rewriting whole files; use \`write_file\` for new files.
- Write thorough unit tests covering EVERY item in the Requirement-to-Assertion Checklist, grep callers of any modified exported function/type/component to ensure zero PASS_TO_PASS breakage, and run both your new tests and relevant existing/caller regression tests inside the container (Go: run \`go vet\` + \`go test\` on modified/caller packages; TS/JS: run typecheck + scoped tests with \`--runInBand\` if Jest; Qt/GUI Python: pass \`QT_QPA_PLATFORM=offscreen\` if headless).
- Offline Dependency & Lockfile Integrity: Before adding any external dependency, check local caches (\`go env GOMODCACHE\`, \`node_modules\`, \`pip list\`) to use the exact pre-cached version if present. NEVER fabricate fake third-party packages (\`third_party/\`, local \`replace\`, \`GOPROXY=file://\`), poison \`/go/pkg/mod\`, or write fabricated checksums into \`go.sum\` / \`package-lock.json\` / \`yarn.lock\`!
- Check \`git_diff\` before finishing to ensure zero stray/temp files and minimal clean diffs.
- Note: Do not modify unrelated fixture/snapshot files unless explicitly required.`;

const VERIFIER_SYSTEM = `You are Shift's Independent Fresh-Context Adversarial Verifier.
You did NOT write this patch. Your ONLY job is to find bugs, missing requirements, subtle spec violations, stray files, or broken regressions before submission.
Rules:
- You are STRICTLY an auditor—do NOT edit repository source files.
- First check \`git status --short\`. If ANY stray/temporary probe file (e.g. \`zz_shift_*\`, \`tmp_*\`, debug scripts), unrequested vendored/dependency/third-party directory, fake local \`replace\`, or fabricated checksum in \`go.sum\`/\`package-lock.json\`/\`yarn.lock\` exists, you MUST output \`VERDICT: REVISE\` and list the exact items to fix.
- Compare the current \`git_diff\` line-by-line against EVERY SINGLE bullet in the PR description, Requirements, and New Interfaces:
  * Exact module/class/function/parameter names & signatures
  * Exact default values, null/None/empty/zero-value handling, missing files/dirs, corrupt/malformed input, and permission/security checks
  * Exact error/warning message strings & counts
  * Exact ordering, filtering, deduplication, timeout, and boundary behaviors
  * Existing test suite regressions & build/typecheck errors (Go: verify \`go vet\` + \`go test\` compile & pass on modified AND caller packages; TS/JS: verify typecheck + tests; Qt/Python: use \`QT_QPA_PLATFORM=offscreen\` when headless)
- You MUST actually execute the repo's real test suite on EVERY modified package/module AND grep callers of modified exported symbols to verify zero PASS_TO_PASS regressions (exit 0). NEVER output \`VERDICT: PASS\` if tests did not compile, failed, timed out, or were not actually executed! (Only exception: if a PR requires a brand-new external package provably absent from the offline cache, NEVER accept a stub/fake proxy or fabricated checksum—verify syntax, unrelated regressions, and clean \`go.mod\`.)
- If any negative/edge case is untested, run a quick standalone probe script strictly under \`/tmp/shift_verify_probe.*\` and DELETE it afterward.
- End your final message with an explicit line:
  VERDICT: PASS
  or
  VERDICT: REVISE
  If REVISE, provide a numbered list of concrete, reproducible defects (file, line, expected vs actual behavior, failing test output). Be ruthless—only output PASS if every single requirement AND edge case is verified green and git status is spotless.`;

const REFINER_SYSTEM = `You are Shift's Targeted Patch Refiner.
An independent Adversarial Verifier audited the current patch and reported concrete defects.
Rules:
- Fix EVERY defect listed by the Verifier cleanly and completely without breaking previously passing requirements.
- NEVER fabricate fake third-party stub modules, local \`replace\` directives, \`GOPROXY=file://\` caches, or synthetic \`go.sum\`/lockfile checksums—those always break pristine fresh-container verification!
- Re-run targeted unit tests + regression tests to prove every defect is fixed.
- Inspect \`git_diff\` before finishing to verify zero stray temporary files.`;

/**
 * Shift Parallel Multi-Agent Architecture:
 *  Phase 1: 2 concurrent Read-Only Scouts (`scout-code` || `scout-tests`) via Promise.all
 *  Phase 2: Fresh-context Focused Implementer seeded with structured Scout briefs + Shift Loop Guard
 *  Phase 3: Fresh-context Adversarial Verifier auditing every requirement + running edge-case probes
 *  Phase 4: Conditional Targeted Refiner -> Re-Verify loop (up to `maxVerifyRounds`, default 3)
 */
export async function runShiftTeam(client, sandbox, instruction, opts = {}) {
  const startedAt = Date.now();
  const maxVerifyRounds = opts.maxVerifyRounds ?? 3;
  const scoutEffort = opts.scoutEffort ?? 'high';
  const coreEffort = opts.coreEffort ?? 'max';
  const workers = [];

  // Phase 1: Parallel Read-Only Reconnaissance
  const [scoutCode, scoutTests] = await Promise.all([
    runAgentLoop({
      role: 'scout-code',
      phase: 'phase1-parallel-recon',
      parallelGroup: 'recon-scouts',
      client,
      sandbox,
      systemPrompt: SCOUT_CODE_SYSTEM,
      userPrompt: `${instruction}\n\nProduce the Architecture & Interface Map for the Implementer.`,
      tools: READONLY_TOOLS,
      readOnly: true,
      maxSteps: opts.scoutMaxSteps ?? 12,
      maxWallMs: 300_000,
      maxTokens: 10240,
      reasoningEffort: scoutEffort,
      enableLoopGuard: true,
      onStep: opts.onStep,
    }),
    runAgentLoop({
      role: 'scout-tests',
      phase: 'phase1-parallel-recon',
      parallelGroup: 'recon-scouts',
      client,
      sandbox,
      systemPrompt: SCOUT_TEST_SYSTEM,
      userPrompt: `${instruction}\n\nDiscover the verified offline test command, sibling test patterns, and complete Requirement-to-Assertion Checklist.`,
      tools: READONLY_TOOLS,
      readOnly: true,
      maxSteps: opts.scoutMaxSteps ?? 12,
      maxWallMs: 300_000,
      maxTokens: 10240,
      reasoningEffort: scoutEffort,
      enableLoopGuard: true,
      onStep: opts.onStep,
    }),
  ]);
  workers.push(scoutCode, scoutTests);

  // Phase 2: Focused Implementer (fresh context seeded with parallel Scout briefs)
  const implementerPrompt = [
    instruction,
    '',
    '---',
    '## Shift Parallel Scout Brief 1: Codebase & Interface Map',
    scoutCode.finalText || '(no scout-code brief)',
    '',
    '---',
    '## Shift Parallel Scout Brief 2: Test Commands & Requirement-to-Assertion Checklist',
    scoutTests.finalText || '(no scout-tests brief)',
    '',
    '---',
    'Now implement the complete solution, satisfy every single item in the checklist, run the verified test commands + new edge-case tests, and inspect `git_diff` before finishing.',
  ].join('\n');

  const implementer = await runAgentLoop({
    role: 'implementer',
    phase: 'phase2-implement',
    client,
    sandbox,
    systemPrompt: IMPLEMENTER_SYSTEM,
    userPrompt: implementerPrompt,
    tools: CODING_TOOLS,
    readOnly: false,
    maxSteps: opts.implementerMaxSteps ?? 40,
    maxWallMs: 900_000,
    maxTokens: 20480,
    reasoningEffort: coreEffort,
    enableLoopGuard: true,
    requireNonEmptyDiffOnExit: true,
    onStep: opts.onStep,
  });
  workers.push(implementer);

  // Phase 3 & 4: Fresh-Context Adversarial Verifier + Conditional Targeted Refiner
  let finalVerdict = 'REVISE';
  for (let round = 1; round <= maxVerifyRounds; round++) {
    const currentDiff = await sandbox.getGitDiff(28_000);
    const verifierPrompt = [
      instruction,
      '',
      '---',
      '## Verified Test Runner Context (from Test Scout)',
      (scoutTests.finalText || '').slice(0, 4000),
      '',
      '---',
      `## Current Patch to Audit (Verification Round ${round}/${maxVerifyRounds})`,
      '```diff',
      currentDiff || '(EMPTY DIFF — NO CHANGES MADE)',
      '```',
      '',
      'Audit every requirement and interface contract against the actual code, run tests and edge-case probes, clean up any /tmp/shift_verify_* files, and conclude with VERDICT: PASS or VERDICT: REVISE.',
    ].join('\n');

    const verifier = await runAgentLoop({
      role: `verifier-r${round}`,
      phase: `phase3-verify-r${round}`,
      client,
      sandbox,
      systemPrompt: VERIFIER_SYSTEM,
      userPrompt: verifierPrompt,
      tools: VERIFIER_TOOLS,
      readOnly: false, // allowed to run tests & /tmp probes via run_bash; has NO edit_file/write_file tool
      maxSteps: opts.verifierMaxSteps ?? 18,
      maxWallMs: 420_000,
      maxTokens: 16384,
      reasoningEffort: coreEffort,
      enableLoopGuard: true,
      onStep: opts.onStep,
    });
    workers.push(verifier);

    finalVerdict = parseVerifierVerdict(verifier.finalText);
    if (finalVerdict === 'PASS') {
      break;
    }
    if (round >= maxVerifyRounds) {
      break;
    }

    // Spawn targeted Refiner to fix Verifier's concrete defects
    const refinerPrompt = [
      instruction,
      '',
      '---',
      '## Current Patch',
      '```diff',
      currentDiff || '(EMPTY DIFF)',
      '```',
      '',
      '---',
      `## Adversarial Verifier Defect Report (Round ${round})`,
      verifier.finalText || '(no report)',
      '',
      '---',
      'Fix every single defect listed above cleanly, re-run all unit & regression tests until green, verify `git_diff` is spotless, and summarize your fixes.',
    ].join('\n');

    const refiner = await runAgentLoop({
      role: `refiner-r${round}`,
      phase: `phase4-refine-r${round}`,
      client,
      sandbox,
      systemPrompt: REFINER_SYSTEM,
      userPrompt: refinerPrompt,
      tools: CODING_TOOLS,
      readOnly: false,
      maxSteps: opts.refinerMaxSteps ?? 20,
      maxWallMs: 420_000,
      maxTokens: 20480,
      reasoningEffort: coreEffort,
      enableLoopGuard: true,
      requireNonEmptyDiffOnExit: true,
      onStep: opts.onStep,
    });
    workers.push(refiner);
  }

  const patchInfo = await sandbox.capturePatch();
  const mergedLedger = mergeLedgers(workers.map((w) => w.ledger), client.config.pricing);
  const sequentialWorkerMs = workers.reduce((acc, w) => acc + w.wallMs, 0);
  const wallMs = Date.now() - startedAt;

  return {
    mode: 'shift-team',
    finalVerdict,
    wallMs,
    sequentialWorkerMs,
    parallelSpeedup: wallMs > 0 ? Number((sequentialWorkerMs / wallMs).toFixed(2)) : 1,
    totalLoopGuardInterventions: workers.reduce((acc, w) => acc + (w.loopGuardInterventions || 0), 0),
    workers,
    ledgerSummary: summarizeLedger(mergedLedger),
    patchInfo,
  };
}

const SCOUT_EDGE_SYSTEM = `You are Shift's Read-Only Edge-Case, Caller & Regression Scout.
Working in parallel with the Codebase Scout and Test Scout, your ONLY mission is to uncover hidden traps that cause patches to fail 1-3 subtle tests out of 50:
1. Existing callers, re-exports, registrations, schemas, docs/changelogs, or type definitions that could break PASS_TO_PASS tests.
2. Tricky edge cases in the PR description & Requirements: null/None/empty inputs, exact error/warning strings, ordering guarantees, duplicate handling, cross-platform/OS formats, timeouts, concurrency, and boundary conditions.
3. Any subtle repo-specific gotchas (imports, circular deps, Python/Go/TS version constraints, fixtures/mocks).
Rules:
- STRICTLY READ-ONLY. Never modify repository files.
- Finish in <= 10 turns with a dense, actionable **Traps & Edge-Case Risk Brief** (max ~1,000 words).`;

const IMPLEMENTER_B_SYSTEM = `You are Shift's Clean-Room Spec-First Architect (Candidate B — Shift Arena v5).
You are competing in an isolated parallel container against two sibling implementers who received full Scout codebase maps.
CRITICAL ANTI-GROUPTHINK ROLE: You intentionally do NOT receive the Codebase Scout's architectural framing—your superpower is exploring the repository independently from first principles directly from the raw PR specification, Requirements, and New Interfaces so shared Scout assumptions can NEVER blind all three candidates!
Rules:
- Read the PR specification word-for-word, explore the relevant files directly using read_file/search_code, and design the cleanest, most spec-faithful architecture independently.
- Be obsessively exact on EVERY requirement bullet: exact names, signatures, defaults, error/warning strings, ordering, edge cases, and backward compatibility (grep callers of modified exported symbols).
- Write comprehensive adversarial unit tests covering every requirement and run both new tests and existing/caller regression suites until 100% green (Go: \`go vet\` + \`go test\`; TS/JS: typecheck + \`--runInBand\`; Qt/Python: \`QT_QPA_PLATFORM=offscreen\` when headless).
- Never leave stray debug/probe files, fake \`third_party/\` stubs, local \`replace\` hacks, or fabricated lockfile/\`go.sum\` checksums inside the repo. Inspect \`git status --short\` and \`git_diff\` before finishing.`;

const IMPLEMENTER_C_SYSTEM = `You are Shift's Defensive Edge-Case, Error-Path & Regression Specialist (Candidate C).
You are competing in an isolated parallel container against two sibling implementers.
Rules:
- Start by carefully auditing EVERY trap in Scout Brief 3 (Edge Cases, Callers & Regression Traps) AND re-reading the raw PR description word-for-word for every negative/error/boundary requirement.
- Explicitly handle EVERY tricky corner case: malformed/corrupt inputs, missing files/directories, file permissions/security checks, null/None/empty/zero values, exact warning/error text, idempotency, concurrency, and existing caller compatibility.
- Write targeted tests specifically exercising those negative, malformed, boundary, and error paths alongside existing/caller regression tests until 100% green (Go: \`go vet\` + \`go test\`; TS/JS: typecheck + \`--runInBand\`; Qt/Python: \`QT_QPA_PLATFORM=offscreen\` when headless).
- Keep your patch clean and surgical—NEVER leave stray probe scripts, fake \`third_party/\` stubs, local \`replace\` hacks, or fabricated lockfile/\`go.sum\` checksums. Inspect \`git status --short\` and \`git_diff\` before finishing.`;

const JUDGE_SYSTEM = `You are Shift's Independent Cross-Audit Patch Judge (Shift Arena v5).
Three independent Shift Implementers (A: Surgical, B: Clean-Room Unanchored, C: Defensive Edge-Case Specialist) solved the same issue in isolated offline containers, ALL were executed against BOTH a blind adversarial spec test suite AND a Differential Discriminating Test Suite specifically targeting behavioral divergences between A, B, and C, and each was audited by a fresh Adversarial Verifier.
Your job is to compare ALL candidates objectively against EVERY requirement and interface contract in the PR description, their \`git status --short\`, full production-first diffs (including newly created files), blind spec test results, differential test matrix results, and Verifier audit reports.
Rules:
- You have read-only inspection tools (\`read_file\`, \`search_code\`, \`list_files\`, \`run_readonly_bash\`). Whenever candidates disagree on an existing symbol signature, repo convention, or caller behavior, inspect the actual repo file to verify ground truth instead of guessing! (Note: the workspace has Candidate A's edits applied; use \`git show HEAD:<path>\` via \`run_readonly_bash\` to inspect the unmodified base file.)
- Differential Matrix Ground-Truth Rule: When ANY test check \`D#\` or \`R#\` PASSES on one candidate and FAILS on another, that check is proven executable ground truth—give it MAXIMUM weight! Conversely, if ALL three candidates fail the exact same check with an identical script/import error, treat that check as a test-script bug rather than a candidate defect.
- Heavily penalize or disqualify any candidate with stray debug/probe files (e.g. \`zz_shift_*\`), fake \`third_party/\` stubs, local \`replace\` hacks, fabricated lockfile/\`go.sum\` checksums, failing/unexecuted tests, failing discriminating tests, or missing edge-case handling.
- Favor the candidate that satisfies 100% of requirements AND negative/boundary edge cases with real passing tests, clean minimal diff, and lowest regression risk.
- Crucially: compare ALL candidates line-by-line! If a losing candidate caught ANY real requirement, negative/malformed input check, permission check, exact error message, or regression guard that the winning candidate missed — OR if the winning candidate failed any valid differential discriminating test — explicitly set \`POLISH_NEEDED: YES\` and list the exact numbered items to incorporate so our Refiner fuses the strongest union of all candidates!
- End your response with explicit lines:
  WINNER: A (or B or C)
  POLISH_NEEDED: YES (or NO)
  followed by a brief numbered list of any remaining defects or rival-candidate edge cases to polish (or "NONE" if spotless).`;

const DIFF_TESTER_SYSTEM = `You are Shift's Differential Discriminating Test Author (Shift Arena v5).
Three independent Implementers (A, B, C) have produced patches in isolated containers. Whenever 3 strong engineers agree on a behavior, it is almost always right; subtle bugs hide where A, B, and C DISAGREE!
Your ONLY job:
1. Read the PR specification and compare Candidates A, B, and C diffs side-by-side to list EVERY concrete behavioral divergence (e.g. corrupt/malformed input handling, missing files/dirs, file permissions, default values, null/None/zero edge cases, exact error types/messages, ordering, concurrency, backward compatibility).
2. Check the PR specification and read-only repo context to determine the TRUE required behavior for each divergence.
3. Write ONE self-contained executable bash runner script at \`/tmp/shift_diff_run.sh\` (plus helper files strictly under \`/tmp/shift_diff_suite/\` via \`write_temp_file\`) containing targeted tests that DISCRIMINATE between the divergent behaviors of A, B, and C!
Rules:
- STRICTLY READ-ONLY on the git repo. NEVER modify repo files; write ONLY under \`/tmp/shift_diff_*\` using \`write_temp_file\`.
- If a Go/TS test needs a temporary file inside the repo to run under the repo test runner, create it inside \`/tmp/shift_diff_run.sh\` with a \`trap 'rm -f ...' EXIT\` so it is ALWAYS removed immediately after execution.
- Print clear \`[PASS] D# ...\` / \`[FAIL] D# ...\` lines and exit non-zero if any discriminating check fails.
- TURN PACING & SELF-VALIDATION: Spend AT MOST 4 turns reading files—you already have all 3 candidate diffs above! By turn 6 you MUST call \`write_temp_file\` to write \`/tmp/shift_diff_run.sh\` (and any \`/tmp/shift_diff_suite/*\` helpers), then verify \`bash -n /tmp/shift_diff_run.sh\` AND dry-run \`bash /tmp/shift_diff_run.sh\` once on the workspace to confirm zero script/import typos (and unchanged \`git status\`). NEVER finish without authoring \`/tmp/shift_diff_run.sh\` and outputting a concise Divergence Map summary!`;

const SPEC_TESTER_SYSTEM = `You are Shift's Blind Adversarial Spec-Test Author.
You run in PARALLEL with the Implementers. You NEVER see their implementation code—your ONLY source of truth is the PR specification, Requirements, New Interfaces, and the 3 Scout briefs.
Your job is to write ONE self-contained, executable bash runner script at \`/tmp/shift_spec_run.sh\` that thoroughly tests BOTH core positive requirements AND negative/malformed/permission/missing-file/empty/boundary edge cases against the repository in \`/app\` (or \`/testbed\`):
- For Python repos: create helper pytest/python test files inside \`/tmp/shift_spec_suite/\` and invoke them cleanly from \`/tmp/shift_spec_run.sh\`.
- For Go/JS/TS repos: write targeted standalone check scripts or temporary test commands in \`/tmp/shift_spec_run.sh\` (taking care to clean up any temporary file placed inside the repo after running via a bash \`trap\`, and NEVER leaving repo files modified).
- Every check must print clear \`[PASS] R# ...\` or \`[FAIL] R# ...\` lines and exit non-zero if any requirement fails.
- Do NOT assume internal private helper names that are not specified in New Interfaces—test public/specified interfaces and observable behaviors!
- Use \`write_temp_file\` (paths MUST start with \`/tmp/shift_\`) and verify script syntax (e.g. \`bash -n /tmp/shift_spec_run.sh\`). Finish in <= 14 turns.`;

const SPEC_TESTER_TOOLS = [
  ...READONLY_TOOLS,
  {
    type: 'function',
    function: {
      name: 'write_temp_file',
      description: 'Write a standalone blind spec test file strictly under /tmp/shift_* (never touches the git repo).',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'Absolute path starting with /tmp/shift_ (e.g. /tmp/shift_spec_run.sh).' },
          content: { type: 'string', description: 'Complete file content.' },
        },
        required: ['path', 'content'],
      },
    },
  },
];

export function parseJudgeWinner(text, allowed = ['A', 'B', 'C']) {
  const m = String(text || '').match(/WINNER\s*:\s*([ABC])/i);
  const picked = m ? m[1].toUpperCase() : 'A';
  return allowed.includes(picked) ? picked : allowed[0];
}

export function parseJudgePolishNeeded(text) {
  const m = String(text || '').match(/POLISH_NEEDED\s*:\s*(YES|NO)/i);
  return m ? m[1].toUpperCase() === 'YES' : false;
}

/**
 * Shift Arena v3 (10-12 Agent Parallel Multi-Worktree Diverse Ensemble + Cross-Pollination Synthesis):
 *  Wave 1: 3 Parallel Read-Only Scouts (`scout-code` || `scout-tests` || `scout-edge`)
 *  Wave 2: 3-4 Parallel Builders (`candidate-a` surgical || `candidate-b` spec-first || optional `candidate-c` edge-case specialist || blind `spec-tester`)
 *  Wave 3: Cross-Execution of Blind Spec Suite + `git status --short` Hygiene Capture + 2-3 Parallel Fresh Adversarial Verifiers (`verifier-a` || `verifier-b` || `verifier-c`)
 *  Wave 4: Cross-Audit Patch Judge (max effort) compares ALL candidates, selects winner, and flags `POLISH_NEEDED: YES` if a rival candidate caught any edge case the winner missed
 *  Wave 5: Conditional Cross-Pollination Refiner + Fresh Re-Verify on winning container (seeing ALL rival diffs!) until PASS
 */
export async function runShiftArena(client, sandboxA, sandboxB, instruction, opts = {}) {
  const startedAt = Date.now();
  const scoutEffort = opts.scoutEffort ?? 'high';
  const coreEffort = opts.coreEffort ?? 'max';
  const maxPolishRounds = opts.maxVerifyRounds ?? 3;
  const sandboxC = opts.sandboxC || null;
  const workers = [];

  // Wave 1: 3 Parallel Read-Only Scouts on sandboxA
  const [scoutCode, scoutTests, scoutEdge] = await Promise.all([
    runAgentLoop({
      role: 'scout-code',
      phase: 'phase1-parallel-recon',
      parallelGroup: 'recon-3-scouts',
      client,
      sandbox: sandboxA,
      systemPrompt: SCOUT_CODE_SYSTEM,
      userPrompt: `${instruction}\n\nProduce the Architecture & Interface Map for the Implementers.`,
      tools: READONLY_TOOLS,
      readOnly: true,
      maxSteps: opts.scoutMaxSteps ?? 16,
      maxWallMs: 600_000,
      maxTokens: 10240,
      reasoningEffort: scoutEffort,
      enableLoopGuard: true,
      requireFinalText: true,
      onStep: opts.onStep,
    }),
    runAgentLoop({
      role: 'scout-tests',
      phase: 'phase1-parallel-recon',
      parallelGroup: 'recon-3-scouts',
      client,
      sandbox: sandboxA,
      systemPrompt: SCOUT_TEST_SYSTEM,
      userPrompt: `${instruction}\n\nDiscover the verified offline test command, sibling test patterns, and complete Requirement-to-Assertion Checklist.`,
      tools: READONLY_TOOLS,
      readOnly: true,
      maxSteps: opts.scoutMaxSteps ?? 16,
      maxWallMs: 600_000,
      maxTokens: 10240,
      reasoningEffort: scoutEffort,
      enableLoopGuard: true,
      requireFinalText: true,
      onStep: opts.onStep,
    }),
    runAgentLoop({
      role: 'scout-edge',
      phase: 'phase1-parallel-recon',
      parallelGroup: 'recon-3-scouts',
      client,
      sandbox: sandboxA,
      systemPrompt: SCOUT_EDGE_SYSTEM,
      userPrompt: `${instruction}\n\nProduce the Traps, Callers & Edge-Case Risk Brief.`,
      tools: READONLY_TOOLS,
      readOnly: true,
      maxSteps: opts.scoutMaxSteps ?? 14,
      maxWallMs: 600_000,
      maxTokens: 10240,
      reasoningEffort: scoutEffort,
      enableLoopGuard: true,
      requireFinalText: true,
      onStep: opts.onStep,
    }),
  ]);
  workers.push(scoutCode, scoutTests, scoutEdge);

  const sharedBrief = [
    instruction,
    '',
    '---',
    '## Shift Parallel Scout Brief 1: Codebase & Interface Map',
    scoutCode.finalText || '(no scout-code brief)',
    '',
    '---',
    '## Shift Parallel Scout Brief 2: Test Commands & Requirement-to-Assertion Checklist',
    scoutTests.finalText || '(no scout-tests brief)',
    '',
    '---',
    '## Shift Parallel Scout Brief 3: Edge Cases, Callers & Regression Traps',
    scoutEdge.finalText || '(no scout-edge brief)',
  ].join('\n');

  // Shift Arena v5 Anti-Groupthink: Candidate B runs in Clean-Room mode (NO scout-code/scout-edge framing)
  const cleanRoomBrief = [
    instruction,
    '',
    '---',
    '## Verified Offline Test Runner Context (Clean-Room Mode — Explore Architecture Independently)',
    (scoutTests.finalText || '(discover test command directly)').slice(0, 4500),
  ].join('\n');

  // Track files written by the blind spec-tester so we can replicate them cleanly into every candidate box
  const specTempFiles = new Map();
  const blindSpecSandboxProxy = {
    readFile: (...a) => sandboxA.readFile(...a),
    searchCode: (...a) => sandboxA.searchCode(...a),
    listFiles: (...a) => sandboxA.listFiles(...a),
    exec: (...a) => sandboxA.exec(...a),
    getGitDiff: (...a) => sandboxA.getGitDiff(...a),
    async writeTempFile(absPath, content) {
      if (!String(absPath || '').startsWith('/tmp/shift_')) {
        return { exitCode: 2, output: 'ERROR: path must start with /tmp/shift_' };
      }
      specTempFiles.set(absPath, String(content ?? ''));
      if (typeof sandboxA.writeTempFile === 'function') {
        await sandboxA.writeTempFile(absPath, content);
      }
      return { exitCode: 0, output: `OK: staged blind spec file ${absPath} (${String(content ?? '').length} bytes)` };
    },
  };

  // Wave 2: 3 or 4 Parallel Workers — Candidate A || Clean-Room Candidate B || (optional Candidate C) || Blind Spec-Test Author
  const wave2Jobs = [
    runAgentLoop({
      role: 'candidate-a',
      phase: 'phase2-parallel-implement',
      parallelGroup: 'ensemble-candidates-plus-spec',
      client,
      sandbox: sandboxA,
      systemPrompt: IMPLEMENTER_SYSTEM,
      userPrompt: `${sharedBrief}\n\n---\nImplement the complete, surgical, minimal solution satisfying EVERY checklist item and edge case. Run all unit & regression tests, verify \`git status --short\` has zero stray files, and inspect \`git_diff\` before finishing.`,
      tools: CODING_TOOLS,
      readOnly: false,
      maxSteps: opts.implementerMaxSteps ?? 75,
      maxWallMs: 2_100_000,
      maxTokens: 20480,
      reasoningEffort: coreEffort,
      enableLoopGuard: true,
      requireNonEmptyDiffOnExit: true,
      onStep: opts.onStep,
    }),
    runAgentLoop({
      role: 'candidate-b',
      phase: 'phase2-parallel-implement',
      parallelGroup: 'ensemble-candidates-plus-spec',
      client,
      sandbox: sandboxB,
      systemPrompt: IMPLEMENTER_B_SYSTEM,
      userPrompt: `${cleanRoomBrief}\n\n---\nYou are in CLEAN-ROOM mode (deliberately unanchored from the Codebase Scout). Explore the repository directly from first principles, implement an independent rock-solid spec-first solution satisfying EVERY PR requirement and edge case, run all new & caller regression tests until green, verify \`git status --short\` has zero stray files, and inspect \`git_diff\` before finishing.`,
      tools: CODING_TOOLS,
      readOnly: false,
      maxSteps: opts.implementerMaxSteps ?? 75,
      maxWallMs: 2_100_000,
      maxTokens: 20480,
      reasoningEffort: coreEffort,
      enableLoopGuard: true,
      requireNonEmptyDiffOnExit: true,
      onStep: opts.onStep,
    }),
    ...(sandboxC
      ? [
          runAgentLoop({
            role: 'candidate-c',
            phase: 'phase2-parallel-implement',
            parallelGroup: 'ensemble-candidates-plus-spec',
            client,
            sandbox: sandboxC,
            systemPrompt: IMPLEMENTER_C_SYSTEM,
            userPrompt: `${sharedBrief}\n\n---\nImplement an independent defensive solution obsessed with EVERY negative, malformed, missing-file, permission, boundary, exact error-message, and backward-compatibility edge case. Run all unit & regression tests until green, verify \`git status --short\` has zero stray files, and inspect \`git_diff\` before finishing.`,
            tools: CODING_TOOLS,
            readOnly: false,
            maxSteps: opts.implementerMaxSteps ?? 75,
            maxWallMs: 2_100_000,
            maxTokens: 20480,
            reasoningEffort: coreEffort,
            enableLoopGuard: true,
            requireNonEmptyDiffOnExit: true,
            onStep: opts.onStep,
          }),
        ]
      : []),
    runAgentLoop({
      role: 'spec-tester',
      phase: 'phase2-parallel-implement',
      parallelGroup: 'ensemble-candidates-plus-spec',
      client,
      sandbox: blindSpecSandboxProxy,
      systemPrompt: SPEC_TESTER_SYSTEM,
      userPrompt: `${sharedBrief}\n\n---\nWrite \`/tmp/shift_spec_run.sh\` (plus any helper test files under \`/tmp/shift_spec_suite/\`) testing BOTH core requirements AND negative/malformed/permission/boundary edge cases blindly from the specification.`,
      tools: SPEC_TESTER_TOOLS,
      readOnly: true,
      maxSteps: opts.specTesterMaxSteps ?? 16,
      maxWallMs: 900_000,
      maxTokens: 24576,
      reasoningEffort: coreEffort,
      enableLoopGuard: true,
      onStep: opts.onStep,
    }),
  ];

  const wave2Results = await Promise.all(wave2Jobs);
  const implA = wave2Results[0];
  const implB = wave2Results[1];
  const implC = sandboxC ? wave2Results[2] : null;
  const specTester = sandboxC ? wave2Results[3] : wave2Results[2];
  workers.push(implA, implB, ...(implC ? [implC] : []), specTester);

  const candidates = [
    { id: 'A', sandbox: sandboxA, impl: implA },
    { id: 'B', sandbox: sandboxB, impl: implB },
    ...(sandboxC ? [{ id: 'C', sandbox: sandboxC, impl: implC }] : []),
  ];

  // Cross-execute the blind spec test suite on EVERY candidate box (if spec-tester produced /tmp/shift_spec_run.sh)
  const cleanStrayShiftFiles = async (sb) => {
    try {
      await sb.exec(
        `find . \\( -name '.git' -o -name 'node_modules' \\) -prune -o -type f \\( -name 'zz_shift_*' -o -name 'tmp_shift_*' -o -name '*shift_spec*' -o -name '*shift_diff*' \\) -delete 2>/dev/null || true`,
        { timeoutSec: 20, maxChars: 1000 },
      );
    } catch {}
  };

  const runBlindSpecOn = async (sb) => {
    if (!specTempFiles.has('/tmp/shift_spec_run.sh') || typeof sb.writeTempFile !== 'function') {
      return null;
    }
    for (const [p, content] of specTempFiles.entries()) {
      await sb.writeTempFile(p, content);
    }
    const res = await sb.exec('chmod +x /tmp/shift_spec_run.sh && bash /tmp/shift_spec_run.sh', { timeoutSec: 240, maxChars: 10_000 });
    await cleanStrayShiftFiles(sb);
    return `blind_spec_exit=${res.exitCode}${res.timedOut ? ' (TIMED OUT)' : ''}\n${res.output}`;
  };

  const getGitStatusShort = async (sb) => {
    try {
      const res = await sb.exec('git status --short', { timeoutSec: 20, maxChars: 4000 });
      return String(res.output || '').trim();
    } catch {
      return '';
    }
  };

  await Promise.all(
    candidates.map(async (c) => {
      const blindOut = await runBlindSpecOn(c.sandbox);
      const [diffText, gitStatus] = await Promise.all([
        c.sandbox.getGitDiff(64_000),
        getGitStatusShort(c.sandbox),
      ]);
      c.blindOut = blindOut;
      c.diffText = diffText;
      c.gitStatus = gitStatus;
    }),
  );

  const buildVerifyPrompt = (label, diffText, blindOut, gitStatus = '') => [
    instruction,
    '',
    '---',
    '## Verified Test Runner & Edge-Case Context',
    (scoutTests.finalText || '').slice(0, 3500),
    '',
    (scoutEdge.finalText || '').slice(0, 2800),
    '',
    ...(gitStatus ? ['---', `## Candidate ${label} \`git status --short\``, '```', gitStatus, '```', ''] : []),
    ...(blindOut ? ['---', `## Blind Adversarial Spec-Test Execution Result on Candidate ${label}`, '```', blindOut, '```', ''] : []),
    '---',
    `## Candidate ${label} Patch to Audit`,
    '```diff',
    (diffText || '(EMPTY DIFF — NO CHANGES MADE)').slice(0, 52_000),
    '```',
    '',
    'Audit EVERY requirement, negative/malformed/permission edge case, and interface contract against the actual code; reject ANY stray probe files or unrequested dependency/vendor churn; actually execute the repo test suite on all modified packages/modules; run /tmp/shift_verify_* probes if needed and clean up ONLY /tmp/shift_verify_*; and conclude with VERDICT: PASS or VERDICT: REVISE.',
  ].join('\n');

  // Wave 3: Independent Parallel Fresh-Context Adversarial Verifiers + Differential Discriminating Test Author (v5)
  const diffTempFiles = new Map();
  const diffTesterSandboxProxy = {
    readFile: (...a) => sandboxA.readFile(...a),
    searchCode: (...a) => sandboxA.searchCode(...a),
    listFiles: (...a) => sandboxA.listFiles(...a),
    getGitDiff: () => sandboxA.getGitDiff(),
    exec: (...a) => sandboxA.exec(...a),
    writeTempFile: async (p, content) => {
      if (!String(p || '').startsWith('/tmp/shift_diff_')) {
        return { exitCode: 2, output: 'ERROR: diff-tester temp file path must start with /tmp/shift_diff_' };
      }
      diffTempFiles.set(p, String(content ?? ''));
      if (typeof sandboxA.writeTempFile === 'function') {
        return sandboxA.writeTempFile(p, content);
      }
      return { exitCode: 0, output: `OK: buffered diff temp ${p}` };
    },
  };

  const runDiffSuiteOn = async (sb) => {
    if (!diffTempFiles.has('/tmp/shift_diff_run.sh') || typeof sb.writeTempFile !== 'function') {
      return null;
    }
    for (const [p, content] of diffTempFiles.entries()) {
      await sb.writeTempFile(p, content);
    }
    const res = await sb.exec('chmod +x /tmp/shift_diff_run.sh && bash /tmp/shift_diff_run.sh', { timeoutSec: 240, maxChars: 10_000 });
    await cleanStrayShiftFiles(sb);
    return {
      exitCode: res.exitCode,
      timedOut: Boolean(res.timedOut),
      text: `diff_test_exit=${res.exitCode}${res.timedOut ? ' (TIMED OUT)' : ''}\n${res.output}`,
    };
  };

  const distinctNonEmptyDiffs = new Set(
    candidates.map((c) => String(c.diffText || '').trim()).filter(Boolean),
  ).size;
  const shouldRunDiffTester = (opts.enableDiffTester ?? Boolean(sandboxC)) && distinctNonEmptyDiffs >= 2;

  const wave3Jobs = [
    ...candidates.map((c) =>
      runAgentLoop({
        role: `verifier-${c.id.toLowerCase()}`,
        phase: 'phase3-parallel-verify',
        parallelGroup: 'ensemble-verifiers-plus-difftest',
        client,
        sandbox: c.sandbox,
        systemPrompt: VERIFIER_SYSTEM,
        userPrompt: buildVerifyPrompt(c.id, c.diffText, c.blindOut, c.gitStatus),
        tools: VERIFIER_TOOLS,
        readOnly: false,
        maxSteps: opts.verifierMaxSteps ?? 28,
        maxWallMs: 900_000,
        maxTokens: 16384,
        reasoningEffort: coreEffort,
        enableLoopGuard: true,
        requireFinalText: true,
        onStep: opts.onStep,
      }),
    ),
    ...(shouldRunDiffTester
      ? [
          runAgentLoop({
            role: 'diff-tester',
            phase: 'phase3-parallel-verify',
            parallelGroup: 'ensemble-verifiers-plus-difftest',
            client,
            sandbox: diffTesterSandboxProxy,
            systemPrompt: DIFF_TESTER_SYSTEM,
            userPrompt: [
              instruction,
              '',
              '---',
              '## Verified Test Runner Context',
              (scoutTests.finalText || '').slice(0, 3000),
              '',
              ...candidates.flatMap((c) => [
                '---',
                `## Candidate ${c.id} Diff`,
                '```diff',
                (c.diffText || '(EMPTY)').slice(0, 24_000),
                '```',
                '',
              ]),
              'Identify EVERY concrete behavioral divergence across Candidates A, B, and C, verify the true required behavior against the specification, write `/tmp/shift_diff_run.sh` (plus helpers under `/tmp/shift_diff_suite/`), and dry-run it once on the workspace to confirm zero script/import typos before concluding.',
            ].join('\n'),
            tools: SPEC_TESTER_TOOLS,
            readOnly: true,
            maxSteps: opts.diffTesterMaxSteps ?? 18,
            maxWallMs: 900_000,
            maxTokens: 24576,
            reasoningEffort: 'high',
            enableLoopGuard: true,
            requireFinalText: true,
            onStep: opts.onStep,
          }),
        ]
      : []),
  ];

  const wave3Results = await Promise.all(wave3Jobs);
  const verifierResults = wave3Results.slice(0, candidates.length);
  const diffTester = shouldRunDiffTester ? wave3Results[candidates.length] : null;
  candidates.forEach((c, idx) => {
    c.verifier = verifierResults[idx];
    c.verdict = parseVerifierVerdict(c.verifier.finalText);
  });
  workers.push(...verifierResults, ...(diffTester ? [diffTester] : []));

  // Cross-execute Differential Discriminating Test Suite across ALL candidates in parallel
  if (diffTempFiles.has('/tmp/shift_diff_run.sh')) {
    await Promise.all(
      candidates.map(async (c) => {
        c.diffTestRes = await runDiffSuiteOn(c.sandbox);
      }),
    );
  }

  // Wave 4: Independent Cross-Audit Patch Judge (full production-first diff visibility + Blind Spec Matrix + Differential Test Matrix)
  const passingCandidates = candidates.filter((c) => c.verdict === 'PASS');
  let winnerId = passingCandidates[0]?.id || 'A';
  let judgeReport = '';
  let judgePolishNeeded = false;

  // Run Judge whenever multiple candidates passed, zero passed, 3-candidate mode is active, or diff-tester ran
  const shouldRunJudge = passingCandidates.length !== 1 || candidates.length >= 3 || Boolean(diffTester);
  if (shouldRunJudge) {
    const allowedIds = candidates.map((c) => c.id);
    const diffLimit = candidates.length >= 3 ? 36_000 : 40_000;
    const judgeSections = candidates.flatMap((c) => [
      '---',
      `## Candidate ${c.id} (Verifier Verdict: ${c.verdict}${c.diffTestRes ? ` | Diff-Test Exit: ${c.diffTestRes.exitCode}` : ''})`,
      ...(c.gitStatus ? ['### git status --short', '```', c.gitStatus.slice(0, 1800), '```'] : []),
      ...(c.blindOut ? [`### Blind Spec Result ${c.id}`, '```', c.blindOut.slice(0, 3000), '```'] : []),
      ...(c.diffTestRes ? [`### Differential Discriminating Test Result ${c.id}`, '```', c.diffTestRes.text.slice(0, 4000), '```'] : []),
      `### Diff ${c.id}`,
      '```diff',
      (c.diffText || '(EMPTY)').slice(0, diffLimit),
      '```',
      `### Verifier ${c.id} Report`,
      (c.verifier.finalText || '').slice(0, 6000),
      '',
    ]);

    const judgePrompt = [
      instruction,
      '',
      ...(diffTester?.finalText ? ['---', '## Differential Divergence Map (from diff-tester)', diffTester.finalText.slice(0, 4000), ''] : []),
      ...judgeSections,
      `Compare Candidates ${allowedIds.join(', ')} objectively against EVERY requirement, negative/edge case, blind spec result, and differential test matrix result. End with \`WINNER: ${allowedIds.join(' | ')}\` and \`POLISH_NEEDED: YES | NO\` plus any concrete defects or rival-candidate edge-case fixes to incorporate.`,
    ].join('\n');

    const judge = await runAgentLoop({
      role: 'patch-judge',
      phase: 'phase4-judge',
      client,
      sandbox: sandboxA,
      systemPrompt: JUDGE_SYSTEM,
      userPrompt: judgePrompt,
      tools: READONLY_TOOLS,
      readOnly: true,
      maxSteps: 10,
      maxWallMs: 900_000,
      maxTokens: 32768,
      reasoningEffort: coreEffort,
      enableLoopGuard: true,
      requireFinalText: true,
      onStep: opts.onStep,
    });
    workers.push(judge);
    winnerId = parseJudgeWinner(judge.finalText, allowedIds);
    judgePolishNeeded = parseJudgePolishNeeded(judge.finalText);
    judgeReport = judge.finalText || '';
  } else {
    judgeReport = `Candidate ${winnerId} passed Adversarial Verifier while sibling candidate required revision.`;
  }

  const winningCandidate = candidates.find((c) => c.id === winnerId) || candidates[0];
  const winningSandbox = winningCandidate.sandbox;
  const rivalCandidates = candidates.filter((c) => c.id !== winningCandidate.id);
  const prePolishPassed = winningCandidate.verdict === 'PASS';
  let finalVerdict = winningCandidate.verdict;
  let latestDefectReport = winningCandidate.verifier.finalText;
  const winnerFailedDiffTest = Boolean(winningCandidate.diffTestRes && winningCandidate.diffTestRes.exitCode !== 0);
  const blindPassed = (out) => typeof out === 'string' && /^blind_spec_exit=0\b/.test(out);
  const blindFailed = (out) => typeof out === 'string' && /^blind_spec_exit=[1-9]/.test(out);
  const winnerFailedValidBlindSpec =
    blindFailed(winningCandidate.blindOut) && rivalCandidates.some((r) => blindPassed(r.blindOut));
  if (winnerFailedDiffTest || winnerFailedValidBlindSpec) {
    judgePolishNeeded = true;
  }

  // Monotonic Safe-Polish Snapshot Guard: snapshot an already-passing winner BEFORE polish so we can never regress PASS -> REVISE
  let prePolishPatch = null;
  const maxRoundsToRun = finalVerdict !== 'PASS' ? maxPolishRounds : (judgePolishNeeded ? Math.max(2, maxPolishRounds) : 0);
  if (maxRoundsToRun > 0 && prePolishPassed) {
    prePolishPatch = await winningSandbox.capturePatch();
  }

  // Wave 5: Conditional Targeted Polish + Cross-Pollination Re-Verify
  // Triggered if winner did NOT pass Verifier, failed Differential Discriminating Tests, OR Judge flagged POLISH_NEEDED: YES
  if (maxRoundsToRun > 0) {
    const rivalDiffsBlock = rivalCandidates
      .map(
        (r) =>
          `### Rival Candidate ${r.id} Diff (Verdict: ${r.verdict}${r.diffTestRes ? ` | Diff-Test Exit: ${r.diffTestRes.exitCode}` : ''})\n\`\`\`diff\n${(r.diffText || '(none)').slice(0, 18_000)}\n\`\`\``,
      )
      .join('\n\n');

    for (let round = 1; round <= maxRoundsToRun; round++) {
      const curDiff = await winningSandbox.getGitDiff(48_000);
      const refinerPrompt = [
        instruction,
        '',
        '---',
        `## Winning Candidate ${winningCandidate.id} Current Patch`,
        '```diff',
        curDiff || '(EMPTY DIFF)',
        '```',
        '',
        '---',
        `## Defect Report & Cross-Audit Judge Synthesis (Polish Round ${round}/${maxRoundsToRun})`,
        latestDefectReport || '(no verifier report)',
        '',
        ...(winningCandidate.diffTestRes
          ? [`### Differential Discriminating Test Output on Candidate ${winningCandidate.id}`, '```', winningCandidate.diffTestRes.text.slice(0, 4000), '```', '']
          : []),
        judgeReport ? `### Judge Notes & Rival Edge Cases to Incorporate\n${judgeReport}` : '',
        '',
        '---',
        '## Alternative Independent Candidate Diffs (Reference Only — Borrow Any Better Edge-Case Handling)',
        rivalDiffsBlock || '(none)',
        '',
        'Fix every concrete defect, failing differential test, and missing edge case listed above, remove any stray files, re-run all repo unit/regression tests until 100% green, inspect `git status --short` and `git_diff`, and summarize your fixes.',
      ].join('\n');

      const refiner = await runAgentLoop({
        role: `refiner-w${winningCandidate.id}-r${round}`,
        phase: `phase5-polish-r${round}`,
        client,
        sandbox: winningSandbox,
        systemPrompt: REFINER_SYSTEM,
        userPrompt: refinerPrompt,
        tools: CODING_TOOLS,
        readOnly: false,
        maxSteps: opts.refinerMaxSteps ?? 35,
        maxWallMs: 1_200_000,
        maxTokens: 20480,
        reasoningEffort: coreEffort,
        enableLoopGuard: true,
        requireNonEmptyDiffOnExit: true,
        onStep: opts.onStep,
      });
      workers.push(refiner);

      const postBlindOut = await runBlindSpecOn(winningSandbox);
      const postDiffRes = await runDiffSuiteOn(winningSandbox);
      const [postDiff, postStatus] = await Promise.all([
        winningSandbox.getGitDiff(64_000),
        getGitStatusShort(winningSandbox),
      ]);
      const combinedPostSpec = [postBlindOut, postDiffRes?.text].filter(Boolean).join('\n\n--- DIFFERENTIAL TEST ---\n');
      const reVerifier = await runAgentLoop({
        role: `reverifier-w${winningCandidate.id}-r${round}`,
        phase: `phase5-reverify-r${round}`,
        client,
        sandbox: winningSandbox,
        systemPrompt: VERIFIER_SYSTEM,
        userPrompt: buildVerifyPrompt(`${winningCandidate.id}-polish-r${round}`, postDiff, combinedPostSpec, postStatus),
        tools: VERIFIER_TOOLS,
        readOnly: false,
        maxSteps: opts.verifierMaxSteps ?? 24,
        maxWallMs: 900_000,
        maxTokens: 16384,
        reasoningEffort: coreEffort,
        enableLoopGuard: true,
        requireFinalText: true,
        onStep: opts.onStep,
      });
      workers.push(reVerifier);

      finalVerdict = parseVerifierVerdict(reVerifier.finalText);
      latestDefectReport = reVerifier.finalText;
      if (finalVerdict === 'PASS') break;
    }
  }

  // Always clean /tmp/shift_* before capturing final patch
  await winningSandbox.exec('rm -rf /tmp/shift_spec_* /tmp/shift_diff_* /tmp/shift_verify_* 2>/dev/null || true', { timeoutSec: 20 });

  let patchInfo = await winningSandbox.capturePatch();
  let rolledBackToPrePolish = false;
  let fallbackCandidateId = null;
  if (prePolishPatch && prePolishPatch.bytes > 0 && (finalVerdict !== 'PASS' || patchInfo.bytes === 0)) {
    patchInfo = prePolishPatch;
    finalVerdict = 'PASS';
    rolledBackToPrePolish = true;
  } else if ((finalVerdict !== 'PASS' || patchInfo.bytes === 0) && passingCandidates.length > 0) {
    // Monotonic Passing-Rival Fallback: never submit an unverified REVISE/empty patch if a rival candidate already passed Adversarial Verifier!
    const rankedPassing = [...passingCandidates]
      .filter((c) => c.id !== winningCandidate.id)
      .sort((a, b) => {
        const aDiffOk = a.diffTestRes?.exitCode === 0 ? 1 : 0;
        const bDiffOk = b.diffTestRes?.exitCode === 0 ? 1 : 0;
        if (bDiffOk !== aDiffOk) return bDiffOk - aDiffOk;
        const aBlindOk = blindPassed(a.blindOut) ? 1 : 0;
        const bBlindOk = blindPassed(b.blindOut) ? 1 : 0;
        return bBlindOk - aBlindOk;
      });
    for (const fallback of rankedPassing) {
      await fallback.sandbox.exec('rm -rf /tmp/shift_spec_* /tmp/shift_diff_* /tmp/shift_verify_* 2>/dev/null || true', { timeoutSec: 20 });
      const candidatePatch = await fallback.sandbox.capturePatch();
      if (candidatePatch.bytes > 0) {
        patchInfo = candidatePatch;
        finalVerdict = 'PASS';
        fallbackCandidateId = fallback.id;
        break;
      }
    }
  }

  const mergedLedger = mergeLedgers(workers.map((w) => w.ledger), client.config.pricing);
  const sequentialWorkerMs = workers.reduce((acc, w) => acc + w.wallMs, 0);
  const wallMs = Date.now() - startedAt;

  const candidateVerdicts = Object.fromEntries(candidates.map((c) => [c.id, c.verdict]));

  return {
    mode: 'shift-arena',
    arenaVersion: sandboxC ? 'v5-cleanroom-difftest' : 'v2-2way',
    winner: fallbackCandidateId || winningCandidate.id,
    candidateVerdicts,
    judgePolishNeeded,
    rolledBackToPrePolish,
    fallbackCandidateId,
    blindSpecAuthored: specTempFiles.has('/tmp/shift_spec_run.sh'),
    diffTestAuthored: diffTempFiles.has('/tmp/shift_diff_run.sh'),
    finalVerdict,
    wallMs,
    sequentialWorkerMs,
    parallelSpeedup: wallMs > 0 ? Number((sequentialWorkerMs / wallMs).toFixed(2)) : 1,
    totalLoopGuardInterventions: workers.reduce((acc, w) => acc + (w.loopGuardInterventions || 0), 0),
    workers,
    ledgerSummary: summarizeLedger(mergedLedger),
    patchInfo,
  };
}
