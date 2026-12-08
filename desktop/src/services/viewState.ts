import { ShiftApiError, shiftApi } from '@/services/api';

function isSameSerialized(a: unknown, b: unknown): boolean {
  try {
    return JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
  } catch {
    return a === b;
  }
}

export class ViewStateSyncManager {
  private readonly revisions = new Map<string, number>();
  private readonly confirmedValues = new Map<string, unknown>();
  private readonly dirtyValues = new Map<string, unknown>();
  private readonly timers = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly chains = new Map<string, Promise<void>>();

  hasDirty(key: string): boolean {
    return this.dirtyValues.has(key);
  }

  peekCached<T>(key: string): T | null | undefined {
    if (this.dirtyValues.has(key)) {
      return (this.dirtyValues.get(key) as T | null) ?? null;
    }
    if (this.confirmedValues.has(key)) {
      return (this.confirmedValues.get(key) as T | null) ?? null;
    }
    return undefined;
  }

  async read<T>(key: string): Promise<T | null> {
    if (this.dirtyValues.has(key)) {
      return (this.dirtyValues.get(key) as T | null) ?? null;
    }
    const pendingChain = this.chains.get(key);
    if (pendingChain) {
      await pendingChain.catch(() => {});
      if (this.dirtyValues.has(key)) {
        return (this.dirtyValues.get(key) as T | null) ?? null;
      }
    }

    const record = await shiftApi.getViewState<T>(key);
    if (!this.revisions.has(key) || !this.dirtyValues.has(key)) {
      this.revisions.set(key, record.revision);
      this.confirmedValues.set(key, record.value);
    }
    if (this.dirtyValues.has(key)) {
      return (this.dirtyValues.get(key) as T | null) ?? null;
    }
    return record.value ?? null;
  }

  scheduleWrite<T>(key: string, value: T | null, delayMs = 180): void {
    if (!key) {
      return;
    }
    this.dirtyValues.set(key, value ?? null);
    const existingTimer = this.timers.get(key);
    if (existingTimer !== undefined) {
      clearTimeout(existingTimer);
      this.timers.delete(key);
    }

    if (delayMs <= 0) {
      void this.flushKey(key);
      return;
    }

    const timer = setTimeout(() => {
      this.timers.delete(key);
      void this.flushKey(key);
    }, delayMs);
    this.timers.set(key, timer);
  }

  flushKey(key: string): Promise<void> {
    const existingTimer = this.timers.get(key);
    if (existingTimer !== undefined) {
      clearTimeout(existingTimer);
      this.timers.delete(key);
    }

    if (!this.dirtyValues.has(key)) {
      return this.chains.get(key) ?? Promise.resolve();
    }

    const prev = this.chains.get(key) ?? Promise.resolve();
    const next = prev
      .catch(() => {})
      .then(async () => {
        while (this.dirtyValues.has(key)) {
          const desired = this.dirtyValues.get(key) ?? null;
          this.dirtyValues.delete(key);

          if (
            this.revisions.has(key) &&
            this.confirmedValues.has(key) &&
            isSameSerialized(this.confirmedValues.get(key), desired)
          ) {
            continue;
          }

          let expectedRevision = this.revisions.get(key);
          if (expectedRevision === undefined) {
            const existing = await shiftApi.getViewState(key);
            expectedRevision = existing.revision;
            this.revisions.set(key, existing.revision);
            this.confirmedValues.set(key, existing.value);
            if (isSameSerialized(existing.value, desired)) {
              continue;
            }
          }

          try {
            const saved = await shiftApi.setViewState(key, desired, expectedRevision);
            this.revisions.set(key, saved.revision);
            this.confirmedValues.set(key, saved.value);
          } catch (err) {
            if (
              err instanceof ShiftApiError &&
              (err.status === 409 || err.code === 'view_state_conflict')
            ) {
              // Conflict resolution: fetch latest server revision and keep current user's value
              const latest = await shiftApi.getViewState(key);
              this.revisions.set(key, latest.revision);
              this.confirmedValues.set(key, latest.value);

              const valueToPreserve = this.dirtyValues.has(key)
                ? (this.dirtyValues.get(key) ?? null)
                : desired;
              this.dirtyValues.delete(key);

              if (isSameSerialized(latest.value, valueToPreserve)) {
                continue;
              }
              const resolved = await shiftApi.setViewState(key, valueToPreserve, latest.revision);
              this.revisions.set(key, resolved.revision);
              this.confirmedValues.set(key, resolved.value);
            } else {
              if (!this.dirtyValues.has(key)) {
                this.dirtyValues.set(key, desired);
              }
              break;
            }
          }
        }
      });

    this.chains.set(key, next);
    return next;
  }

  flushAll(): Promise<void> {
    const keys = new Set<string>([...this.timers.keys(), ...this.dirtyValues.keys()]);
    const tasks: Promise<void>[] = [];
    for (const key of keys) {
      tasks.push(this.flushKey(key));
    }
    return Promise.all(tasks).then(() => {});
  }
}

export const viewStateSync = new ViewStateSyncManager();
