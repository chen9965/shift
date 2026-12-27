import readline from 'node:readline';
import { HeadlessShift, type HeadlessShiftOptions, type RunStatusPayload } from './runtime.js';

interface JsonRpcRequest {
  jsonrpc: '2.0';
  id?: string | number | null;
  method: string;
  params?: Record<string, unknown>;
}

interface JsonRpcResponse {
  jsonrpc: '2.0';
  id: string | number | null;
  result?: unknown;
  error?: { code: number; message: string; data?: unknown };
}

const MCP_TOOLS = [
  {
    name: 'shift_arena_solve',
    description:
      'Compare independent candidates in a clean Git repository or request read-only analysis. Returns review status, available test evidence, candidate diffs and reported usage. Changes stay in their own worktrees until explicitly applied.',
    inputSchema: {
      type: 'object',
      properties: {
        goal: {
          type: 'string',
          description: 'Clear task, bug report, or feature specification to solve in parallel.',
        },
        workspacePath: {
          type: 'string',
          description: 'Absolute path to the target Git repository (defaults to current working directory).',
        },
        tier: {
          type: 'string',
          enum: ['fast', 'full'],
          description:
            'Fast uses two candidates. Full uses three plus separate reviewers and a comparison of divergent behavior. Default is fast.',
        },
        connectionId: {
          type: 'string',
          description: 'Optional Shift connection ID, label, or provider kind (uses the configured selection if omitted).',
        },
        model: {
          type: 'string',
          description: 'Optional model ID override (e.g. deepseek-chat, qwen3-coder).',
        },
        readOnly: {
          type: 'boolean',
          description: 'If true, run read-only analysis without editing any files.',
        },
        wait: {
          type: 'boolean',
          description: 'Wait for completion and return candidate diffs and review status (default: true). Returns early if approval is required. Set false to run asynchronously and poll with shift_run_status.',
        },
      },
      required: ['goal'],
    },
  },
  {
    name: 'shift_parallel_run',
    description:
      'Decompose and execute a multi-part coding or analysis task in parallel using Shift dependency-aware DAG scheduling, scoped handoffs, and isolated Git worktrees.',
    inputSchema: {
      type: 'object',
      properties: {
        goal: { type: 'string', description: 'Goal to decompose and run in parallel.' },
        workspacePath: { type: 'string', description: 'Optional workspace directory path.' },
        connectionId: { type: 'string', description: 'Optional Shift connection ID or label.' },
        model: { type: 'string', description: 'Optional model ID override.' },
        readOnly: { type: 'boolean', description: 'Run in read-only plan mode.' },
        wait: { type: 'boolean', description: 'Wait for completion or an approval request (default: true).' },
      },
      required: ['goal'],
    },
  },
  {
    name: 'shift_run_status',
    description:
      'Retrieve progress, pending approvals, review status, candidate diffs and reported usage for a Shift run.',
    inputSchema: {
      type: 'object',
      properties: {
        runId: { type: 'string', description: 'Run UUID returned by shift_arena_solve or shift_parallel_run.' },
        includeDiff: { type: 'boolean', description: 'Include unified Git diffs from isolated candidate branches (default: true).' },
      },
      required: ['runId'],
    },
  },
  {
    name: 'shift_connections',
    description:
      'List all available model connections detected by Shift (native subscriptions like Claude Code / Codex / OpenCode / Antigravity, configured APIs like DeepSeek / OpenRouter, local Ollama, and 429 failover routing groups) along with the recommended default for cheap parallel execution.',
    inputSchema: {
      type: 'object',
      properties: {},
    },
  },
] as const;

const MCP_PROMPTS = [
  {
    name: 'shift-arena-fast',
    description: 'Compare two solutions using Shift Fast Arena in isolated worktrees.',
    arguments: [
      { name: 'goal', description: 'Task or bug description', required: true },
      { name: 'workspacePath', description: 'Repository path (optional)', required: false },
    ],
  },
  {
    name: 'shift-arena-full',
    description: 'Run Full Arena with three independent candidates and separate reviews.',
    arguments: [
      { name: 'goal', description: 'Complex engineering task description', required: true },
      { name: 'workspacePath', description: 'Repository path (optional)', required: false },
    ],
  },
] as const;

export function formatRunMarkdown(result: RunStatusPayload): string {
  const lines: string[] = [
    `# Shift Parallel Run (${result.preset}) — ${result.status.toUpperCase()}`,
    `- **Run ID**: \`${result.runId}\``,
    `- **Progress**: ${result.progress.done}/${result.progress.total} tasks completed`,
  ];
  if (result.approvalRequired) {
    const {pending, dataDir, nextStep} = result.approvalRequired;
    lines.push('', '## Approval required');
    for (const item of pending) {
      const label = item.task === 'planner' ? 'Planner' : 'Task ' + item.task;
      lines.push('- ' + label + ' · ' + item.operation + ' · ' + item.risk);
    }
    lines.push('', nextStep, '', 'Data directory', '', '    ' + dataDir.replace(/[\r\n]/g, ' '));
    return lines.join('\n');
  }
  if (result.workspacePath) lines.push(`- **Workspace**: \`${result.workspacePath}\``);
  if (result.preset === 'arena' || result.preset === 'arena-fast') {
    const review = result.arenaReview;
    lines.push('- **Review** ' + (review?.status ?? 'No review recorded'));
    if (review?.winner) lines.push('- **Selected candidate** ' + review.winner);
    if (review?.summary) lines.push('', review.summary);
    if (result.reviewValidity !== 'not-applicable') lines.push('- **Reviewed files** ' + result.reviewValidity);
    if (result.application !== 'not-applicable') lines.push('- **Application** ' + result.application);
    if (review?.status === 'checks-passed' && result.application !== 'applied') lines.push('Local tests passed. Check the changes against the goal before applying them.');
  }
  if (result.execution?.reported) {
    const tokens = `in ${result.execution.input?.toLocaleString() ?? '—'} / out ${result.execution.output?.toLocaleString() ?? '—'}`;
    const usd = result.execution.priced ? ` · $${result.execution.usd.toFixed(4)}` : '';
    lines.push(`- **Execution Receipt**: peak ${result.execution.peak} parallel agents · ${tokens} tokens${usd}`);
  }

  lines.push('', '## Tasks');
  for (const task of result.tasks) {
    lines.push(`- **${task.title}** (${task.worker} · \`${task.model}\`): **${task.status}**${task.error ? ` — ${task.error}` : ''}`);
  }

  if (result.finalSummary && result.finalSummary !== result.arenaReview?.summary) {
    lines.push('', result.arenaReview ? '## Model notes' : '## Final Synthesis', '', result.finalSummary);
  }

  if (result.diffs.length > 0) {
    lines.push('', '## Candidate diffs', '', 'This command does not apply changes.');
    for (const d of result.diffs) {
      lines.push(
        '',
        `### ${d.title} (\`${d.taskId}\`, ${d.files.length} file(s))`,
        ...(d.selected ? ['**Selected candidate**'] : []),
        ...(d.error ? [d.error] : d.applied === null ? ['Application unknown'] :
          d.applied !== undefined ? [d.applied ? 'Applied' : 'Not applied'] : []),
        ...(d.files.length || d.error ? [] : ['No changes']),
        ...d.files.map((f) => `- \`${f.status}\` ${f.path}`),
        '',
        '```diff',
        d.patch.slice(0, 16000),
        '```',
        ...(d.truncated || d.patch.length > 16000 ? ['Diff preview truncated. Inspect the worktree before applying.'] : []),
      );
    }
  }

  return lines.join('\n');
}

export function createMcpHandler(runtime: HeadlessShift, version: string, defaultWorkspace?: string | null) {
  return async function handleMessage(msg: JsonRpcRequest): Promise<JsonRpcResponse | null> {
    const id = msg.id ?? null;
    const isNotification = msg.id === undefined;

    try {
      switch (msg.method) {
        case 'initialize': {
          const clientProto =
            typeof msg.params?.protocolVersion === 'string' ? msg.params.protocolVersion : '2024-11-05';
          return {
            jsonrpc: '2.0',
            id,
            result: {
              protocolVersion: clientProto,
              capabilities: {
                tools: {},
                prompts: {},
              },
              serverInfo: {
                name: 'shift',
                version,
              },
            },
          };
        }

        case 'notifications/initialized':
        case 'notifications/cancelled':
          return null;

        case 'ping':
          return isNotification ? null : { jsonrpc: '2.0', id, result: {} };

        case 'tools/list':
          return {
            jsonrpc: '2.0',
            id,
            result: { tools: MCP_TOOLS },
          };

        case 'prompts/list':
          return {
            jsonrpc: '2.0',
            id,
            result: { prompts: MCP_PROMPTS },
          };

        case 'prompts/get': {
          const name = String(msg.params?.name ?? '');
          const args = (msg.params?.arguments as Record<string, string> | undefined) ?? {};
          const goal = args.goal || '<describe the task>';
          const ws = args.workspacePath || defaultWorkspace || process.cwd();
          if (name === 'shift-arena-fast' || name === 'shift-arena-full') {
            const tier = name === 'shift-arena-full' ? 'full' : 'fast';
            return {
              jsonrpc: '2.0',
              id,
              result: {
                description: `Invoke Shift Arena (${tier}) parallel engine`,
                messages: [
                  {
                    role: 'user',
                    content: {
                      type: 'text',
                      text: `Use the \`shift_arena_solve\` tool with tier="${tier}", workspacePath="${ws}", and goal:\n\n${goal}\n\nCheck the review status and test evidence. Inspect each candidate diff before applying changes.`,
                    },
                  },
                ],
              },
            };
          }
          return {
            jsonrpc: '2.0',
            id,
            error: { code: -32602, message: `Unknown prompt: ${name}` },
          };
        }

        case 'tools/call': {
          const name = String(msg.params?.name ?? '');
          const args = (msg.params?.arguments as Record<string, unknown> | undefined) ?? {};

          if (name === 'shift_connections') {
            const info = runtime.listConnections();
            const text = JSON.stringify(info, null, 2);
            return {
              jsonrpc: '2.0',
              id,
              result: {
                content: [{ type: 'text', text }],
                structuredContent: info,
              },
            };
          }

          if (name === 'shift_arena_solve') {
            const goal = typeof args.goal === 'string' ? args.goal : '';
            const tier = args.tier === 'full' ? 'arena' : 'arena-fast';
            const workspacePath =
              typeof args.workspacePath === 'string' && args.workspacePath.trim()
                ? args.workspacePath.trim()
                : defaultWorkspace ?? process.cwd();
            const result = await runtime.runParallel({
              goal,
              workspacePath,
              preset: tier,
              connectionId: typeof args.connectionId === 'string' ? args.connectionId : undefined,
              model: typeof args.model === 'string' ? args.model : undefined,
              readOnly: Boolean(args.readOnly),
              wait: args.wait !== false,
            });
            return {
              jsonrpc: '2.0',
              id,
              result: {
                content: [{ type: 'text', text: formatRunMarkdown(result) }],
                structuredContent: result,
              },
            };
          }

          if (name === 'shift_parallel_run') {
            const goal = typeof args.goal === 'string' ? args.goal : '';
            const workspacePath =
              typeof args.workspacePath === 'string' && args.workspacePath.trim()
                ? args.workspacePath.trim()
                : defaultWorkspace ?? process.cwd();
            const result = await runtime.runParallel({
              goal,
              workspacePath,
              preset: 'default',
              connectionId: typeof args.connectionId === 'string' ? args.connectionId : undefined,
              model: typeof args.model === 'string' ? args.model : undefined,
              readOnly: Boolean(args.readOnly),
              wait: args.wait !== false,
            });
            return {
              jsonrpc: '2.0',
              id,
              result: {
                content: [{ type: 'text', text: formatRunMarkdown(result) }],
                structuredContent: result,
              },
            };
          }

          if (name === 'shift_run_status') {
            const runId = typeof args.runId === 'string' ? args.runId.trim() : '';
            if (!runId) throw new Error('runId is required.');
            const result = await runtime.getRunStatus(runId, args.includeDiff !== false);
            return {
              jsonrpc: '2.0',
              id,
              result: {
                content: [{ type: 'text', text: formatRunMarkdown(result) }],
                structuredContent: result,
              },
            };
          }

          return {
            jsonrpc: '2.0',
            id,
            error: { code: -32601, message: `Unknown tool: ${name}` },
          };
        }

        default:
          if (isNotification) return null;
          return {
            jsonrpc: '2.0',
            id,
            error: { code: -32601, message: `Method not found: ${msg.method}` },
          };
      }
    } catch (err) {
      if (isNotification) return null;
      const message = err instanceof Error ? err.message : String(err);
      if (msg.method === 'tools/call') {
        return {
          jsonrpc: '2.0',
          id,
          result: {
            isError: true,
            content: [{ type: 'text', text: `Error: ${message}` }],
          },
        };
      }
      return {
        jsonrpc: '2.0',
        id,
        error: { code: -32000, message },
      };
    }
  };
}

export async function startMcpStdioServer(
  options: HeadlessShiftOptions & { version: string; defaultWorkspace?: string | null },
): Promise<void> {
  const runtime = await HeadlessShift.open(options);
  const handle = createMcpHandler(runtime, options.version, options.defaultWorkspace);
  const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });

  const shutdown = async () => {
    rl.close();
    await runtime.close().catch(() => {});
    process.exit(0);
  };
  process.on('SIGINT', () => void shutdown());
  process.on('SIGTERM', () => void shutdown());

  rl.on('line', (raw) => {
    const line = raw.trim();
    if (!line) return;
    void (async () => {
      let parsed: JsonRpcRequest;
      try {
        parsed = JSON.parse(line) as JsonRpcRequest;
      } catch {
        const errResp: JsonRpcResponse = {
          jsonrpc: '2.0',
          id: null,
          error: { code: -32700, message: 'Parse error' },
        };
        process.stdout.write(JSON.stringify(errResp) + '\n');
        return;
      }
      const response = await handle(parsed);
      if (response) {
        process.stdout.write(JSON.stringify(response) + '\n');
      }
    })();
  });

  rl.on('close', () => {
    void runtime.close().finally(() => process.exit(0));
  });
}
