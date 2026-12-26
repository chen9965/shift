#!/usr/bin/env node
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { cp, mkdir } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  detectNativeDirectoryPicker,
  openExternalNative,
  pickDirectoryNative,
  resolveDefaultDataDir,
  resolveWebRoot,
} from './core/native-ui.js';
import { startShift } from './server/index.js';
import { HeadlessShift } from './mcp/runtime.js';
import { formatRunMarkdown, startMcpStdioServer } from './mcp/server.js';

const moduleDir = path.dirname(fileURLToPath(import.meta.url));
const packageRoot = path.resolve(moduleDir, '..');

function readVersion(): string {
  try {
    const raw = readFileSync(path.resolve(packageRoot, 'package.json'), 'utf8');
    const parsed = JSON.parse(raw) as { version?: string };
    return parsed.version || '0.4.0';
  } catch {
    return '0.4.0';
  }
}

function printHelp(): void {
  console.log(`Shift v${readVersion()} — High-ROI parallel agent orchestration engine (MCP + Skills + Local Web UI)

Usage:
  shift [options]                       Start the local Web UI & Pixel Office cockpit
  shift mcp [options]                   Start stdio MCP server for Claude Code / Codex / Cursor / OpenCode / Antigravity
  shift arena "<goal>" [options]        Run Shift parallel isolated-worktree Arena from CLI
  shift arena --resume <runId> [--data-dir <dir>] [--json]
                                       Continue a paused Fast or Full run with its original settings
  shift setup [--install-skills]        Detect local agents and configure Shift MCP + portable skills

Web UI Options:
  -w, --workspace <dir>   Pre-grant a repository/workspace directory (repeatable; defaults to current directory)
      --no-workspace      Start without pre-granting the current directory
  -p, --port <number>     Bind loopback port on 127.0.0.1 (default: ephemeral)
      --data-dir <dir>    Override Shift data directory (default: OS app data dir or $SHIFT_DATA_DIR)
      --web-root <dir>    Override built UI directory (auto-detected from desktop/dist)
      --open              Open the local workspace URL in your default browser
      --no-open           Do not auto-open a browser
      --print-url         Print only the authenticated launch URL to stdout

Arena / MCP Options:
      --tier <fast|full>  Arena tier: fast (5 seats, 2 worktrees) or full (12 seats, 3 worktrees + diff matrix)
      --connection <id>   Connection ID, label, or provider kind (uses configured selection if omitted)
      --model <id>        Model ID override (e.g. deepseek-chat, qwen3-coder)
      --read-only         Run analysis only without writing files
      --json              Print structured JSON output (for shift arena)

General:
  -v, --version           Print version and exit
  -h, --help              Show this help message

Quick plug-in for existing agents (zero switching cost):
  npx skills add chen9965/shift
  claude mcp add shift -- npx -y @shift-run/cli mcp`);
}

function takeFlagValue(argv: string[], flag: string, i: number): string {
  const value = argv[i + 1];
  if (!value || value.startsWith('-')) throw new Error(`Missing value for ${flag}`);
  return value;
}

async function runMcpCommand(argv: string[]): Promise<void> {
  let dataDir: string | undefined;
  let workspace: string | null = process.cwd();
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a === '-h' || a === '--help') {
      printHelp();
      return;
    } else if (a === '--data-dir') {
      dataDir = path.resolve(takeFlagValue(argv, a, i));
      i++;
    } else if (a === '-w' || a === '--workspace') {
      workspace = path.resolve(takeFlagValue(argv, a, i));
      i++;
    } else if (a === '--no-workspace') {
      workspace = null;
    } else {
      throw new Error(`Unknown option for mcp: ${a}`);
    }
  }
  const effectiveDataDir = dataDir ?? path.join(resolveDefaultDataDir(), 'mcp-runtime');
  await startMcpStdioServer({
    dataDir: effectiveDataDir,
    version: readVersion(),
    defaultWorkspace: workspace,
  });
}

async function runArenaCommand(argv: string[]): Promise<void> {
  let dataDir: string | undefined;
  let workspace: string | null = process.cwd();
  let tier: 'fast' | 'full' = 'fast';
  let connectionId: string | undefined;
  let model: string | undefined;
  let readOnly = false;
  let jsonOut = false;
  let resumeId: string | undefined;
  const resuming = argv.includes('--resume');
  const positional: string[] = [];

  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a === '-h' || a === '--help') {
      printHelp();
      return;
    } else if (a === '--resume') {
      if (resumeId) throw new Error('Specify --resume once.');
      resumeId = takeFlagValue(argv, a, i++);
      if (!/^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(resumeId))
        throw new Error('Expected the run UUID printed by shift arena.');
    } else if (resuming && a !== '--data-dir' && a !== '--json') {
      throw new Error('Only --data-dir and --json may accompany --resume. The original goal and settings are preserved.');
    } else if (a === '--data-dir') {
      dataDir = path.resolve(takeFlagValue(argv, a, i));
      i++;
    } else if (a === '-w' || a === '--workspace') {
      workspace = path.resolve(takeFlagValue(argv, a, i));
      i++;
    } else if (a === '--no-workspace') {
      workspace = null;
    } else if (a === '--tier') {
      const val = takeFlagValue(argv, a, i).toLowerCase();
      if (val !== 'fast' && val !== 'full') throw new Error(`Invalid --tier: ${val} (use fast or full)`);
      tier = val;
      i++;
    } else if (a === '--connection') {
      connectionId = takeFlagValue(argv, a, i);
      i++;
    } else if (a === '--model') {
      model = takeFlagValue(argv, a, i);
      i++;
    } else if (a === '--read-only') {
      readOnly = true;
    } else if (a === '--json') {
      jsonOut = true;
    } else if (a.startsWith('-')) {
      throw new Error(`Unknown option for arena: ${a}`);
    } else {
      positional.push(a);
    }
  }

  const goal = positional.join(' ').trim();
  if (!resumeId && !goal) {
    throw new Error('Missing goal. Usage: shift arena "<goal>" [--tier fast|full] [-w <dir>]');
  }

  const effectiveDataDir = dataDir ?? path.join(resolveDefaultDataDir(), 'mcp-runtime');
  if (resumeId && !existsSync(path.join(effectiveDataDir, 'shift.sqlite')))
    throw new Error('No saved runs in this data directory. Use the original --data-dir.');
  const runtime = await HeadlessShift.open({ dataDir: effectiveDataDir, ...(resumeId ? { env: {} } : {}) });
  try {
    const result = resumeId ? await runtime.resumeArena(resumeId) : await runtime.runParallel({
      goal,
      workspacePath: workspace,
      preset: tier === 'full' ? 'arena' : 'arena-fast',
      connectionId,
      model,
      readOnly,
      wait: true,
      timeoutMs: 0,
      stopOnApproval: true,
      onCreated: (id) => console.error('Arena runId ' + id + '\nIf interrupted, resume with shift arena --resume ' + id +
        (dataDir ? ' --data-dir "' + dataDir + '"' : '')),
    });
    if (jsonOut) {
      console.log(JSON.stringify(result, null, 2));
    } else {
      console.log(formatRunMarkdown(result));
    }
    if (result.status !== 'completed' || result.arenaReview?.status === 'needs-review') {
      process.exitCode = 1;
    }
  } finally {
    await runtime.close();
  }
}

async function runSetupCommand(argv: string[]): Promise<void> {
  let installSkills = false;
  let customTarget: string | undefined;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a === '-h' || a === '--help') {
      printHelp();
      return;
    } else if (a === '--install-skills') {
      installSkills = true;
    } else if (a === '--target') {
      customTarget = path.resolve(takeFlagValue(argv, a, i));
      i++;
    } else {
      throw new Error(`Unknown option for setup: ${a}`);
    }
  }

  const home = os.homedir();
  const detected: { name: string; dir: string; mcpHint: string }[] = [
    { name: 'Claude Code', dir: path.join(home, '.claude'), mcpHint: 'claude mcp add shift -- npx -y @shift-run/cli mcp' },
    { name: 'Codex', dir: path.join(home, '.codex'), mcpHint: 'codex mcp add shift -- npx -y @shift-run/cli mcp' },
    { name: 'Cursor', dir: path.join(home, '.cursor'), mcpHint: 'Add "shift": { "command": "npx", "args": ["-y", "@shift-run/cli", "mcp"] } to ~/.cursor/mcp.json' },
    { name: 'OpenCode', dir: path.join(home, '.config', 'opencode'), mcpHint: 'Add shift stdio MCP entry to ~/.config/opencode/opencode.json' },
    { name: 'Antigravity', dir: path.join(home, '.gemini', 'antigravity'), mcpHint: 'Add "shift": { "command": "npx", "args": ["-y", "@shift-run/cli", "mcp"] } to MCP config' },
  ].filter((item) => existsSync(item.dir));

  console.log(`Shift v${readVersion()} — Plug-in Setup (Skills + MCP)\n`);

  if (detected.length > 0) {
    console.log('Detected local coding agents:');
    for (const item of detected) {
      console.log(`  • ${item.name} (${item.dir})`);
      console.log(`    MCP: ${item.mcpHint}`);
    }
    console.log('');
  } else {
    console.log('No local agent config directories detected yet.\n');
  }

  console.log('1. Install Portable Skill (works in Claude Code, Codex, Cursor, OpenCode, Antigravity, OpenClaw):');
  console.log('   npx skills add chen9965/shift\n');
  console.log('2. Connect Shift Parallel Engine MCP (offload tasks to cheaper models with isolated Git worktrees):');
  console.log('   claude mcp add shift -- npx -y @shift-run/cli mcp');
  console.log('   codex mcp add shift -- npx -y @shift-run/cli mcp\n');
  console.log('   Generic MCP JSON:');
  console.log(
    JSON.stringify(
      {
        mcpServers: {
          shift: {
            command: 'npx',
            args: ['-y', '@shift-run/cli', 'mcp'],
          },
        },
      },
      null,
      2,
    ),
  );

  if (installSkills) {
    const skillsRoot = path.join(packageRoot, 'skills');
    if (!existsSync(skillsRoot)) {
      throw new Error(`Bundled skills directory not found at ${skillsRoot}`);
    }
    const skillNames = readdirSync(skillsRoot, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && existsSync(path.join(skillsRoot, entry.name, 'SKILL.md')))
      .map((entry) => entry.name);
    if (!skillNames.length) {
      throw new Error(`No SKILL.md folders found inside ${skillsRoot}`);
    }
    const targetRoots = customTarget
      ? [customTarget]
      : [
          path.join(home, '.agents', 'skills'),
          ...(existsSync(path.join(home, '.claude')) ? [path.join(home, '.claude', 'skills')] : []),
        ];
    console.log(`\nInstalling ${skillNames.length} portable Shift skill(s):`);
    for (const rootDir of targetRoots) {
      for (const skillName of skillNames) {
        const dest = path.join(rootDir, skillName);
        await mkdir(path.dirname(dest), { recursive: true });
        await cp(path.join(skillsRoot, skillName), dest, { recursive: true, force: true });
        console.log(`  ✓ ${skillName} -> ${dest}`);
      }
    }
  }
}

interface ParsedArgs {
  help: boolean;
  version: boolean;
  dataDir?: string;
  webRoot?: string;
  port?: number;
  workspaces: string[];
  noWorkspace: boolean;
  open?: boolean;
  printUrl: boolean;
}

function parseWebArgs(argv: string[]): ParsedArgs {
  const out: ParsedArgs = {
    help: false,
    version: false,
    workspaces: [],
    noWorkspace: false,
    printUrl: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a === '-h' || a === '--help') {
      out.help = true;
    } else if (a === '-v' || a === '--version') {
      out.version = true;
    } else if (a === '--data-dir') {
      out.dataDir = path.resolve(takeFlagValue(argv, a, i));
      i++;
    } else if (a === '--web-root') {
      out.webRoot = path.resolve(takeFlagValue(argv, a, i));
      i++;
    } else if (a === '-w' || a === '--workspace') {
      out.workspaces.push(path.resolve(takeFlagValue(argv, a, i)));
      i++;
    } else if (a === '--no-workspace') {
      out.noWorkspace = true;
    } else if (a === '-p' || a === '--port') {
      const raw = takeFlagValue(argv, a, i);
      const parsed = Number(raw);
      if (!Number.isInteger(parsed) || parsed < 0 || parsed > 65535) {
        throw new Error(`Invalid port: ${raw}`);
      }
      out.port = parsed;
      i++;
    } else if (a === '--open') {
      out.open = true;
    } else if (a === '--no-open') {
      out.open = false;
    } else if (a === '--print-url') {
      out.printUrl = true;
    } else {
      throw new Error(`Unknown option: ${a} (use --help for usage)`);
    }
  }
  return out;
}

const rawArgs = process.argv.slice(2);
const subcommand = rawArgs[0];

if (subcommand === 'mcp') {
  await runMcpCommand(rawArgs.slice(1));
} else if (subcommand === 'arena') {
  try {
    await runArenaCommand(rawArgs.slice(1));
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
} else if (subcommand === 'setup') {
  await runSetupCommand(rawArgs.slice(1));
} else {
  const parsed = parseWebArgs(rawArgs);
  if (parsed.help) {
    printHelp();
  } else if (parsed.version) {
    console.log(readVersion());
  } else {
    const dataDir = parsed.dataDir ?? resolveDefaultDataDir();
    const webRoot = resolveWebRoot({ explicit: parsed.webRoot, moduleDir });
    const initialWorkspaces = parsed.noWorkspace
      ? []
      : parsed.workspaces.length > 0
        ? parsed.workspaces
        : [process.cwd()];
    const hasNativePicker = detectNativeDirectoryPicker() !== null;

    const service = await startShift({
      dataDir,
      webRoot,
      port: parsed.port,
      initialWorkspaces,
      ...(hasNativePicker ? { selectDirectory: pickDirectoryNative } : {}),
      openDocument: async (targetPath: string) => {
        if (!openExternalNative(targetPath)) {
          throw new Error('当前环境不支持直接打开本地文档。');
        }
      },
    });

    if (parsed.printUrl) {
      console.log(service.launchUrl);
    } else {
      const version = readVersion();
      console.log(`Shift v${version} (Local Web UI)`);
      console.log(`  URL:       ${service.launchUrl}`);
      if (service.defaultWorkspace) {
        console.log(`  Workspace: ${service.defaultWorkspace}`);
      }
      console.log(`  Data dir:  ${dataDir}`);
      if (!webRoot) {
        console.log('  Warning:   Built UI (desktop/dist) not found. Run "npm run build:web" first.');
      }
      console.log('  Press Ctrl+C to stop.');
    }

    const shouldOpen = parsed.open ?? Boolean(process.stdout.isTTY && !parsed.printUrl);
    if (shouldOpen && webRoot) {
      openExternalNative(service.launchUrl);
    }

    const shutdown = async () => {
      await service.close();
      process.exit(0);
    };
    process.on('SIGINT', () => void shutdown());
    process.on('SIGTERM', () => void shutdown());
  }
}
