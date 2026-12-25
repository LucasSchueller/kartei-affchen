import '../zod-config';
import {
  AnkiError,
  buildExportModel,
  readExportSource,
  writeApkg,
  writeCrowdAnki,
} from '@kartei/anki';
import { toKarteiError, type KarteiStore } from '@kartei/core';
import { openDexieStore } from '@kartei/storage-dexie';
import sqlWasmUrl from 'sql.js/dist/sql-wasm-browser.wasm?url';
import { describeWorkerError } from '../errors/workerError';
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
    // CrowdAnki has no place for learning progress.
    const includeProgress = job.format === 'apkg' && job.includeProgress;
    const source = await readExportSource(store, { deckIds: job.deckIds, includeProgress });
    const model = buildExportModel(source, { includeProgress, labels: job.labels });
    const getMedia = (id: string) => source.getMedia(id);
    const chunks =
      job.format === 'crowdanki'
        ? await writeCrowdAnki(model, { getMedia })
        : await writeApkg(model, { getMedia, sqlJs: { locateFile: () => sqlWasmUrl } });
    const blob = new Blob(chunks as BlobPart[], { type: 'application/zip' });
    scope.postMessage({ type: 'done', blob, report: model.report });
  } catch (e) {
    const code = e instanceof AnkiError ? e.code.toLowerCase() : toKarteiError(e).code;
    scope.postMessage({ type: 'error', code, detail: describeWorkerError(e) });
  } finally {
    store?.close();
  }
}

scope.onmessage = (ev) => void run(ev.data);
