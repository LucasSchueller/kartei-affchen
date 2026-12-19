/** Injectable timers, so tests and non-DOM hosts control time. */
export interface Timers {
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
  setInterval(fn: () => void, ms: number): unknown;
  clearInterval(handle: unknown): void;
}

// The package is built without DOM or Node typings, hence the structural view of the global.
const g = globalThis as unknown as Timers;

export const defaultTimers: Timers = {
  setTimeout: (fn, ms) => g.setTimeout(fn, ms),
  clearTimeout: (h) => g.clearTimeout(h),
  setInterval: (fn, ms) => g.setInterval(fn, ms),
  clearInterval: (h) => g.clearInterval(h),
};

/** Runs `fn`; `'busy'` means another holder (tab) has the lock and the run is skipped. */
export type SyncLock = <T>(fn: () => Promise<T>) => Promise<T | 'busy'>;

/** No cross-tab exclusion (the engine itself still runs one cycle at a time). */
export const noLock: SyncLock = (fn) => fn();
