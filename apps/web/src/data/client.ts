import type { ExportCounts, ExportProgress } from '@kartei/format';
import type { ExportJob, ExportResponse } from './protocol';

/** Export failed in the worker; `code` is a `KarteiError` code (no content). */
export class ExportFailedError extends Error {
  constructor(readonly code: string) {
    super(`export failed: ${code}`);
    this.name = 'ExportFailedError';
  }
}

export interface ExportResult {
  blob: Blob;
  counts: ExportCounts;
}

/** Runs an export and resolves with the file; injectable for tests. */
export type ExportRunner = (
  job: ExportJob,
  onProgress: (p: ExportProgress) => void,
  signal?: AbortSignal,
) => Promise<ExportResult>;

/** Runs the export in a module worker with its own database connection (ADR 0016 section 6). */
export const runExportInWorker: ExportRunner = (job, onProgress, signal) =>
  new Promise<ExportResult>((resolve, reject) => {
    const worker = new Worker(new URL('./export.worker.ts', import.meta.url), { type: 'module' });
    const stop = (): void => {
      worker.terminate();
      const reason: unknown = signal?.reason;
      reject(reason instanceof Error ? reason : new DOMException('aborted', 'AbortError'));
    };
    if (signal?.aborted) {
      stop();
      return;
    }
    signal?.addEventListener('abort', stop, { once: true });
    const finish = (): void => {
      signal?.removeEventListener('abort', stop);
      worker.terminate();
    };
    worker.onmessage = (ev: MessageEvent<ExportResponse>) => {
      const msg = ev.data;
      if (msg.type === 'progress') onProgress(msg.progress);
      else if (msg.type === 'done') {
        finish();
        resolve({ blob: msg.blob, counts: msg.counts });
      } else {
        finish();
        reject(new ExportFailedError(msg.code));
      }
    };
    worker.onerror = () => {
      finish();
      reject(new ExportFailedError('unknown'));
    };
    worker.postMessage({ type: 'export', job });
  });
