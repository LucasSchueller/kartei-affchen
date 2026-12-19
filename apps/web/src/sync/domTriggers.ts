import type { SyncTriggers } from '@kartei/sync-client';

/** The slice of `window`/`document` the triggers listen to; injectable for tests. */
export interface TriggerEnv {
  addWindowListener(type: 'online', fn: () => void): void;
  removeWindowListener(type: 'online', fn: () => void): void;
  addDocumentListener(type: 'visibilitychange', fn: () => void): void;
  removeDocumentListener(type: 'visibilitychange', fn: () => void): void;
  visibilityState(): string;
  /** Registers a listener for the end of a study session; returns the unsubscribe function. */
  onSessionEnded(fn: () => void): () => void;
}

/**
 * Wires app start, end of a study session, `visibilitychange` (to visible) and `online` to the
 * trigger scheduler (ADR 0017 section 12; the 5 minute interval lives in the scheduler).
 * Returns the function that detaches everything and stops the triggers.
 */
export function attachSyncTriggers(triggers: SyncTriggers, env: TriggerEnv): () => void {
  const onOnline = (): void => triggers.cameOnline();
  const onVisibility = (): void => {
    if (env.visibilityState() === 'visible') triggers.becameVisible();
  };
  env.addWindowListener('online', onOnline);
  env.addDocumentListener('visibilitychange', onVisibility);
  const offSession = env.onSessionEnded(() => triggers.sessionEnded());
  triggers.start();
  return () => {
    triggers.stop();
    offSession();
    env.removeWindowListener('online', onOnline);
    env.removeDocumentListener('visibilitychange', onVisibility);
  };
}
