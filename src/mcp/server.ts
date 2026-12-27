import { isAbsolute } from 'node:path';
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

const workerProperties = {
  workerConnectionId: {type:'string', description:'Optional worker connection ID or unique label. Omit to use the main account.'},
  workerModel: {type:'string', description:'Model for delegated work and independent Arena checks. The main model handles coordination and the final verdict.'},
  taskSkillId: {type:'string', description:'An installed skill ID for this run. In Arena, only candidates receive this skill.'},
};

function flag(value: unknown, name: string, defaultValue: boolean): boolean {
  if (value === undefined) return defaultValue;
  if (typeof value !== 'boolean') throw new Error(name + ' must be a boolean.');
  return value;
}

function modelOptions(args: Record<string, unknown>) {
  const read = (name: string) => {
    const value = args[name];
    if (value === undefined) return;
    if (typeof value !== 'string' || !value.trim()) throw new Error(name + ' must be a non-empty string.');
    return value.trim();
  };
  return {
    connectionId: read('connectionId'), model: read('model'),
    workerConnectionId: read('workerConnectionId'), workerModel: read('workerModel'),
    taskSkillId: read('taskSkillId'),
  };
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
          description: 'Absolute path to the Git repository. Omit to use the configured workspace. With --no-workspace, edits require an explicit path.',
        },
        tier: {
          type: 'string',
          enum: ['fast', 'full', 'adaptive'],
          description:
            'Fast uses two candidates. Full uses three with separate reviewers. Adaptive checks two independently and adds a targeted repair when needed. Default is fast.',
        },
        connectionId: {
          type: 'string',
          description: 'Use the saved selection or sole configured account. When several match, set the exact ID from shift_connections.',
        },
        model: {
          type: 'string',
          description: 'Optional model ID override (e.g. deepseek-chat, qwen3-coder).',
        },
        ...workerProperties,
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
        workspacePath: { type: 'string', description: 'Optional absolute workspace path. With --no-workspace, omitting this leaves the run unlinked to a project.' },
        connectionId: { type: 'string', description: 'Connection ID or unique label. Use shift_connections when no unambiguous default is available.' },
        model: { type: 'string', description: 'Optional model ID override.' },
        ...workerProperties,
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
      'List all available model connections detected by Shift (native subscriptions like Claude Code / Codex / OpenCode / Antigravity, configured APIs like DeepSeek / OpenRouter, local Ollama, and 429 failover routing groups) and the saved or sole configured default. A null recommendation means you must select a connection.',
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
    ...(result.progress.total ? [`- **Progress**: ${result.progress.done}/${result.progress.total} tasks completed`] : []),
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
  if (result.preset === 'arena' || result.preset === 'arena-fast' || result.preset === 'arena-adaptive') {
    const review = result.arenaReview;
    lines.push('- **Review** ' + (review?.status ?? 'No review recorded'));
    if (review?.winner) lines.push('- **Selected candidate** ' + review.winner);
    if (review?.summary) lines.push('', review.summary);
    if (review?.candidateChecks?.length) {
      lines.push('', '**Local commands at review** (same label = same command, coverage may differ)');
      for (const row of review.candidateChecks) {
        const labels = Object.entries(row.commands).map(([id, state]) => id + ' ' + state);
        lines.push('- Candidate ' + row.candidate + ' · ' + (labels.join(', ') || 'No test result'));
      }
    }
    if (result.reviewValidity !== 'not-applicable') lines.push('- **Reviewed files** ' + result.reviewValidity);
    if (result.application !== 'not-applicable') lines.push('- **Application** ' + result.application);
    if (review?.status === 'checks-passed' && result.application !== 'applied') lines.push('Local tests passed. Check the changes against the goal before applying them.');
  }
  const stats = result.execution;
  if (stats?.total) {
    const info = [];
    if (stats.elapsedMs !== undefined) info.push((stats.elapsedMs / 1000).toFixed(2) + ' s elapsed');
    if (stats.peak) info.push('peak ' + stats.peak + ' simultaneous workers');
    if (stats.apiRequests) info.push(stats.apiRequests + ' API attempts including retries' + (stats.counted !== stats.total ? ' (partial)' : ''));
    if (stats.reported) info.push('in ' + (stats.input?.toLocaleString() ?? '—') + ' / out ' +
      (stats.output?.toLocaleString() ?? '—') + ' tokens' + (stats.partialUsage || stats.reported < stats.total ? ' (partial)' : ''));
    const money = (amount: number) => amount > 0 && amount < 1e-8 ? '<0.00000001' : amount.toLocaleString('en-US',{maximumFractionDigits:8});
    info.push(stats.priced ? 'reported USD ' + money(stats.usd) +
      (stats.partialCost || stats.priced < stats.total ? ' (partial)' : '') : 'cost unreported');
    lines.push('- **Execution Receipt** ' + info.join(' · '));
    for (const kind of ['list','allowance','estimate'] as const) {
      const price = stats.referencePrices?.[kind];
      if (!price) continue;
      const label = {list:'List price',allowance:'Go allowance used',estimate:'Provider estimate'}[kind];
      lines.push('  - ' + label + ' USD ' + money(price.usd) + ' (' + price.requests + ' requests, separate from reported cost)');
    }
    for (const row of stats.models) {
      const id = (row.reportedModel || row.requested || '—').replace(/`/g, '');
      const count = row.apiRequests ? ' · ' + row.apiRequests + ' calls' + (row.counted !== row.total ? ' (partial)' : '') : '';
      const cost = row.priced ? ' · USD ' + money(row.usd) + (row.partialCost || row.priced < row.total ? ' (partial)' : '') : '';
      lines.push('  - ' + row.role + ' · `' + id + '`' + count + cost);
    }
  }

  if (result.tasks.length) lines.push('', '## Tasks');
  for (const task of result.tasks) {
    lines.push(`- **${task.title}** (${task.worker} · \`${task.model}\`): **${task.status}**${task.error ? ` — ${task.error}` : ''}`);
  }

  if (result.finalSummary && result.finalSummary !== result.arenaReview?.summary) {
    lines.push('', result.arenaReview ? '## Model notes' : '## Final Synthesis', '', result.finalSummary);
  }

  if (result.diffs.length > 0) {
    lines.push('', '## Candidate diffs', '', 'This command does not apply changes.');
    for (const d of result.diffs) {
      if (d.withheld) {
        lines.push('', '### ' + d.title + ' (' + d.taskId + ')',
          ...(d.selected ? ['**Selected candidate**'] : []),
          'Diff withheld because it may include sensitive content. Inspect this worktree locally.');
        continue;
      }
      lines.push(
        '',
        `### ${d.title} (\`${d.taskId}\`, ${d.files.length} file(s))`,
        ...(d.selected ? ['**Selected candidate**'] : []),
        ...(d.error ? [d.error] : d.applied !== undefined ? [d.applied === null ? 'Application unconfirmed' : d.applied ? 'Applied' : 'Not applied'] : []),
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

export function createMcpHandler(runtime: HeadlessShift, version: string, defaultWorkspace: string | null = process.cwd()) {
  // Explicit null means --no-workspace. Both tools and prompts must respect it.
  function workspaceFor(value: unknown) {
    if (value === undefined) return defaultWorkspace;
    if (typeof value !== 'string' || !isAbsolute(value.trim())) {
      throw new Error('workspacePath must be an absolute path. Omit it to use the configured workspace.');
    }
    return value.trim();
  }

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
          const ws = workspaceFor(args.workspacePath);
          const scope = ws ? 'workspacePath=' + JSON.stringify(ws) :
            'readOnly=true and no workspace unless the user specifies a project for edits';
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
                      text: `Use the \`shift_arena_solve\` tool with tier="${tier}", ${scope}, and goal:\n\n${goal}\n\nCheck the review status and test evidence. Inspect each candidate diff before applying changes.`,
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

          if (name === 'shift_arena_solve' || name === 'shift_parallel_run') {
            const arena = name === 'shift_arena_solve';
            if (arena && args.tier !== undefined && args.tier !== 'fast' && args.tier !== 'full' && args.tier !== 'adaptive') {
              throw new Error('tier must be fast, full or adaptive.');
            }
            const result = await runtime.runParallel({
              goal: typeof args.goal === 'string' ? args.goal : '',
              workspacePath: workspaceFor(args.workspacePath),
              preset: arena ? (args.tier === 'full' ? 'arena' : args.tier === 'adaptive' ? 'arena-adaptive' : 'arena-fast') : 'default',
              ...modelOptions(args),
              readOnly: flag(args.readOnly, 'readOnly', false),
              wait: flag(args.wait, 'wait', true),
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
            const result = await runtime.getRunStatus(runId, flag(args.includeDiff, 'includeDiff', true));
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
