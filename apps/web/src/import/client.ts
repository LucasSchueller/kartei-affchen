import { logWorkerError } from '../errors/logAction';
import type {
  ImportAnalysis,
  ImportErrorCode,
  ImportOptions,
  ImportProgressMessage,
  ImportRequest,
  ImportResponse,
  ImportRunReport,
} from './protocol';

/** The import failed in the worker; `code` is translatable (`import.error.<code>`), never content. */
export class ImportFailedError extends Error {
  constructor(readonly code: ImportErrorCode) {
    super(`import failed: ${code}`);
    this.name = 'ImportFailedError';
  }
}

/** The part of `Worker` the client uses; tests pass a fake. */
export interface ImportWorkerLike {
  onmessage: ((ev: MessageEvent<ImportResponse>) => void) | null;
  onerror: ((ev: unknown) => void) | null;
  /** A message that could not be deserialised; optional so simple fakes need not set it. */
  onmessageerror?: ((ev: unknown) => void) | null;
  postMessage(message: ImportRequest): void;
  terminate(): void;
}

/** Holds the screen awake during a run (the main thread has it, workers do not). */
export interface WakeLockHandle {
  release(): Promise<void>;
}

export interface ImportCallbacks {
  signal?: AbortSignal;
  /** Every progress message of the worker. */
  onProgress?(p: ImportProgressMessage): void;
}

export interface ImportRunCallbacks extends ImportCallbacks {
  /**
   * Called after each written block (and at the end). Dexie normally tells live queries about
   * changes of another context through a `BroadcastChannel`; this is the hook for a refresh that
   * does not depend on it (plan M4 R4).
   */
  onWritten?(): void;
}

export interface ImportClient {
  /** Reads the file in a worker and answers with numbers; writes nothing. */
  analyse(file: File, o?: ImportCallbacks): Promise<ImportAnalysis>;
  /**
   * Imports the file. Aborting asks the worker to stop after the running block; it then resolves
   * with a report that has `report.aborted === true`. If the worker does not answer within
   * `cancelGraceMs` it is terminated and the promise rejects with an `AbortError`.
   */
  run(file: File, options: ImportOptions, o?: ImportRunCallbacks): Promise<ImportRunReport>;
}

export interface ImportClientDeps {
  createWorker(): ImportWorkerLike;
  requestWakeLock?(): Promise<WakeLockHandle | null>;
  /** How long a cancelled run may take to finish its block, default 5 s. */
  cancelGraceMs?: number;
}

const abortError = (signal?: AbortSignal): Error =>
  signal?.reason instanceof Error ? signal.reason : new DOMException('aborted', 'AbortError');

/** `navigator.wakeLock` where the browser has it; a refusal (low battery, hidden tab) is no error. */
export async function browserWakeLock(): Promise<WakeLockHandle | null> {
  const wl = typeof navigator === 'undefined' ? undefined : navigator.wakeLock;
  if (!wl) return null;
  try {
    return await wl.request('screen');
  } catch {
    // the browser may refuse at any time; the import then simply runs without the lock
    return null;
  }
}

export function createImportClient(deps: ImportClientDeps): ImportClient {
  const grace = deps.cancelGraceMs ?? 5000;

  function session<T extends ImportAnalysis | ImportRunReport>(
    request: ImportRequest,
    want: 'analysis' | 'report',
    o: ImportRunCallbacks,
  ): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const worker = deps.createWorker();
      let timer: ReturnType<typeof setTimeout> | undefined;
      const end = (): void => {
        clearTimeout(timer);
        o.signal?.removeEventListener('abort', onAbort);
        worker.terminate();
      };
      const onAbort = (): void => {
        if (want === 'analysis') {
          end();
          reject(abortError(o.signal));
          return;
        }
        worker.postMessage({ type: 'cancel' });
        timer = setTimeout(() => {
          end();
          reject(abortError(o.signal));
        }, grace);
      };
      worker.onmessage = (ev) => {
        const msg = ev.data;
        if (msg.type === 'progress') {
          o.onProgress?.(msg.progress);
          if (msg.progress.phase === 'notes') o.onWritten?.();
        } else if (msg.type === 'error') {
          end();
          logWorkerError('import', msg.code, msg.detail);
          reject(new ImportFailedError(msg.code));
        } else if (msg.type === want) {
          end();
          if (msg.type === 'report') o.onWritten?.();
          resolve((msg.type === 'report' ? msg.report : msg.analysis) as T);
        }
      };
      worker.onerror = () => {
        end();
        reject(new ImportFailedError('unknown'));
      };
      // without this a message that cannot be cloned would leave the promise pending forever
      worker.onmessageerror = () => {
        end();
        reject(new ImportFailedError('unknown'));
      };
      if (o.signal?.aborted) {
        end();
        reject(abortError(o.signal));
        return;
      }
      o.signal?.addEventListener('abort', onAbort, { once: true });
      worker.postMessage(request);
    });
  }

  return {
    analyse: (file, o = {}) =>
      session<ImportAnalysis>({ type: 'analyse', file, name: file.name }, 'analysis', o),
    async run(file, options, o = {}) {
      const lock = (await deps.requestWakeLock?.()) ?? null;
      try {
        return await session<ImportRunReport>(
          { type: 'import', file, name: file.name, options },
          'report',
          o,
        );
      } finally {
        // a lock the browser already dropped (tab hidden) cannot be released; nothing to report
        await lock?.release().then(
          () => true,
          () => false,
        );
      }
    },
  };
}

/** The client of the app: a module worker per call (it is terminated when the call ends). */
export const importClient: ImportClient = createImportClient({
  createWorker: () =>
    new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' }) as ImportWorkerLike,
  requestWakeLock: browserWakeLock,
});
