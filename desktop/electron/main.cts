import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  Menu,
  nativeImage,
  nativeTheme,
  net,
  Notification,
  safeStorage,
  screen,
  session,
  shell,
  Tray,
  type NativeImage,
  type OpenDialogOptions,
} from 'electron';
import * as fs from 'node:fs';
import * as path from 'node:path';

// ── 1. Pre-ready environment & profile isolation ────────────────────────────
// Must execute before requestSingleInstanceLock() and app.whenReady() so
// pre-existing app state remains untouched during local dev or isolated runs.
const customUserData = process.env.SHIFT_DESKTOP_USER_DATA?.trim();
if (customUserData) {
  const resolvedUserData = path.resolve(customUserData);
  fs.mkdirSync(resolvedUserData, { recursive: true });
  app.setPath('userData', resolvedUserData);
}

const customCacheDir = process.env.SHIFT_DESKTOP_CACHE_DIR?.trim();
if (customCacheDir) {
  const resolvedCache = path.resolve(customCacheDir);
  fs.mkdirSync(resolvedCache, { recursive: true });
  app.setPath('cache', resolvedCache);
}

if (process.platform === 'win32') {
  app.setAppUserModelId(process.env.SHIFT_APP_USER_MODEL_ID?.trim() || 'run.shift.desktop');
}

interface ShiftSecretsAdapter {
  encrypt(text: string): Buffer;
  decrypt(bytes: Buffer): string;
}

interface StartShiftOptions {
  marketFetch?: (url: string, options: { signal: AbortSignal; redirect: 'follow'; credentials: 'omit' }) => Promise<Response>;
  dataDir: string;
  webRoot: string;
  openDocument?: (path:string)=>Promise<void>;
  selectDirectory?: (purpose?: 'workspace'|'skill'|'profile') => Promise<string | null>;
  selectTranscript?: () => Promise<string | null>;
  secrets?: ShiftSecretsAdapter;
}

interface StartedShiftService {
  origin: string;
  configure(input: unknown): Promise<unknown>;
  isProviderGuide(address: string): boolean;
  launchUrl: string;
  close(): Promise<void> | void;
}

interface WindowState {
  width: number;
  height: number;
  x?: number;
  y?: number;
  isMaximized?: boolean;
  theme?: 'light' | 'dark';
}

const TITLEBAR_THEMES = {
  light: {
    color: '#F8FAFD',
    symbolColor: '#191C20',
    height: 36,
  },
  dark: {
    color: '#070708',
    symbolColor: '#FFFFFF',
    height: 36,
  },
} as const;

let mainWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let activeService: StartedShiftService | null = null;
let backendOrigin = '';
let isShuttingDown = false;

function assertNodeRuntime(): void {
  const major = Number.parseInt(process.versions.node.split('.')[0] ?? '0', 10);
  if (!Number.isFinite(major) || major < 24) {
    throw new Error(
      `Shift requires Electron with embedded Node >= 24 (detected Node ${process.versions.node}).`,
    );
  }
}

function resolveDataDir(): string {
  const envDataDir = process.env.SHIFT_DATA_DIR?.trim();
  if (envDataDir) {
    const resolved = path.resolve(envDataDir);
    fs.mkdirSync(resolved, { recursive: true });
    return resolved;
  }
  const defaultDir = path.join(app.getPath('userData'), 'data');
  fs.mkdirSync(defaultDir, { recursive: true });
  return defaultDir;
}

function resolveWebRoot(): string {
  const envWebRoot = process.env.SHIFT_WEB_ROOT?.trim();
  if (envWebRoot) {
    return path.resolve(envWebRoot);
  }
  return path.resolve(__dirname, '../dist');
}

function resolveBackendBundlePath(): string {
  const envBackend = process.env.SHIFT_BACKEND_ENTRY?.trim();
  if (envBackend) {
    return path.resolve(envBackend);
  }
  if (app.isPackaged) {
    return path.join(process.resourcesPath, 'backend', 'shift-service.cjs');
  }
  const candidates = [
    path.resolve(__dirname, '../../dist/shift-service.cjs'),
    path.resolve(process.cwd(), '../dist/shift-service.cjs'),
    path.resolve(process.cwd(), 'dist/shift-service.cjs'),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return candidates[0];
}

function loadStartShift(bundlePath: string): (opts: StartShiftOptions) => Promise<StartedShiftService> {
  if (!fs.existsSync(bundlePath)) {
    throw new Error(`Shift backend bundle not found at: ${bundlePath}`);
  }
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const loaded = require(bundlePath) as Record<string, unknown> | ((opts: StartShiftOptions) => Promise<StartedShiftService>);
  if (typeof loaded === 'function') {
    return loaded;
  }
  if (loaded && typeof loaded.startShift === 'function') {
    return loaded.startShift as (opts: StartShiftOptions) => Promise<StartedShiftService>;
  }
  const defaultExport = loaded?.default as Record<string, unknown> | ((opts: StartShiftOptions) => Promise<StartedShiftService>) | undefined;
  if (typeof defaultExport === 'function') {
    return defaultExport;
  }
  if (defaultExport && typeof defaultExport.startShift === 'function') {
    return defaultExport.startShift as (opts: StartShiftOptions) => Promise<StartedShiftService>;
  }
  throw new Error(`shift-service.cjs at ${bundlePath} does not export startShift()`);
}

function isBackendOriginUrl(rawUrl: string | undefined | null): boolean {
  if (!rawUrl || !backendOrigin) {
    return false;
  }
  try {
    const parsed = new URL(rawUrl);
    return (parsed.protocol === 'http:' || parsed.protocol === 'https:') && parsed.origin === backendOrigin;
  } catch {
    return false;
  }
}

function getWindowStatePath(): string {
  return path.join(app.getPath('userData'), 'desktop-window-state.json');
}

function readWindowState(): WindowState {
  const fallback: WindowState = {
    width: Number(process.env.SHIFT_WINDOW_WIDTH) || 1240,
    height: Number(process.env.SHIFT_WINDOW_HEIGHT) || 820,
    theme: nativeTheme.shouldUseDarkColors ? 'dark' : 'light',
  };
  try {
    const raw = fs.readFileSync(getWindowStatePath(), 'utf8');
    const parsed = JSON.parse(raw) as Partial<WindowState>;
    const width = typeof parsed.width === 'number' && parsed.width >= 760 ? parsed.width : fallback.width;
    const height = typeof parsed.height === 'number' && parsed.height >= 540 ? parsed.height : fallback.height;
    const state: WindowState = {
      width,
      height,
      isMaximized: Boolean(parsed.isMaximized),
      theme: parsed.theme ?? fallback.theme,
    };
    if (typeof parsed.x === 'number' && typeof parsed.y === 'number') {
      const visible = screen.getAllDisplays().some((display) => {
        const area = display.workArea;
        return (
          parsed.x! < area.x + area.width - 120 &&
          parsed.x! + width > area.x + 120 &&
          parsed.y! < area.y + area.height - 80 &&
          parsed.y! + 80 > area.y
        );
      });
      if (visible) {
        state.x = parsed.x;
        state.y = parsed.y;
      }
    }
    return state;
  } catch {
    return fallback;
  }
}

function writeWindowState(win: BrowserWindow, themeOverride?: 'light' | 'dark'): void {
  try {
    const prev = readWindowState();
    const isMaximized = win.isMaximized();
    const bounds = isMaximized ? win.getNormalBounds() : win.getBounds();
    const next: WindowState = {
      width: bounds.width,
      height: bounds.height,
      x: bounds.x,
      y: bounds.y,
      isMaximized,
      theme: themeOverride ?? prev.theme ?? 'dark',
    };
    fs.writeFileSync(getWindowStatePath(), JSON.stringify(next, null, 2), 'utf8');
  } catch {
    // Ignore non-critical window bounds write errors
  }
}

function configureSessionSecurity(): void {
  const allowedPermissions = new Set(['clipboard-read', 'clipboard-sanitized-write']);

  session.defaultSession.setPermissionRequestHandler((_webContents, permission, callback, details) => {
    const requestingUrl = details?.requestingUrl ?? '';
    if (allowedPermissions.has(permission) && isBackendOriginUrl(requestingUrl)) {
      callback(true);
      return;
    }
    callback(false);
  });

  session.defaultSession.setPermissionCheckHandler((_webContents, permission, requestingOrigin) => {
    if (allowedPermissions.has(permission) && isBackendOriginUrl(requestingOrigin)) {
      return true;
    }
    return false;
  });
}

function registerIpcHandlers(): void {
  ipcMain.handle('shift:set-theme', (event, requestedTheme: unknown) => {
    if (!isBackendOriginUrl(event.senderFrame?.url)) {
      return;
    }
    const theme: 'light' | 'dark' = requestedTheme === 'light' ? 'light' : 'dark';
    if (mainWindow && !mainWindow.isDestroyed()) {
      if (process.platform === 'win32') {
        try {
          mainWindow.setTitleBarOverlay(TITLEBAR_THEMES[theme]);
        } catch {
          // TitleBarOverlay unsupported in custom frame mode
        }
      }
      writeWindowState(mainWindow, theme);
    }
  });

  ipcMain.handle('shift:open-provider-guide', async (event, address: unknown): Promise<boolean> => {
    if (!isBackendOriginUrl(event.senderFrame?.url) || typeof address !== 'string' || !activeService?.isProviderGuide(address)) return false;
    await shell.openExternal(address);
    return true;
  });
  ipcMain.handle('shift:reveal-in-folder', async (event, targetPath: unknown): Promise<boolean> => {
    if (!isBackendOriginUrl(event.senderFrame?.url) || typeof targetPath !== 'string') {
      return false;
    }
    const trimmed = targetPath.trim();
    if (!trimmed) {
      return false;
    }
    try {
      const resolved = path.resolve(trimmed);
      const stat = await fs.promises.stat(resolved);
      if (stat.isDirectory()) {
        const err = await shell.openPath(resolved);
        return err === '';
      }
      shell.showItemInFolder(resolved);
      return true;
    } catch {
      return false;
    }
  });

  ipcMain.handle('shift:notify-attention', (event, payload: unknown): boolean => {
    if (!isBackendOriginUrl(event.senderFrame?.url) || !Notification.isSupported()) {
      return false;
    }
    if (mainWindow && !mainWindow.isDestroyed() && mainWindow.isFocused() && !mainWindow.isMinimized()) {
      return false;
    }
    const record = payload as Record<string, unknown> | null;
    const sessionId = typeof record?.sessionId === 'string' ? record.sessionId : '';
    const title = typeof record?.title === 'string' && record.title.trim() ? record.title.trim() : 'Shift';
    const body = typeof record?.body === 'string' ? record.body.trim() : '';
    if (!sessionId) {
      return false;
    }
    try {
      const notice = new Notification({
        title: title.slice(0, 80),
        body: body.slice(0, 200),
        silent: false,
      });
      notice.on('click', () => {
        focusMainWindow();
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('shift:activate-session', sessionId);
        }
      });
      notice.show();
      return true;
    } catch {
      return false;
    }
  });
}

function focusMainWindow(): void {
  if (!mainWindow || mainWindow.isDestroyed()) {
    return;
  }
  if (mainWindow.isMinimized()) {
    mainWindow.restore();
  }
  if (!mainWindow.isVisible()) {
    mainWindow.show();
  }
  mainWindow.focus();
}

function brandIcon(): NativeImage {
  const file = app.isPackaged ? path.join(process.resourcesPath, "brand", "shift.png") : path.join(__dirname, "../build/shift.png");
  return nativeImage.createFromPath(file);
}

function setupSystemTray(): void {
  if (process.env.SHIFT_DISABLE_TRAY === '1') {
    return;
  }
  try {
    tray = new Tray(brandIcon().resize({ width: 32, height: 32 }));
    tray.setToolTip('Shift');
    const contextMenu = Menu.buildFromTemplate([
      {
        label: '打开 Shift',
        click: () => focusMainWindow(),
      },
      { type: 'separator' },
      {
        label: '退出',
        click: () => app.quit(),
      },
    ]);
    tray.setContextMenu(contextMenu);
    tray.on('click', () => focusMainWindow());
  } catch {
    tray = null;
  }
}

function createMainWindow(launchUrl: string): BrowserWindow {
  const saved = readWindowState();
  const initialTheme = saved.theme === 'light' ? 'light' : 'dark';
  const isWin = process.platform === 'win32';

  const win = new BrowserWindow({
    width: saved.width,
    height: saved.height,
    ...(typeof saved.x === 'number' && typeof saved.y === 'number' ? { x: saved.x, y: saved.y } : {}),
    icon: brandIcon(),
    minWidth: 780,
    minHeight: 540,
    show: false,
    title: 'Shift',
    backgroundColor: initialTheme === 'dark' ? '#070708' : '#F8FAFD',
    ...(isWin
      ? {
          titleBarStyle: 'hidden',
          titleBarOverlay: TITLEBAR_THEMES[initialTheme],
        }
      : {}),
    webPreferences: {
      additionalArguments: [`--shift-theme=${initialTheme}`],
      preload: path.join(__dirname, 'preload.cjs'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: true,
      allowRunningInsecureContent: false,
      webviewTag: false,
      spellcheck: false,
    },
  });

  if (saved.isMaximized) {
    win.maximize();
  }

  // Strictly scope all navigation, redirects, popups, and webviews to backendOrigin
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));

  win.webContents.on('will-frame-navigate', (event) => {
    if (!event.isMainFrame && event.url !== backendOrigin + '/preview/frame') event.preventDefault();
  });

  win.webContents.on('will-navigate', (event, targetUrl) => {
    if (!isBackendOriginUrl(targetUrl)) {
      event.preventDefault();
    }
  });

  win.webContents.on('will-redirect', (event, targetUrl) => {
    if (!isBackendOriginUrl(targetUrl)) {
      event.preventDefault();
    }
  });

  win.webContents.on('will-attach-webview', (event) => {
    event.preventDefault();
  });

  let saveTimer: NodeJS.Timeout | null = null;
  const scheduleBoundsSave = () => {
    if (saveTimer) {
      clearTimeout(saveTimer);
    }
    saveTimer = setTimeout(() => {
      if (!win.isDestroyed()) {
        writeWindowState(win);
      }
    }, 250);
  };

  win.on('resize', scheduleBoundsSave);
  win.on('move', scheduleBoundsSave);
  win.on('close', () => {
    if (saveTimer) {
      clearTimeout(saveTimer);
    }
    writeWindowState(win);
  });

  win.once('ready-to-show', () => {
    if (!win.isDestroyed()) {
      win.show();
      if (process.env.SHIFT_OPEN_DEVTOOLS === '1') {
        win.webContents.openDevTools({ mode: 'detach' });
      }
    }
  });

  void win.loadURL(launchUrl);
  return win;
}

async function shutdownService(): Promise<void> {
  if (!activeService) {
    return;
  }
  const svc = activeService;
  activeService = null;
  try {
    await svc.close();
  } catch {
    // Ignore close errors during shutdown
  }
}

interface Setup { id: string; input?: unknown; error?: string }
const validSetupId = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
function readSetup(): Setup | undefined {
  if (!process.argv.includes('--connect-stdin')) return;
  const id = process.argv.find(a => a.startsWith('--setup-id='))?.slice(11);
  if (!id || !validSetupId.test(id)) throw new Error('配置请求需要有效的 --setup-id。');
  if (process.stdin.isTTY) {
    return { id, error: '无法读取配置。请通过标准输入管道传入 UTF-8 JSON。' };
  }
  const buffer = Buffer.alloc(16385);
  try {
    let offset = 0;
    let eagainRetries = 0;
    while (offset < buffer.length) {
      let n = 0;
      try {
        n = fs.readSync(0, buffer, offset, buffer.length - offset, null);
        eagainRetries = 0;
      } catch (err) {
        const code = (err as NodeJS.ErrnoException)?.code;
        if (code === 'EAGAIN' && eagainRetries < 200) {
          eagainRetries++;
          const wait = new Int32Array(new SharedArrayBuffer(4));
          Atomics.wait(wait, 0, 0, 5);
          continue;
        }
        throw err;
      }
      if (!n) break;
      offset += n;
    }
    if (!offset || offset === buffer.length) throw new Error();
    return { id, input: JSON.parse(buffer.toString('utf8', 0, offset)) };
  } catch {
    return { id, error: '无法读取配置。请通过标准输入传入 UTF-8 JSON。' };
  } finally {
    buffer.fill(0);
  }
}
async function applySetup(setup: Setup) {
  if (!validSetupId.test(setup.id)) return;
  const dir = path.join(resolveDataDir(), 'setup-results');
  fs.mkdirSync(dir, { recursive: true });
  const receipt = path.join(dir, setup.id + '.json');
  if (fs.existsSync(receipt)) return;
  let result: unknown;
  try {
    if (setup.error) throw new Error(setup.error);
    if (!activeService) throw new Error('Shift 服务尚未就绪。');
    const configured = await activeService.configure(setup.input);
    result = { ok: true, configured };
    mainWindow?.webContents.send('shift:connection-changed');
  } catch (error) {
    // Validation diagnostics may quote an unrecognised input. Only send known service errors to the caller.
    const e = error as { statusCode?: number; message?: string };
    result = { ok: false, error: setup.error || (e.statusCode && e.message) || '配置失败，请检查输入的连接类型、字段和模型。' };
  } finally { delete setup.input; }
  const stage = receipt + '.tmp';
  fs.writeFileSync(stage, JSON.stringify(result), { mode: 0o600 });
  fs.renameSync(stage, receipt);
}
const initialSetup = readSetup();
const pendingSetups: Setup[] = [];
if (initialSetup) pendingSetups.push(initialSetup);
let setupQueue = Promise.resolve();
function flushSetups() {
  if (!activeService) return setupQueue;
  for (const item of pendingSetups.splice(0)) setupQueue = setupQueue.then(() => applySetup(item)).catch(() => {});
  return setupQueue;
}
const allowMultiInstance = process.env.SHIFT_MULTI_INSTANCE === '1';
const hasSingleInstanceLock = allowMultiInstance || app.requestSingleInstanceLock(initialSetup ? { shiftSetup: initialSetup } : {});

if (!hasSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', (_event, _argv, _directory, extra) => {
    const setup = extra && typeof extra === 'object' && 'shiftSetup' in extra ? extra.shiftSetup as Setup : undefined;
    if (setup && validSetupId.test(setup.id)) {
      pendingSetups.push(setup);
      void flushSetups();
      return;
    }
    focusMainWindow();
  });

  app.whenReady().then(async () => {
    try {
      assertNodeRuntime();
      Menu.setApplicationMenu(null);

      const dataDir = resolveDataDir();
      const webRoot = resolveWebRoot();
      const backendPath = resolveBackendBundlePath();
      const startShift = loadStartShift(backendPath);

      const secrets: ShiftSecretsAdapter | undefined = safeStorage.isEncryptionAvailable()
        ? {
            encrypt(text: string): Buffer {
              return safeStorage.encryptString(text);
            },
            decrypt(bytes: Buffer): string {
              const buffer = Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes);
              return safeStorage.decryptString(buffer);
            },
          }
        : undefined;

      const selectDirectory = async (purpose:'workspace'|'skill'|'profile'='workspace'): Promise<string | null> => {
        const options: OpenDialogOptions = {
          title: purpose==='skill'?'选择技能或技能集合目录':purpose==='profile'?'选择账户配置目录':'选择或新建工作目录',
          buttonLabel: purpose==='workspace'?'关联目录':'选择目录',
          properties: purpose==='workspace'?['openDirectory', 'createDirectory', 'dontAddToRecent']:['openDirectory','dontAddToRecent'],
        };
        const result =
          mainWindow && !mainWindow.isDestroyed()
            ? await dialog.showOpenDialog(mainWindow, options)
            : await dialog.showOpenDialog(options);
        if (result.canceled || !result.filePaths[0]) {
          return null;
        }
        return path.resolve(result.filePaths[0]);
      };

      const selectTranscript = async (): Promise<string | null> => {
        const options: OpenDialogOptions = {
          title: '导入本地会话记录 (Codex / Claude JSONL)',
          buttonLabel: '导入记录',
          properties: ['openFile', 'dontAddToRecent'],
          filters: [
            { name: 'JSONL 会话记录', extensions: ['jsonl', 'json', 'log'] },
            { name: '所有文件', extensions: ['*'] },
          ],
        };
        const result =
          mainWindow && !mainWindow.isDestroyed()
            ? await dialog.showOpenDialog(mainWindow, options)
            : await dialog.showOpenDialog(options);
        if (result.canceled || !result.filePaths[0]) {
          return null;
        }
        return path.resolve(result.filePaths[0]);
      };

      const started = await startShift({
        dataDir,
        webRoot,
        selectDirectory,
        openDocument: async p => { const error=await shell.openPath(p); if (error) throw new Error(error); },
        selectTranscript,
        marketFetch: (url, options) => net.fetch(url, options),
        ...(secrets ? { secrets } : {}),
      });

      activeService = started;
      backendOrigin = new URL(started.origin).origin;
      await flushSetups();
      if (initialSetup && process.argv.includes('--setup-only')) {
        await shutdownService();
        app.quit();
        return;
      }

      configureSessionSecurity();
      registerIpcHandlers();
      mainWindow = createMainWindow(started.launchUrl);
      setupSystemTray();
    } catch (err) {
      const message = err instanceof Error ? err.stack || err.message : String(err);
      console.error('[Shift Desktop] Failed to start:', message);
      if (!process.env.SHIFT_HEADLESS) {
        dialog.showErrorBox('Shift 启动失败', message);
      }
      await shutdownService();
      app.exit(1);
    }
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
      app.quit();
    }
  });

  app.on('activate', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      focusMainWindow();
    }
  });

  app.on('before-quit', (event) => {
    if (tray) {
      tray.destroy();
      tray = null;
    }
    if (!isShuttingDown && activeService) {
      event.preventDefault();
      isShuttingDown = true;
      void shutdownService().finally(() => {
        app.quit();
      });
    }
  });
}
