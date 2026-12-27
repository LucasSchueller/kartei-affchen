import '../zod-config';
import { toKarteiError, type KarteiStore } from '@kartei/core';
import { exportLernpaket, LERNPAKET_MIME } from '@kartei/format';
import { openDexieStore } from '@kartei/storage-dexie';
import { describeWorkerError } from '../errors/workerError';
import type { ExportRequest, ExportResponse } from './protocol';

interface WorkerScope {
  onmessage: ((ev: MessageEvent<ExportRequest>) => void) | null;
  postMessage(message: ExportResponse): void;
}

const scope = self as unknown as WorkerScope;

/** Bytes are folded into a Blob every few MB, so the browser may move them out of the heap. */
const FOLD_BYTES = 8 * 1024 * 1024;

async function run(req: ExportRequest): Promise<void> {
  let store: KarteiStore | null = null;
  try {
    // Own connection (ADR 0016 section 6); it steps aside if another tab upgrades the database.
    store = await openDexieStore({ onVersionChange: () => store?.close() });
    const it = exportLernpaket(store, {
      ...req.job,
      onProgress: (progress) => scope.postMessage({ type: 'progress', progress }),
    });
    let blob = new Blob([], { type: LERNPAKET_MIME });
    let parts: BlobPart[] = [];
    let pending = 0;
    for (let r = await it.next(); ; r = await it.next()) {
      if (r.done) {
        blob = new Blob([blob, ...parts], { type: LERNPAKET_MIME });
        scope.postMessage({ type: 'done', blob, counts: r.value });
        return;
      }
      parts.push(r.value as Uint8Array<ArrayBuffer>);
      pending += r.value.byteLength;
      if (pending >= FOLD_BYTES) {
        blob = new Blob([blob, ...parts], { type: LERNPAKET_MIME });
        parts = [];
        pending = 0;
      }
    }
  } catch (e) {
    scope.postMessage({
      type: 'error',
      code: toKarteiError(e).code,
      detail: describeWorkerError(e),
    });
  } finally {
    store?.close();
  }
}

scope.onmessage = (ev) => {
  if (ev.data.type === 'export') void run(ev.data);
};
