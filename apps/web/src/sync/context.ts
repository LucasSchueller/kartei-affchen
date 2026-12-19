import { createContext } from 'react';
import type { SyncEngine, SyncOutcome, SyncStatusView } from '@kartei/sync-client';

export interface SyncContextValue {
  /** `null` while signed out or accounts are off: nothing syncs, nothing is shown. */
  engine: SyncEngine | null;
  view: SyncStatusView | null;
}

export const SyncContext = createContext<SyncContextValue>({ engine: null, view: null });

export type { SyncOutcome };
