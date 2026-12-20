import { useEffect, useState } from 'react';
import { buildMatcher, type GlossaryMatcher } from '@kartei/glossary';
import type { Glossary, GlossaryEntry, Id, KarteiStore } from '@kartei/core';
import { logger } from '../errors/logger';
import { useStore } from '../store/StoreProvider';

/** Everything the study view needs from the active glossaries. */
export interface GlossaryData {
  glossaries: readonly Glossary[];
  entries: readonly GlossaryEntry[];
  /** `glossaryIds` of the preset: resolution order (empty: age only). */
  order: readonly Id[];
  matcher: GlossaryMatcher;
}

/** Loads the entries of the preset's glossaries (empty list: all glossaries) and builds the matcher. */
export async function loadGlossaryData(
  store: KarteiStore,
  glossaryIds: readonly Id[],
): Promise<GlossaryData> {
  const glossaries = await store.glossaries.list();
  const known = new Set(glossaries.map((g) => g.id));
  const active = glossaryIds.length > 0 ? glossaryIds.filter((id) => known.has(id)) : [...known];
  const entries = active.length > 0 ? await store.glossaryEntries.listByGlossaries(active) : [];
  return { glossaries, entries, order: glossaryIds, matcher: buildMatcher(entries, glossaryIds) };
}

interface Slot {
  data: GlossaryData | undefined;
  listeners: Set<(d: GlossaryData) => void>;
  stop: () => void;
  release: ReturnType<typeof setTimeout> | undefined;
}

/** How long a matcher outlives its last user: covers the gap between two cards of a session. */
export const SESSION_KEEP_MS = 10_000;

const slots = new WeakMap<KarteiStore, Map<string, Slot>>();

/**
 * One matcher per store and glossary selection, shared by all cards of a session (ADR 0019).
 * A live query rebuilds it when glossaries change; it is dropped shortly after the last
 * listener leaves. Returns the unsubscribe function.
 */
export function subscribeGlossaryData(
  store: KarteiStore,
  glossaryIds: readonly Id[],
  listener: (data: GlossaryData) => void,
): () => void {
  let perStore = slots.get(store);
  if (!perStore) {
    perStore = new Map();
    slots.set(store, perStore);
  }
  const key = glossaryIds.join(',');
  const map = perStore;
  let slot = map.get(key);
  if (!slot) {
    const created: Slot = {
      data: undefined,
      listeners: new Set(),
      stop: () => {},
      release: undefined,
    };
    const sub = store
      .live(() => loadGlossaryData(store, glossaryIds))
      .subscribe({
        next(data) {
          created.data = data;
          for (const l of created.listeners) l(data);
        },
        error(error) {
          logger.debug('glossary data failed', { reason: String(error) });
        },
      });
    created.stop = () => sub.unsubscribe();
    map.set(key, created);
    slot = created;
  }
  const current = slot;
  if (current.release !== undefined) {
    clearTimeout(current.release);
    current.release = undefined;
  }
  current.listeners.add(listener);
  if (current.data) listener(current.data);
  return () => {
    current.listeners.delete(listener);
    if (current.listeners.size > 0) return;
    current.release = setTimeout(() => {
      current.stop();
      if (map.get(key) === current) map.delete(key);
    }, SESSION_KEEP_MS);
  };
}

/** The glossary data of the preset's glossaries, `undefined` until loaded. */
export function useGlossaryData(glossaryIds: readonly Id[]): GlossaryData | undefined {
  const store = useStore();
  const key = glossaryIds.join(',');
  const [data, setData] = useState<GlossaryData | undefined>();
  useEffect(
    () => subscribeGlossaryData(store, key === '' ? [] : key.split(','), setData),
    [store, key],
  );
  return data;
}
