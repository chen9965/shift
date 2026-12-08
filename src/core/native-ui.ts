import { execFile, spawn } from 'node:child_process';
import { accessSync, constants, existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export type DirectoryPickerPurpose = 'workspace' | 'skill' | 'profile';

export function resolveDefaultDataDir(opts: {
  platform?: NodeJS.Platform;
  env?: NodeJS.ProcessEnv;
  homeDir?: string;
} = {}): string {
  const platform = opts.platform ?? process.platform;
  const env = opts.env ?? process.env;
  const home = opts.homeDir ?? (env.USERPROFILE || env.HOME || os.homedir());
  const explicit = env.SHIFT_DATA_DIR?.trim();
  if (explicit) return path.resolve(explicit);

  if (platform === 'darwin') {
    return path.posix.join(home, 'Library', 'Application Support', 'Shift', 'data');
  }
  if (platform === 'win32') {
    const appData = env.APPDATA || path.win32.join(home, 'AppData', 'Roaming');
    return path.win32.join(appData, 'Shift', 'data');
  }
  const xdg = env.XDG_DATA_HOME?.trim() || path.posix.join(home, '.local', 'share');
  return path.posix.join(xdg, 'shift', 'data');
}

export function resolveWebRoot(opts: {
  explicit?: string;
  env?: NodeJS.ProcessEnv;
  moduleDir: string;
  cwd?: string;
}): string | undefined {
  const env = opts.env ?? process.env;
  if (opts.explicit) return path.resolve(opts.explicit);
  const envWebRoot = env.SHIFT_WEB_ROOT?.trim();
  if (envWebRoot) return path.resolve(envWebRoot);

  const candidates = [
    path.resolve(opts.moduleDir, '../desktop/dist'),
    path.resolve(opts.moduleDir, 'web-dist'),
    path.resolve(opts.cwd ?? process.cwd(), 'desktop/dist'),
  ];
  for (const candidate of candidates) {
    if (existsSync(path.join(candidate, 'index.html'))) {
      return candidate;
    }
  }
  return undefined;
}

function findExecutableOnPath(name: string, env: NodeJS.ProcessEnv = process.env): string | undefined {
  const dirs = (env.PATH || '').split(path.delimiter).filter(Boolean);
  for (const dir of dirs) {
    const full = path.join(dir, name);
    try {
      accessSync(full, process.platform === 'win32' ? constants.F_OK : constants.X_OK);
      return full;
    } catch {
      // keep scanning
    }
  }
  return undefined;
}

export function detectNativeDirectoryPicker(
  platform: NodeJS.Platform = process.platform,
  env: NodeJS.ProcessEnv = process.env,
): 'osascript' | 'powershell' | 'zenity' | 'kdialog' | null {
  if (platform === 'darwin') return 'osascript';
  if (platform === 'win32') return 'powershell';
  if (!env.DISPLAY && !env.WAYLAND_DISPLAY) return null;
  if (findExecutableOnPath('zenity', env)) return 'zenity';
  if (findExecutableOnPath('kdialog', env)) return 'kdialog';
  return null;
}

function pickerTitle(purpose: DirectoryPickerPurpose): string {
  if (purpose === 'skill') return 'Select a skill folder';
  if (purpose === 'profile') return 'Select an account profile folder';
  return 'Select a workspace folder';
}

export async function pickDirectoryNative(
  purpose: DirectoryPickerPurpose = 'workspace',
): Promise<string | null> {
  const backend = detectNativeDirectoryPicker();
  if (!backend) return null;
  const title = pickerTitle(purpose);

  try {
    if (backend === 'osascript') {
      const { stdout } = await execFileAsync(
        'osascript',
        ['-e', `POSIX path of (choose folder with prompt "${title}")`],
        { timeout: 120_000 },
      );
      const picked = stdout.trim();
      return picked ? path.resolve(picked) : null;
    }
    if (backend === 'zenity') {
      const { stdout } = await execFileAsync(
        'zenity',
        ['--file-selection', '--directory', `--title=${title}`],
        { timeout: 120_000 },
      );
      const picked = stdout.trim();
      return picked ? path.resolve(picked) : null;
    }
    if (backend === 'kdialog') {
      const { stdout } = await execFileAsync(
        'kdialog',
        ['--getexistingdirectory', process.cwd(), '--title', title],
        { timeout: 120_000 },
      );
      const picked = stdout.trim();
      return picked ? path.resolve(picked) : null;
    }
    const script = [
      'Add-Type -AssemblyName System.Windows.Forms',
      '$d = New-Object System.Windows.Forms.FolderBrowserDialog',
      `$d.Description = '${title}'`,
      '$d.UseDescriptionForTitle = $true',
      'if ($d.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) { [Console]::Out.Write($d.SelectedPath) }',
    ].join('; ');
    const { stdout } = await execFileAsync(
      'powershell.exe',
      ['-NoProfile', '-STA', '-Command', script],
      { timeout: 120_000 },
    );
    const picked = stdout.trim();
    return picked ? path.resolve(picked) : null;
  } catch (err) {
    const code = (err as { code?: number | string } | null)?.code;
    const stderr = String((err as { stderr?: string } | null)?.stderr ?? '');
    if (code === 1 || code === '1' || stderr.includes('-128') || /cancel/i.test(stderr)) {
      return null;
    }
    throw err;
  }
}

export function openExternalNative(target: string): boolean {
  const platform = process.platform;
  try {
    if (platform === 'darwin') {
      const child = spawn('open', [target], { detached: true, stdio: 'ignore' });
      child.on('error', () => {});
      child.unref();
      return true;
    }
    if (platform === 'win32') {
      const child = spawn('cmd.exe', ['/c', 'start', '', target], {
        detached: true,
        stdio: 'ignore',
        windowsHide: true,
      });
      child.on('error', () => {});
      child.unref();
      return true;
    }
    if (!process.env.DISPLAY && !process.env.WAYLAND_DISPLAY) {
      return false;
    }
    const child = spawn('xdg-open', [target], { detached: true, stdio: 'ignore' });
    child.on('error', () => {});
    child.unref();
    return true;
  } catch {
    return false;
  }
}
