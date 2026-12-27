import { useSyncExternalStore } from 'react';
import { OUTFIT_STORAGE_KEY, readOutfit, writeOutfit, type Outfit } from '@kartei/ui';

function storage(): Storage | undefined {
  try {
    return window.localStorage;
  } catch {
    return undefined;
  }
}

const listeners = new Set<() => void>();
// Kept in memory as well, so the choice also works for this session when storage is blocked.
let current: Outfit | null | undefined;

function getSnapshot(): Outfit | null {
  if (current === undefined) current = readOutfit(storage());
  return current;
}

function subscribe(onChange: () => void): () => void {
  const onStorage = (e: StorageEvent) => {
    if (e.key !== null && e.key !== OUTFIT_STORAGE_KEY) return;
    current = readOutfit(storage());
    onChange();
  };
  listeners.add(onChange);
  window.addEventListener('storage', onStorage);
  return () => {
    listeners.delete(onChange);
    window.removeEventListener('storage', onStorage);
  };
}

/** What the monkey wears; stored on this device only. */
export function useOutfit(): [Outfit | null, (outfit: Outfit | null) => void] {
  const outfit = useSyncExternalStore(subscribe, getSnapshot, () => null);
  const set = (value: Outfit | null) => {
    current = value;
    writeOutfit(storage(), value);
    for (const listener of listeners) listener();
  };
  return [outfit, set];
}
