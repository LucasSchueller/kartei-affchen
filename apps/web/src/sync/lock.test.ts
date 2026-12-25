import { describe, expect, it } from 'vitest';
import { createSyncLock } from './lock';

function memoryStorage() {
  const m = new Map<string, string>();
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
  };
}

describe('sync lock (ADR 0017 section 12)', () => {
  it('uses Web Locks with ifAvailable and skips when the lock is held', async () => {
    let seen: { ifAvailable: boolean } | undefined;
    const lock = createSyncLock({
      locks: {
        request: (_n, o, cb) => {
          seen = o;
          return cb(null);
        },
      },
    });
    expect(await lock(() => Promise.resolve('ran'))).toBe('busy');
    expect(seen).toEqual({ ifAvailable: true });
    const free = createSyncLock({ locks: { request: (_n, _o, cb) => cb({}) } });
    expect(await free(() => Promise.resolve('ran'))).toBe('ran');
  });

  it('falls back to a lease: a second tab skips while the first runs', async () => {
    const storage = memoryStorage();
    const a = createSyncLock({ locks: undefined, storage, tabId: 'a' });
    const b = createSyncLock({ locks: undefined, storage, tabId: 'b' });
    let inner: string | undefined;
    const result = await a(async () => {
      inner = await b(() => Promise.resolve('ran'));
      return 'a';
    });
    expect(result).toBe('a');
    expect(inner).toBe('busy');
    // released afterwards
    expect(await b(() => Promise.resolve('ran'))).toBe('ran');
  });

  it('takes over an expired lease', async () => {
    const storage = memoryStorage();
    storage.setItem('kartei-sync-lease', JSON.stringify({ tab: 'dead', until: 1000 }));
    const b = createSyncLock({ locks: undefined, storage, tabId: 'b', now: () => 2000 });
    expect(await b(() => Promise.resolve('ran'))).toBe('ran');
  });

  it('still syncs when the storage refuses to write (full, private mode)', async () => {
    const storage = {
      ...memoryStorage(),
      setItem: () => {
        throw new DOMException('full', 'QuotaExceededError');
      },
    };
    const a = createSyncLock({ locks: undefined, storage, tabId: 'a' });
    expect(await a(() => Promise.resolve('ran'))).toBe('ran');
  });

  it('treats a damaged lease as free', async () => {
    const storage = memoryStorage();
    storage.setItem('kartei-sync-lease', '{oops');
    const b = createSyncLock({ locks: undefined, storage, tabId: 'b' });
    expect(await b(() => Promise.resolve('ran'))).toBe('ran');
  });
});
