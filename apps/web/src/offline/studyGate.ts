import { useEffect, useSyncExternalStore } from 'react';

/**
 * Tracks whether a study session is running. The shell holds back update and install hints
 * while it is (focus mode; concept 9.8: "never in the middle"). Module-level on purpose: the
 * shell sits above the router and must not depend on the study route.
 */
let running = 0;
const listeners = new Set<() => void>();

const endListeners = new Set<() => void>();

function emit(): void {
  for (const l of listeners) l();
}

/** Called whenever the last running session ends (sync trigger, ADR 0017 section 12). */
export function onStudyEnded(listener: () => void): () => void {
  endListeners.add(listener);
  return () => void endListeners.delete(listener);
}

/** Marks a session as running; returns the function that ends it. */
export function beginStudy(): () => void {
  running += 1;
  emit();
  let ended = false;
  return () => {
    if (ended) return;
    ended = true;
    running -= 1;
    emit();
    if (running === 0) for (const l of endListeners) l();
  };
}

export function isStudyRunning(): boolean {
  return running > 0;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Live value for the shell. */
export function useStudyRunning(): boolean {
  return useSyncExternalStore(subscribe, isStudyRunning, () => false);
}

/** Call from the study view: the session counts as running while `active` is true. */
export function useReportStudyRunning(active: boolean): void {
  useEffect(() => {
    if (!active) return undefined;
    return beginStudy();
  }, [active]);
}

/** Whether a waiting update may be offered now. */
export function canOfferUpdate(updateReady: boolean, studyRunning: boolean): boolean {
  return updateReady && !studyRunning;
}
