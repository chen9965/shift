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
  const raw = readFileSync(path.join(packageRoot, 'package.json'), 'utf8');
  const parsed = JSON.parse(raw) as { version?: unknown };
  if (typeof parsed.version !== 'string' || !parsed.version.trim()) {
    throw new Error('Shift package.json is missing a version.');
  }
  return parsed.version;
}

function printHelp(): void {
  console.log(`Shift v${readVersion()} — Parallel agent harness (MCP + Skills + Local Web UI)

Usage:
  shift [options]                       Start the local Web UI
  shift mcp [options]                   Start stdio MCP server for Claude Code / Codex / Cursor / OpenCode / Antigravity
  shift connections [--data-dir <dir>] [--json]
                                       List local Arena and MCP accounts without sending a model request
  shift arena "<goal>" [options]        Run Shift parallel isolated-worktree Arena from CLI
  shift arena --resume <runId> [--data-dir <dir>] [--json]
                                       Continue a paused Fast or Full run with its original settings
  shift setup                           Detect local clients and show their MCP setup
  shift setup --mcp-json [--data-dir <dir>]
                                       Print local mcpServers JSON without modifying any client
  shift setup --install-skills [--target <dir>]
                                       Install bundled skills, keeping existing skill folders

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
      --tier <fast|full|adaptive>  Fast by default. Adaptive compares two candidates and can add a repair.
      --connection <id>   Connection ID or unique label (required when multiple accounts have no saved default)
      --model <id>        Model ID override (e.g. deepseek-chat, qwen3-coder)
      --worker-model <id> Model for candidates and independent checks (final review uses the main model)
      --worker-connection <id>  Optional worker account, defaults to the main connection
      --task-skill <id>   Use an installed skill for candidates only, for this run
      --read-only         Run analysis only without writing files
      --json              Print structured JSON output for arena or connections

General:
  -v, --version           Print version and exit
  -h, --help              Show this help message

Connect an existing agent using this installation:
  shift setup --mcp-json`);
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

async function runConnectionsCommand(argv: string[]) {
  let dataDir = path.join(resolveDefaultDataDir(), 'mcp-runtime');
  let json = false;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (arg === '-h' || arg === '--help') return printHelp();
    if (arg === '--json') json = true;
    else if (arg === '--data-dir') {
      dataDir = path.resolve(takeFlagValue(argv, arg, i));
      i++;
    }
    else throw new Error('Unknown option for connections: ' + arg);
  }
  const result = await HeadlessShift.inspectConnections({ dataDir });
  if (json) return console.log(JSON.stringify(result, null, 2));
  for (const c of result.connections) {
    const status = !c.available ? 'unavailable' : c.id === result.recommended?.connectionId ? 'default' : 'available';
    const model = status === 'default' ? result.recommended!.model : c.model;
    console.log([status, c.id, c.label, model].join('\t'));
  }
  if (!result.recommended) console.log('No default selected. Use --connection <id> and --model <id> for the next run.');
}

async function runArenaCommand(argv: string[]): Promise<void> {
  let dataDir: string | undefined;
  let workspace: string | null = process.cwd();
  let tier: 'fast' | 'full' | 'adaptive' = 'fast';
  let connectionId: string | undefined;
  let model: string | undefined;
  let workerModel: string | undefined;
  let workerConnectionId: string | undefined;
  let taskSkillId: string | undefined;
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
      if (val !== 'fast' && val !== 'full' && val !== 'adaptive') throw new Error(`Invalid --tier: ${val} (use fast, full or adaptive)`);
      tier = val;
      i++;
    } else if (a === '--connection') {
      connectionId = takeFlagValue(argv, a, i);
      i++;
    } else if (a === '--model') {
      model = takeFlagValue(argv, a, i);
      i++;
    } else if (a === '--worker-model') {
      workerModel = takeFlagValue(argv, a, i++).trim();
      if (!workerModel) throw new Error('Missing value for --worker-model');
    } else if (a === '--worker-connection') {
      workerConnectionId = takeFlagValue(argv, a, i++).trim();
      if (!workerConnectionId) throw new Error('Missing value for --worker-connection');
    } else if (a === '--task-skill') {
      taskSkillId = takeFlagValue(argv, a, i++).trim();
      if (!taskSkillId) throw new Error('Missing value for --task-skill');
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
    throw new Error('Missing goal. Usage: shift arena "<goal>" [--tier fast|full|adaptive] [-w <dir>]');
  }

  const effectiveDataDir = dataDir ?? path.join(resolveDefaultDataDir(), 'mcp-runtime');
  if (resumeId && !existsSync(path.join(effectiveDataDir, 'shift.sqlite')))
    throw new Error('No saved runs in this data directory. Use the original --data-dir.');
  const runtime = await HeadlessShift.open({ dataDir: effectiveDataDir, ...(resumeId ? { env: {} } : {}) });
  try {
    const result = resumeId ? await runtime.resumeArena(resumeId) : await runtime.runParallel({
      goal,
      workspacePath: workspace,
      preset: tier === 'full' ? 'arena' : tier === 'adaptive' ? 'arena-adaptive' : 'arena-fast',
      connectionId,
      model,
      workerModel,
      workerConnectionId,
      taskSkillId,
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
  let mcpJson = false;
  let dataDir: string | undefined;
  let customTarget: string | undefined;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a === '-h' || a === '--help') {
      printHelp();
      return;
    } else if (a === '--mcp-json') {
      mcpJson = true;
    } else if (a === '--data-dir') {
      dataDir = path.resolve(takeFlagValue(argv, a, i++));
    } else if (a === '--install-skills') {
      installSkills = true;
    } else if (a === '--target') {
      customTarget = path.resolve(takeFlagValue(argv, a, i));
      i++;
    } else {
      throw new Error(`Unknown option for setup: ${a}`);
    }
  }

  if (mcpJson && installSkills) throw new Error('Use --mcp-json and --install-skills separately.');
  if (customTarget && !installSkills) throw new Error('--target requires --install-skills.');

  // Use this installation, including local previews. Do not silently fetch a
  // different version via npx or let the MCP host's cwd become a workspace.
  const server = {
    command: process.execPath,
    args: [fileURLToPath(import.meta.url), 'mcp', '--no-workspace', ...(dataDir ? ['--data-dir', dataDir] : [])],
  };
  const config = JSON.stringify({ mcpServers: { shift: server } }, null, 2);
  if (mcpJson) {
    console.log(config);
    return;
  }

  const home = os.homedir();
  const clients = [
    { name: 'Claude Code', dir: path.join(home, '.claude') },
    { name: 'Codex', dir: path.join(home, '.codex') },
    { name: 'Cursor', dir: path.join(home, '.cursor') },
    { name: 'OpenCode', dir: path.join(home, '.config', 'opencode') },
    { name: 'Antigravity', dir: path.join(home, '.gemini', 'antigravity') },
  ].filter(item => existsSync(item.dir));

  console.log(`Shift v${readVersion()} — Skills and MCP\n`);
  if (clients.length) console.log('Detected client folders: ' + clients.map(c => c.name).join(', '));
  console.log('Repository skills: npx skills add chen9965/shift');
  console.log('Bundled skills: shift setup --install-skills');
  console.log('\nMCP clients using mcpServers: merge the shift entry, keeping your other entries.');
  console.log('For other clients, use the command and args below as a stdio server.');
  console.log('Keep this installation in place. Temporary npx paths can disappear.');
  console.log('Specify a workspace when calling a tool that needs files. No client configuration has been changed.');
  console.log(config);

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
      await mkdir(rootDir, { recursive: true });
      for (const skillName of skillNames) {
        const dest = path.join(rootDir, skillName);
        // Reserve the directory before copying. Existing folders, files and
        // links may belong to the user, even when their names match ours.
        try {
          await mkdir(dest);
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
          console.log(`  Kept existing: ${dest}`);
          continue;
        }
        const source = path.join(skillsRoot, skillName);
        for (const entry of readdirSync(source)) {
          await cp(path.join(source, entry), path.join(dest, entry), {
            recursive: true, force: false, errorOnExist: true,
          });
        }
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
} else if (subcommand === 'arena' || subcommand === 'connections') {
  try {
    if (subcommand === 'connections') await runConnectionsCommand(rawArgs.slice(1));
    else await runArenaCommand(rawArgs.slice(1));
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
} else if (subcommand === 'setup') {
  try {
    await runSetupCommand(rawArgs.slice(1));
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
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
