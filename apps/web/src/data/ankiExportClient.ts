import type { ExportLabels, ExportReport } from '@kartei/anki';
import type { Id } from '@kartei/core';
import { logWorkerError } from '../errors/logAction';
import type { WorkerErrorDetail } from '../errors/workerError';

export type AnkiExportFormat = 'apkg' | 'crowdanki';

export interface AnkiExportJob {
  format: AnkiExportFormat;
  deckIds?: Id[];
  includeProgress: boolean;
  labels: ExportLabels;
}

export interface AnkiExportResult {
  blob: Blob;
  report: ExportReport;
}

export type AnkiExportResponse =
  | ({ type: 'done' } & AnkiExportResult)
  | { type: 'error'; code: string; detail?: WorkerErrorDetail };

/** Runs an export and resolves with the file; injectable for tests. */
export type AnkiExportRunner = (
  job: AnkiExportJob,
  signal?: AbortSignal,
) => Promise<AnkiExportResult>;

/** `code` is a `KarteiError` or Anki error code, never content. */
export class AnkiExportFailedError extends Error {
  constructor(readonly code: string) {
    super(`anki export failed: ${code}`);
    this.name = 'AnkiExportFailedError';
  }
}

/** Runs the export in a module worker with its own database connection; cancel terminates it. */
export const runAnkiExportInWorker: AnkiExportRunner = (job, signal) =>
  new Promise<AnkiExportResult>((resolve, reject) => {
    const worker = new Worker(new URL('./ankiExport.worker.ts', import.meta.url), {
      type: 'module',
    });
    const abort = (): void => {
      worker.terminate();
      reject(new DOMException('aborted', 'AbortError'));
    };
    if (signal?.aborted) {
      abort();
      return;
    }
    signal?.addEventListener('abort', abort, { once: true });
    const finish = (): void => {
      signal?.removeEventListener('abort', abort);
      worker.terminate();
    };
    worker.onmessage = (ev: MessageEvent<AnkiExportResponse>) => {
      finish();
      const msg = ev.data;
      if (msg.type === 'done') resolve({ blob: msg.blob, report: msg.report });
      else {
        logWorkerError('ankiExport', msg.code, msg.detail);
        reject(new AnkiExportFailedError(msg.code));
      }
    };
    worker.onerror = () => {
      finish();
      reject(new AnkiExportFailedError('unknown'));
    };
    worker.postMessage(job);
  });
