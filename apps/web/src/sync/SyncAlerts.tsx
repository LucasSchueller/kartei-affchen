import { useStudyRunning } from '../offline/studyGate';
import { AccountMismatchNotice } from './AccountMismatchNotice';
import { DataLossNotice } from './DataLossNotice';
import { useSync } from './useSync';

/** Notices that need a choice by the user; held back while a study session runs (focus mode). */
export function SyncAlerts() {
  const { engine, view } = useSync();
  const studyRunning = useStudyRunning();
  if (!engine || !view || studyRunning) return null;
  if (view.status === 'dataLoss') return <DataLossNotice engine={engine} />;
  if (view.status === 'accountMismatch') return <AccountMismatchNotice engine={engine} />;
  return null;
}
