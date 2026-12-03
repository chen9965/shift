import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  Menu,
  nativeImage,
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
  dataDir: string;
  webRoot: string;
  selectDirectory?: (purpose?: 'workspace'|'skill'|'profile') => Promise<string | null>;
  selectTranscript?: () => Promise<string | null>;
  secrets?: ShiftSecretsAdapter;
}

interface StartedShiftService {
  origin: string;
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
    color: '#0A0F15',
    symbolColor: '#EEF4F9',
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
    theme: 'dark',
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
      theme: parsed.theme === 'light' ? 'light' : 'dark',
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

function createTrayIcon(): NativeImage {
  const size = 16;
  const buf = Buffer.alloc(size * size * 4, 0);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = (y * size + x) * 4;
      const inOuter = x >= 1 && x <= 14 && y >= 1 && y <= 14;
      const inGlyph =
        (y >= 4 && y <= 5 && x >= 5 && x <= 11) ||
        (y >= 6 && y <= 7 && x >= 4 && x <= 6) ||
        (y >= 7 && y <= 8 && x >= 5 && x <= 10) ||
        (y >= 9 && y <= 10 && x >= 9 && x <= 11) ||
        (y >= 11 && y <= 12 && x >= 4 && x <= 10);

      if (inGlyph) {
        // BGRA sky/white crisp S mark
        buf[idx] = 249;
        buf[idx + 1] = 244;
        buf[idx + 2] = 238;
        buf[idx + 3] = 255;
      } else if (inOuter) {
        // BGRA deep slate #0F1722
        buf[idx] = 34;
        buf[idx + 1] = 23;
        buf[idx + 2] = 15;
        buf[idx + 3] = 255;
      }
    }
  }
  return nativeImage.createFromBitmap(buf, { width: size, height: size });
}

function setupSystemTray(): void {
  if (process.env.SHIFT_DISABLE_TRAY === '1') {
    return;
  }
  try {
    tray = new Tray(createTrayIcon());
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
    minWidth: 780,
    minHeight: 540,
    show: false,
    title: 'Shift',
    backgroundColor: initialTheme === 'dark' ? '#0A0F15' : '#F8FAFD',
    ...(isWin
      ? {
          titleBarStyle: 'hidden',
          titleBarOverlay: TITLEBAR_THEMES[initialTheme],
        }
      : {}),
    webPreferences: {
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

const allowMultiInstance = process.env.SHIFT_MULTI_INSTANCE === '1';
const hasSingleInstanceLock = allowMultiInstance ? true : app.requestSingleInstanceLock();

if (!hasSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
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
        selectTranscript,
        ...(secrets ? { secrets } : {}),
      });

      activeService = started;
      backendOrigin = new URL(started.origin).origin;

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
