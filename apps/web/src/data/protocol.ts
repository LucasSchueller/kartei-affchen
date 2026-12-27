import type { Id } from '@kartei/core';
import type { WorkerErrorDetail } from '../errors/workerError';
import type { ExportCounts, ExportProgress } from '@kartei/format';

/** What the export worker is asked to write (ADR 0016 section 6). */
export interface ExportJob {
  kind: 'share' | 'backup';
  deckIds?: Id[];
  includeProgress: boolean;
  includeMarkNotes?: boolean;
  createdBy: string;
}

/** Main thread → export worker. Cancelling terminates the worker. */
export interface ExportRequest {
  type: 'export';
  job: ExportJob;
}

/** Export worker → main thread. Numbers and error codes only, never content. */
export type ExportResponse =
  | { type: 'progress'; progress: ExportProgress }
  | { type: 'done'; blob: Blob; counts: ExportCounts }
  | { type: 'error'; code: string; detail?: WorkerErrorDetail };
