import type { Timers } from './timers.js';
import { defaultTimers } from './timers.js';

export type SyncReason = 'start' | 'session' | 'interval' | 'visible' | 'online' | 'manual';

export const SYNC_INTERVAL_MS = 5 * 60_000;

export interface SyncTriggerDeps {
  /** Usually `engine.request`. */
  request: (reason: SyncReason) => void;
  timers?: Timers;
  intervalMs?: number;
  /** Interval ticks only count while this returns true (for example `navigator.onLine`). */
  isOnline?: () => boolean;
  /** Interval ticks only count while this returns true (visible tab). */
  isVisible?: () => boolean;
}

/**
 * Trigger scheduler without DOM dependencies (ADR 0017 section 12). The host wires its events
 * to the methods: app start, end of a learning session, `visibilitychange`, `online`.
 */
export interface SyncTriggers {
  start(): void;
  sessionEnded(): void;
  becameVisible(): void;
  cameOnline(): void;
  stop(): void;
}

export function createSyncTriggers(deps: SyncTriggerDeps): SyncTriggers {
  const timers = deps.timers ?? defaultTimers;
  const intervalMs = deps.intervalMs ?? SYNC_INTERVAL_MS;
  let handle: unknown;
  let running = false;
  return {
    start() {
      if (running) return;
      running = true;
      deps.request('start');
      handle = timers.setInterval(() => {
        if ((deps.isOnline?.() ?? true) && (deps.isVisible?.() ?? true)) deps.request('interval');
      }, intervalMs);
    },
    sessionEnded: () => deps.request('session'),
    becameVisible: () => deps.request('visible'),
    cameOnline: () => deps.request('online'),
    stop() {
      if (!running) return;
      running = false;
      timers.clearInterval(handle);
    },
  };
}
