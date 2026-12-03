/// <reference types="vite/client" />

export interface ShiftNotificationPayload {
  sessionId: string;
  title: string;
  body: string;
}

export interface ShiftDesktopBridge {
  onConnectionsChanged?(listener: () => void): () => void;
  readonly platform: string;
  readonly initialTheme: 'light' | 'dark';
  setTheme(theme: 'light' | 'dark'): Promise<void>;
  revealInFolder(targetPath: string): Promise<boolean>;
  openExternal?(targetUrl: string): Promise<boolean>;
  notifyAttention(payload: ShiftNotificationPayload): Promise<boolean>;
  onActivateSession(listener: (sessionId: string) => void): () => void;
}

declare global {
  interface Window {
    shiftDesktop?: ShiftDesktopBridge;
  }
}

export {};
