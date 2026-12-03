import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron';

export interface ShiftNotificationPayload {
  sessionId: string;
  title: string;
  body: string;
}

export interface ShiftDesktopBridge {
  readonly platform: string;
  readonly initialTheme: 'light' | 'dark';
  openExternal(address: string): Promise<boolean>;
  setTheme(theme: 'light' | 'dark'): Promise<void>;
  revealInFolder(targetPath: string): Promise<boolean>;
  notifyAttention(payload: ShiftNotificationPayload): Promise<boolean>;
  onActivateSession(listener: (sessionId: string) => void): () => void;
  onConnectionsChanged(listener: () => void): () => void;
}

const platform = typeof process !== 'undefined' && typeof process.platform === 'string'
  ? process.platform
  : 'win32';

const bridge: ShiftDesktopBridge = {
  platform,
  initialTheme: process.argv.includes('--shift-theme=dark') ? 'dark' : 'light',
  onConnectionsChanged(listener) {
    const handler = () => listener();
    ipcRenderer.on('shift:connection-changed', handler);
    return () => { ipcRenderer.removeListener('shift:connection-changed', handler); };
  },
  openExternal: (address) => ipcRenderer.invoke('shift:open-provider-guide', address),

  setTheme(theme: 'light' | 'dark'): Promise<void> {
    const normalized = theme === 'dark' ? 'dark' : 'light';
    return ipcRenderer.invoke('shift:set-theme', normalized);
  },

  revealInFolder(targetPath: string): Promise<boolean> {
    if (typeof targetPath !== 'string' || targetPath.trim().length === 0) {
      return Promise.resolve(false);
    }
    return ipcRenderer.invoke('shift:reveal-in-folder', targetPath);
  },

  notifyAttention(payload: ShiftNotificationPayload): Promise<boolean> {
    if (!payload || typeof payload.sessionId !== 'string') {
      return Promise.resolve(false);
    }
    return ipcRenderer.invoke('shift:notify-attention', {
      sessionId: String(payload.sessionId),
      title: String(payload.title ?? 'Shift'),
      body: String(payload.body ?? ''),
    });
  },

  onActivateSession(listener: (sessionId: string) => void): () => void {
    const handler = (_event: IpcRendererEvent, sessionId: unknown) => {
      if (typeof sessionId === 'string' && sessionId.length > 0) {
        listener(sessionId);
      }
    };
    ipcRenderer.on('shift:activate-session', handler);
    return () => {
      ipcRenderer.removeListener('shift:activate-session', handler);
    };
  },
};

contextBridge.exposeInMainWorld('shiftDesktop', Object.freeze(bridge));
