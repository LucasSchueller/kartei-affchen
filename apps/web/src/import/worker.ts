import '../zod-config';
import { builtinCardTypes, createRegistry } from '@kartei/card-types';
import type { KarteiStore } from '@kartei/core';
import { openDexieStore } from '@kartei/storage-dexie';
import sqlWasmUrl from 'sql.js/dist/sql-wasm-browser.wasm?url';
import { describeWorkerError } from '../errors/workerError';
import { toImportErrorCode } from './errors';
import { analyseFile, runImport, type FlowEnv } from './flow';
import type { ImportRequest, ImportResponse } from './protocol';
import { browserStorageEnv } from './space';

interface WorkerScope {
  onmessage: ((ev: MessageEvent<ImportRequest>) => void) | null;
  postMessage(message: ImportResponse): void;
}

const scope = self as unknown as WorkerScope;

// One options object for the whole worker: the reader initialises sql.js once per object.
const readOptions = { sqlJs: { locateFile: () => sqlWasmUrl } };

let running: AbortController | null = null;

async function run(req: Exclude<ImportRequest, { type: 'cancel' }>): Promise<void> {
  const abort = new AbortController();
  running = abort;
  let store: KarteiStore | null = null;
  try {
    const env: FlowEnv = {
      registry: createRegistry(builtinCardTypes()),
      readOptions,
      storage: browserStorageEnv(),
      signal: abort.signal,
      onProgress: (progress) => scope.postMessage({ type: 'progress', progress }),
    };
    if (req.type === 'analyse') {
      scope.postMessage({ type: 'analysis', analysis: await analyseFile(req.file, req.name, env) });
      return;
    }
    // Own connection (ADR 0016 section 6); it steps aside if another tab upgrades the database.
    store = await openDexieStore({ onVersionChange: () => store?.close() });
    const report = await runImport(req.file, req.name, req.options, { ...env, store });
    scope.postMessage({ type: 'report', report });
  } catch (e) {
    scope.postMessage({
      type: 'error',
      code: toImportErrorCode(e),
      detail: describeWorkerError(e),
    });
  } finally {
    running = null;
    store?.close();
  }
}

scope.onmessage = (ev) => {
  const msg = ev.data;
  if (msg.type === 'cancel') running?.abort();
  else if (!running) void run(msg);
};
