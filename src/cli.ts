#!/usr/bin/env node
import { readFileSync } from 'node:fs';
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

const moduleDir = path.dirname(fileURLToPath(import.meta.url));

function readVersion(): string {
  try {
    const raw = readFileSync(path.resolve(moduleDir, '../package.json'), 'utf8');
    const parsed = JSON.parse(raw) as { version?: string };
    return parsed.version || '0.2.0';
  } catch {
    return '0.2.0';
  }
}

function printHelp(): void {
  console.log(`Shift v${readVersion()} — Cross-platform local web & orchestration service (macOS / Linux / Windows)

Usage:
  shift [options]

Options:
  -w, --workspace <dir>   Pre-grant a repository/workspace directory (repeatable; defaults to current directory)
      --no-workspace      Start without pre-granting the current directory
  -p, --port <number>     Bind loopback port on 127.0.0.1 (default: ephemeral)
      --data-dir <dir>    Override Shift data directory (default: OS app data dir or $SHIFT_DATA_DIR)
      --web-root <dir>    Override built UI directory (auto-detected from desktop/dist)
      --open              Open the local workspace URL in your default browser
      --no-open           Do not auto-open a browser
      --print-url         Print only the authenticated launch URL to stdout
  -v, --version           Print version and exit
  -h, --help              Show this help message

Notes:
  • Native subscriptions (Claude Code, Codex, OpenCode, Antigravity) and Ollama/LM Studio work out of the box.
  • In local web mode, API keys are read from environment variables (e.g. DEEPSEEK_API_KEY, OPENAI_API_KEY).
  • The desktop app adds OS encrypted credential storage (DPAPI / Keychain) and system tray notifications.`);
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

function parseArgs(argv: string[]): ParsedArgs {
  const out: ParsedArgs = {
    help: false,
    version: false,
    workspaces: [],
    noWorkspace: false,
    printUrl: false,
  };
  const take = (flag: string, i: number): string => {
    const value = argv[i + 1];
    if (!value || value.startsWith('-')) throw new Error(`Missing value for ${flag}`);
    return value;
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a === '-h' || a === '--help') {
      out.help = true;
    } else if (a === '-v' || a === '--version') {
      out.version = true;
    } else if (a === '--data-dir') {
      out.dataDir = path.resolve(take(a, i));
      i++;
    } else if (a === '--web-root') {
      out.webRoot = path.resolve(take(a, i));
      i++;
    } else if (a === '-w' || a === '--workspace') {
      out.workspaces.push(path.resolve(take(a, i)));
      i++;
    } else if (a === '--no-workspace') {
      out.noWorkspace = true;
    } else if (a === '-p' || a === '--port') {
      const raw = take(a, i);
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

const parsed = parseArgs(process.argv.slice(2));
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

  const stop = () => {
    void service.close().catch((e) => {
      console.error(e instanceof Error ? e.message : String(e));
      process.exitCode = 1;
    });
  };
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
}
