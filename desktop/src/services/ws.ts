import { ensureBootstrapped } from '@/services/api';
import type { ShiftEvent, TeamNotice } from '@/types/protocol';

export type WsConnectionState = 'connecting' | 'connected' | 'reconnecting' | 'closed';

type ActivityNotice = { kind: 'activity.changed' | 'activity.snapshot' | 'team.changed'; teamId?: string } | { kind:'team.notice'; seq:number; sessionId:string; data:TeamNotice };
export type SessionStreamOptions = ({ sessionId: string; onEvents: (events: ShiftEvent[]) => void }
  | { scope: 'activity'; onActivity: (notice: ActivityNotice) => void }) & {
  getLastSeq: () => number;
  onStateChange?: (state: WsConnectionState) => void;
}

export class SessionEventStream {
  private readonly scope: { sessionId: string } | { scope: 'activity' };
  private readonly getLastSeq: () => number;
  private readonly onEvents?: (events: ShiftEvent[]) => void;
  private readonly onActivity?: (notice: ActivityNotice) => void;
  private readonly onStateChange?: (state: WsConnectionState) => void;

  private socket: WebSocket | null = null;
  private disposed = false;
  private reconnectAttempts = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private highestPersistedSeq = 0;

  private queue: ShiftEvent[] = [];
  private rafId: number | null = null;
  private fallbackTimer: ReturnType<typeof setTimeout> | null = null;

  private readonly handleOnline = () => {
    if (!this.disposed && (!this.socket || this.socket.readyState === WebSocket.CLOSED)) {
      this.clearReconnectTimer();
      this.reconnectAttempts = 0;
      void this.connect();
    }
  };

  constructor(options: SessionStreamOptions) {
    this.scope = 'sessionId' in options ? { sessionId: options.sessionId } : { scope: options.scope };
    this.getLastSeq = options.getLastSeq;
    this.highestPersistedSeq = this.readNormalizedCallerSeq();
    if ('sessionId' in options) this.onEvents = options.onEvents;
    else this.onActivity = options.onActivity;
    this.onStateChange = options.onStateChange;

    if (typeof window !== 'undefined') {
      window.addEventListener('online', this.handleOnline);
    }
    void this.connect();
  }

  private readNormalizedCallerSeq(): number {
    const raw = this.getLastSeq();
    return typeof raw === 'number' && Number.isFinite(raw) && raw >= 0
      ? Math.floor(raw)
      : 0;
  }

  private getPersistedLastSeq(): number {
    return Math.max(this.highestPersistedSeq, this.readNormalizedCallerSeq());
  }

  private buildWsUrl(): string {
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const after = this.getPersistedLastSeq();
    const params = new URLSearchParams({
      ...this.scope,
      after: String(after),
    });
    return `${protocol}//${window.location.host}/ws?${params.toString()}`;
  }

  private async connect(): Promise<void> {
    if (this.disposed) {
      return;
    }

    this.onStateChange?.(this.reconnectAttempts > 0 ? 'reconnecting' : 'connecting');

    try {
      await ensureBootstrapped();
    } catch {
      this.scheduleReconnect();
      return;
    }

    if (this.disposed) {
      return;
    }

    let ws: WebSocket;
    try {
      ws = new WebSocket(this.buildWsUrl());
    } catch {
      this.scheduleReconnect();
      return;
    }

    this.socket = ws;

    ws.onopen = () => {
      if (this.disposed || this.socket !== ws) {
        ws.close();
        return;
      }
      this.reconnectAttempts = 0;
      this.onStateChange?.('connected');
    };

    ws.onmessage = (messageEvent) => {
      if (this.disposed || this.socket !== ws) {
        return;
      }
      if (typeof messageEvent.data !== 'string') {
        return;
      }
      try {
        const decoded = JSON.parse(messageEvent.data);
        if (this.onActivity) {
          if (decoded?.kind === 'team.notice' && typeof decoded.sessionId === 'string' && decoded.data?.runId)
            this.onActivity({kind:'team.notice', seq:decoded.seq, sessionId:decoded.sessionId, data:decoded.data});
          else if (decoded && ['activity.changed','activity.snapshot','team.changed'].includes(decoded.kind))
            this.onActivity({ kind: decoded.kind, ...(typeof decoded.teamId === 'string' ? { teamId: decoded.teamId } : {}) });
          return;
        }
        const parsed = decoded as ShiftEvent;
        if (parsed && typeof parsed.kind === 'string') {
          if (typeof parsed.seq === 'number' && Number.isFinite(parsed.seq)) {
            if (parsed.seq >= 0) {
              const persistedSeq = Math.floor(parsed.seq);
              if (persistedSeq > this.highestPersistedSeq) {
                this.highestPersistedSeq = persistedSeq;
              }
            }
            this.enqueueEvent(parsed);
          } else if (parsed.kind === 'goal.changed') {
            this.enqueueEvent({
              seq: -1,
              sessionId: parsed.sessionId ?? '',
              turnId: parsed.turnId ?? null,
              kind: 'goal.changed',
              at: typeof parsed.at === 'number' ? parsed.at : Date.now(),
              data: (parsed.data as Record<string, unknown>) ?? {},
            });
          }
        }
      } catch {
        // Ignore malformed frame
      }
    };

    ws.onerror = () => {
      // Handled in onclose to avoid duplicate reconnect scheduling
    };

    ws.onclose = (closeEvent) => {
      if (this.socket === ws) {
        this.socket = null;
      }
      this.flushQueueNow();
      if (closeEvent.code === 1000 && closeEvent.reason === 'deleted') {
        this.disposed = true;
        this.clearReconnectTimer();
        if (typeof window !== 'undefined') {
          window.removeEventListener('online', this.handleOnline);
        }
        this.onStateChange?.('closed');
        return;
      }
      if (!this.disposed) {
        this.scheduleReconnect();
      }
    };
  }

  private enqueueEvent(event: ShiftEvent): void {
    this.queue.push(event);

    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
      if (this.fallbackTimer === null) {
        this.fallbackTimer = setTimeout(() => {
          this.fallbackTimer = null;
          this.flushQueueNow();
        }, 24);
      }
      return;
    }

    if (typeof window !== 'undefined') {
      if (this.rafId === null) {
        this.rafId = window.requestAnimationFrame(() => {
          this.rafId = null;
          this.flushQueueNow();
        });
        if (this.fallbackTimer === null) {
          this.fallbackTimer = setTimeout(() => {
            this.fallbackTimer = null;
            this.flushQueueNow();
          }, 48);
        }
      }
    } else if (this.fallbackTimer === null) {
      this.fallbackTimer = setTimeout(() => {
        this.fallbackTimer = null;
        this.flushQueueNow();
      }, 16);
    }
  }

  private flushQueueNow(): void {
    if (this.rafId !== null && typeof window !== 'undefined') {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    if (this.fallbackTimer !== null) {
      clearTimeout(this.fallbackTimer);
      this.fallbackTimer = null;
    }
    if (this.queue.length === 0) {
      return;
    }
    const batch = this.queue;
    this.queue = [];
    this.onEvents?.(batch);
  }

  private scheduleReconnect(): void {
    if (this.disposed || this.reconnectTimer !== null) {
      return;
    }
    this.reconnectAttempts += 1;
    this.onStateChange?.('reconnecting');
    const expDelay = Math.min(4500, 350 * Math.pow(1.75, Math.min(this.reconnectAttempts - 1, 6)));
    const jitter = Math.round(Math.random() * 180);
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      void this.connect();
    }, expDelay + jitter);
  }

  private clearReconnectTimer(): void {
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.clearReconnectTimer();
    this.flushQueueNow();

    if (typeof window !== 'undefined') {
      window.removeEventListener('online', this.handleOnline);
    }

    if (this.socket) {
      const ws = this.socket;
      this.socket = null;
      ws.onopen = null;
      ws.onmessage = null;
      ws.onerror = null;
      ws.onclose = null;
      try {
        ws.close(1000, 'Session switched');
      } catch {
        // Ignore close error
      }
    }
    this.onStateChange?.('closed');
  }
}
