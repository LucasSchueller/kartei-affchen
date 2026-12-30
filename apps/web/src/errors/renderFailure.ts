/**
 * Whether a part of the app failed to render since the page loaded. The packaged app asks for it
 * before it accepts a new version (ADR 0043): an error view keeps the shell alive, so a running
 * shell alone does not mean that the version works.
 */
let failed = false;
const listeners = new Set<() => void>();

export const renderFailure = {
  get: (): boolean => failed,
  report(): void {
    failed = true;
    for (const l of listeners) l();
  },
  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => void listeners.delete(listener);
  },
  /** Tests only. */
  reset(): void {
    failed = false;
  },
};
