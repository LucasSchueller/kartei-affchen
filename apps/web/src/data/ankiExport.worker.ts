import '../zod-config';
import { AnkiError, buildExportModel, readExportSource, writeApkg } from '@kartei/anki';
import { toKarteiError, type KarteiStore } from '@kartei/core';
import { openDexieStore } from '@kartei/storage-dexie';
import sqlWasmUrl from 'sql.js/dist/sql-wasm-browser.wasm?url';
import type { AnkiExportJob, AnkiExportResponse } from './ankiExportClient';

interface WorkerScope {
  onmessage: ((ev: MessageEvent<AnkiExportJob>) => void) | null;
  postMessage(message: AnkiExportResponse): void;
}

const scope = self as unknown as WorkerScope;

async function run(job: AnkiExportJob): Promise<void> {
  let store: KarteiStore | null = null;
  try {
    // Own connection; it steps aside if another tab upgrades the database.
    store = await openDexieStore({ onVersionChange: () => store?.close() });
    const source = await readExportSource(store, {
      deckIds: job.deckIds,
      includeProgress: job.includeProgress,
    });
    const model = buildExportModel(source, job);
    const chunks = await writeApkg(model, {
      getMedia: (id) => source.getMedia(id),
      sqlJs: { locateFile: () => sqlWasmUrl },
    });
    const blob = new Blob(chunks as BlobPart[], { type: 'application/zip' });
    scope.postMessage({ type: 'done', blob, report: model.report });
  } catch (e) {
    const code = e instanceof AnkiError ? e.code.toLowerCase() : toKarteiError(e).code;
    scope.postMessage({ type: 'error', code });
  } finally {
    store?.close();
  }
}

scope.onmessage = (ev) => void run(ev.data);
