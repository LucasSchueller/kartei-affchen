import type { SyncEngine } from '@kartei/sync-client';

/** A slow or huge sync must not hold up the import: the field clocks protect the rest. */
export const SYNC_FIRST_MS = 15_000;

/**
 * Lets the device catch up with the account before an import, so the import decides on current
 * data. Never fails and never waits longer than `maxMs`: offline or signed out it just goes on.
 */
export async function syncFirst(
  engine: Pick<SyncEngine, 'syncNow'> | null,
  signal: AbortSignal,
  maxMs = SYNC_FIRST_MS,
): Promise<void> {
  if (!engine || signal.aborted) return;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stop: (() => void) | undefined;
  const cut = new Promise<void>((resolve) => {
    stop = resolve;
    timer = setTimeout(resolve, maxMs);
    signal.addEventListener('abort', stop, { once: true });
  });
  await Promise.race([
    engine.syncNow().then(
      () => undefined,
      () => undefined,
    ),
    cut,
  ]);
  clearTimeout(timer);
  if (stop) signal.removeEventListener('abort', stop);
}
