import { describe, expect, it, vi } from 'vitest';
import type { SyncOutcome } from '@kartei/sync-client';
import { syncFirst } from './syncFirst';

const never = () => new Promise<SyncOutcome>(() => undefined);

describe('syncFirst', () => {
  it('goes on at once while signed out', async () => {
    await expect(syncFirst(null, new AbortController().signal)).resolves.toBeUndefined();
  });

  it('waits for the sync, and goes on if it fails', async () => {
    let done = false;
    const syncNow = () =>
      Promise.resolve().then((): SyncOutcome => {
        done = true;
        throw new Error('offline');
      });
    await syncFirst({ syncNow }, new AbortController().signal);
    expect(done).toBe(true);
  });

  it('does not wait for a sync that hangs, nor after a cancel', async () => {
    await syncFirst({ syncNow: never }, new AbortController().signal, 5);
    const ctl = new AbortController();
    const waiting = syncFirst({ syncNow: never }, ctl.signal);
    ctl.abort();
    await waiting;
    const syncNow = vi.fn(never);
    await syncFirst({ syncNow }, ctl.signal);
    expect(syncNow).not.toHaveBeenCalled();
  });
});
