import { createContext } from 'react';
import type { SyncEngine, SyncOutcome, SyncStatusView } from '@kartei/sync-client';

/** Why images do not get through (shown in the sync status). */
export type MediaIssue = 'quota' | 'unauthorized' | 'failed' | 'deviceFull';

export interface SyncContextValue {
  /** `null` while signed out or accounts are off: nothing syncs, nothing is shown. */
  engine: SyncEngine | null;
  view: SyncStatusView | null;
  /** Last media upload problem, `null` if the last upload run was fine. */
  mediaIssue?: MediaIssue | null;
}

export const SyncContext = createContext<SyncContextValue>({ engine: null, view: null });

export type { SyncOutcome };
