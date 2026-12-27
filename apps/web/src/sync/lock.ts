import type { SyncLock } from '@kartei/sync-client';

const LOCK_NAME = 'kartei-sync';
const LEASE_KEY = 'kartei-sync-lease';
const LEASE_MS = 60_000;
const RENEW_MS = 20_000;

interface LockManagerLike {
  request<T>(
    name: string,
    options: { ifAvailable: boolean },
    callback: (lock: unknown) => Promise<T>,
  ): Promise<T>;
}

export interface LockEnv {
  locks?: LockManagerLike | undefined;
  storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | undefined;
  now?: () => number;
  tabId?: string;
}

/**
 * One sync cycle at a time across tabs (ADR 0017 section 12): Web Locks with `ifAvailable`, else
 * a lease in `localStorage` (tab id and expiry, renewed while the cycle runs). A held lock
 * means skip, not wait.
 */
export function createSyncLock(env: LockEnv = {}): SyncLock {
  const locks =
    'locks' in env ? env.locks : (globalThis.navigator as { locks?: LockManagerLike }).locks;
  if (locks) {
    const withWebLock: SyncLock = <T>(fn: () => Promise<T>) =>
      locks.request<T | 'busy'>(LOCK_NAME, { ifAvailable: true }, (lock) =>
        lock === null ? Promise.resolve('busy' as const) : fn(),
      );
    return withWebLock;
  }
  const storage = 'storage' in env ? env.storage : safeStorage();
  const now = env.now ?? Date.now;
  const tab = env.tabId ?? Math.random().toString(36).slice(2);
  const read = (): { tab: string; until: number } | null => {
    try {
      const raw = storage?.getItem(LEASE_KEY);
      if (!raw) return null;
      const v = JSON.parse(raw) as { tab?: unknown; until?: unknown };
      return typeof v.tab === 'string' && typeof v.until === 'number'
        ? { tab: v.tab, until: v.until }
        : null;
    } catch {
      return null; // a damaged lease counts as free
    }
  };
  /** False if the storage refuses (full, private mode); syncing matters more than the lease. */
  const write = (): boolean => {
    try {
      storage?.setItem(LEASE_KEY, JSON.stringify({ tab, until: now() + LEASE_MS }));
      return true;
    } catch {
      return false;
    }
  };
  return async (fn) => {
    // Without any storage there is nothing to coordinate with: the engine alone serializes.
    if (!storage) return fn();
    const held = read();
    if (held && held.tab !== tab && held.until > now()) return 'busy';
    if (!write()) return fn();
    const renew = globalThis.setInterval(write, RENEW_MS);
    try {
      return await fn();
    } finally {
      globalThis.clearInterval(renew);
      if (read()?.tab === tab) storage.removeItem(LEASE_KEY);
    }
  };
}

function safeStorage(): Storage | undefined {
  try {
    return globalThis.localStorage;
  } catch {
    return undefined;
  }
}
