import { useSyncExternalStore } from 'react';
import type { Logger } from '@kartei/log';
import { logger } from '../errors/logger';

/** Result of asking for persistent storage. `unsupported` = the browser has no such API. */
export type PersistStatus = 'unknown' | 'persisted' | 'denied' | 'unsupported';

type StorageManagerLike = Pick<StorageManager, 'persisted' | 'persist'>;

export type PersistLogger = Pick<Logger, 'warn' | 'info'>;

function manager(): StorageManagerLike | undefined {
  if (typeof navigator === 'undefined') return undefined;
  const s = (navigator as { storage?: Partial<StorageManagerLike> }).storage;
  return s && typeof s.persist === 'function' && typeof s.persisted === 'function'
    ? (s as StorageManagerLike)
    : undefined;
}

/** Reads the current state without asking the user for anything. */
export async function readPersistStatus(
  storage: StorageManagerLike | undefined = manager(),
  log: PersistLogger = logger,
): Promise<PersistStatus> {
  if (!storage) return 'unsupported';
  try {
    return (await storage.persisted()) ? 'persisted' : 'denied';
  } catch (err) {
    log.warn('reading storage persistence failed', { err });
    return 'unknown';
  }
}

/** Asks for persistent storage (no-op if already granted). Never throws. */
export async function requestPersist(
  storage: StorageManagerLike | undefined = manager(),
  log: PersistLogger = logger,
): Promise<PersistStatus> {
  if (!storage) return 'unsupported';
  try {
    if (await storage.persisted()) return 'persisted';
    const granted = await storage.persist();
    log.info('persistent storage requested', { granted });
    return granted ? 'persisted' : 'denied';
  } catch (err) {
    log.warn('requesting persistent storage failed', { err });
    return 'unknown';
  }
}

// Shared state so Settings shows what the automatic request (after the first deck) found.
let status: PersistStatus = 'unknown';
const listeners = new Set<() => void>();

function set(next: PersistStatus): void {
  if (next === status) return;
  status = next;
  for (const l of listeners) l();
}

/** Asks for persistent storage now (explicit user action in Settings). */
export async function requestPersistence(): Promise<PersistStatus> {
  const result = await requestPersist();
  set(result);
  return result;
}

const ASKED_KEY = 'ka.persist.asked';

/** Minimal storage needed to remember that the automatic request already happened. */
export type AskedMemory = Pick<Storage, 'getItem' | 'setItem'>;

function defaultMemory(): AskedMemory | undefined {
  try {
    return typeof localStorage === 'undefined' ? undefined : localStorage;
  } catch {
    // Blocked storage (privacy mode): fall back to asking, the browser decides.
    return undefined;
  }
}

/**
 * Automatic request after the first deck: asks only once per device, so a
 * browser that answers `denied` (e.g. Firefox with a prompt) is not asked again
 * on every new deck. Settings can still ask explicitly via requestPersistence.
 */
export async function requestPersistenceOnce(
  memory: AskedMemory | undefined = defaultMemory(),
  ask: () => Promise<PersistStatus> = requestPersistence,
): Promise<PersistStatus | 'skipped'> {
  try {
    if (memory?.getItem(ASKED_KEY) === '1') return 'skipped';
    memory?.setItem(ASKED_KEY, '1');
  } catch (err) {
    logger.warn('remembering storage persistence request failed', { err });
  }
  return ask();
}

export async function refreshPersistStatus(): Promise<PersistStatus> {
  const result = await readPersistStatus();
  set(result);
  return result;
}

export function usePersistStatus(): PersistStatus {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => status,
    () => 'unknown',
  );
}

/** Test hook. */
export function resetPersistStatusForTest(): void {
  status = 'unknown';
}
