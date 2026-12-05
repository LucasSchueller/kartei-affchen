import { useMemo, useRef, useSyncExternalStore, type DependencyList } from 'react';
import type { KarteiStore } from '@kartei/core';
import { useStore } from './StoreProvider';

export type LiveState<T> =
  { status: 'loading' } | { status: 'ready'; value: T } | { status: 'error'; error: unknown };

const LOADING = { status: 'loading' } as const;

/**
 * Live query over `store.live` (ADR 0006): re-emits after relevant writes, also from other tabs.
 * `deps` lists the values the query closes over (like useMemo).
 */
export function useLive<T>(
  query: (store: KarteiStore) => Promise<T>,
  deps: DependencyList = [],
): LiveState<T> {
  const store = useStore();
  // Last ready value: kept while a changed query loads, so the UI does not flash "loading".
  const last = useRef<LiveState<T>>(LOADING);
  const source = useMemo(() => {
    let snapshot: LiveState<T> = last.current;
    return {
      getSnapshot: () => snapshot,
      subscribe: (onChange: () => void) => {
        const sub = store
          .live(() => query(store))
          .subscribe({
            next(value) {
              snapshot = { status: 'ready', value };
              last.current = snapshot;
              onChange();
            },
            error(error) {
              snapshot = { status: 'error', error };
              onChange();
            },
          });
        return () => sub.unsubscribe();
      },
    };
    // The caller lists the query's dependencies in `deps` (checked via additionalHooks).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [store, ...deps]);
  return useSyncExternalStore(source.subscribe, source.getSnapshot);
}
