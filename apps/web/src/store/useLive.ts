import { useMemo, useRef, useSyncExternalStore, type DependencyList } from 'react';
import { toKarteiError, type KarteiStore } from '@kartei/core';
import { needsReload } from '../errors/ActionErrorNotice';
import { logger } from '../errors/logger';
import { useStore } from './StoreProvider';

export type LiveState<T> =
  | { status: 'loading' }
  | { status: 'ready'; value: T }
  /** `final` is set once the automatic retries are used up. */
  | { status: 'error'; error: unknown; final: boolean };

export interface LiveOptions {
  /**
   * The view makes no sense without this query: when it finally fails without ever having had a
   * value, the error goes to the error boundary of the area instead of staying a blank page.
   */
  critical?: boolean;
}

const LOADING = { status: 'loading' } as const;
/** A failed live query is over, so it is subscribed again after these pauses. */
const RETRY_DELAYS_MS = [250, 1_000, 4_000];

/**
 * Live query over `store.live` (ADR 0006): re-emits after relevant writes, also from other tabs.
 * `deps` lists the values the query closes over (like useMemo).
 *
 * A failure is retried a few times. Once the query had a value it keeps it, so a hiccup of the
 * storage never tears down a form somebody is typing in.
 */
export function useLive<T>(
  query: (store: KarteiStore) => Promise<T>,
  deps: DependencyList = [],
  options: LiveOptions = {},
): LiveState<T> {
  const store = useStore();
  // Last ready value: kept while a changed query loads, so the UI does not flash "loading".
  const last = useRef<LiveState<T>>(LOADING);
  const source = useMemo(() => {
    let snapshot: LiveState<T> = last.current;
    let ownValue = false;
    return {
      getSnapshot: () => snapshot,
      subscribe: (onChange: () => void) => {
        let attempts = 0;
        let timer: ReturnType<typeof setTimeout> | undefined;
        let sub: { unsubscribe(): void } | undefined;
        let active = true;
        const connect = (): void => {
          sub = store
            .live(() => query(store))
            .subscribe({
              next(value) {
                attempts = 0;
                ownValue = true;
                snapshot = { status: 'ready', value };
                last.current = snapshot;
                onChange();
              },
              error(error) {
                if (!active) return;
                const { code } = toKarteiError(error);
                const delay = needsReload(code) ? undefined : RETRY_DELAYS_MS[attempts++];
                const final = delay === undefined;
                if (final) logger.error('live query failed', { err: error, code });
                else logger.warn('live query failed, trying again', { err: error, code });
                if (!final) timer = setTimeout(connect, delay);
                if (ownValue) return;
                snapshot = { status: 'error', error, final };
                onChange();
              },
            });
        };
        connect();
        return () => {
          active = false;
          clearTimeout(timer);
          sub?.unsubscribe();
        };
      },
    };
    // The caller lists the query's dependencies in `deps` (checked via additionalHooks).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [store, ...deps]);
  const state = useSyncExternalStore(source.subscribe, source.getSnapshot);
  if (options.critical && state.status === 'error' && state.final) throw state.error;
  return state;
}
