import type { ExportProgress } from '@kartei/format';
import type { KarteiStore } from '@kartei/core';
import { backupFileName, shareOrDownload, type ShareEnv, type ShareOutcome } from './backup';
import type { ExportRunner } from './client';
import { logActionError } from '../errors/logAction';

/** The file already left the app: a date that cannot be stored must not make it look failed. */
export async function rememberBackup(store: KarteiStore): Promise<void> {
  try {
    await store.settings.setLastBackupAt(new Date().toISOString());
  } catch (e) {
    logActionError('backup', e);
  }
}

/**
 * Writes a full backup and hands it over (share sheet or download); records `lastBackupAt` once
 * the file left the app. Used by "Vorher sichern" before an import. `needsGesture` returns the
 * blob so the caller can offer another tap.
 */
export async function createBackup(opts: {
  store: KarteiStore;
  runExport: ExportRunner;
  shareEnv?: ShareEnv;
  onProgress?: (p: ExportProgress) => void;
  signal?: AbortSignal;
}): Promise<{ outcome: ShareOutcome; blob: Blob; name: string }> {
  const { blob } = await opts.runExport(
    { kind: 'backup', includeProgress: true, createdBy: `Kartei-Äffchen ${__APP_VERSION__}` },
    opts.onProgress ?? (() => undefined),
    opts.signal,
  );
  const name = backupFileName();
  const outcome = await shareOrDownload(blob, name, opts.shareEnv);
  if (outcome === 'shared' || outcome === 'downloaded') {
    await rememberBackup(opts.store);
  }
  return { outcome, blob, name };
}
