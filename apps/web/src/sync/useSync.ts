import { useContext } from 'react';
import { SyncContext, type SyncContextValue } from './context';

/** Sync engine and its live status; both `null` when nothing syncs (signed out). */
export function useSync(): SyncContextValue {
  return useContext(SyncContext);
}
