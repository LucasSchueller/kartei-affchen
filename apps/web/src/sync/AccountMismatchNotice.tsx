import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { KarteiStore } from '@kartei/core';
import type { SyncEngine } from '@kartei/sync-client';
import { deleteLocalData, localDataHooks } from '../account/localData';
import type { ShareEnv } from '../data/backup';
import { createBackup } from '../data/createBackup';
import { runExportInWorker, type ExportRunner } from '../data/client';
import { logger } from '../errors/logger';
import { useStore } from '../store/StoreProvider';

type Phase = 'idle' | 'working' | 'notEmpty' | 'notSaved' | 'failed';

export interface AccountMismatchNoticeProps {
  engine: SyncEngine;
  runExport?: ExportRunner;
  shareEnv?: ShareEnv;
  /** Empties the local database; the default deletes it and reloads (tests replace it). */
  wipeLocal?: (store: KarteiStore) => Promise<void>;
}

const defaultWipe = async (store: KarteiStore): Promise<void> => {
  await deleteLocalData(store);
  localDataHooks.reload();
};

/**
 * Signed in with another account than the one this device is bound to (ADR 0017 section 10).
 * Nothing syncs until the user chooses: back up and clear local data, or, if the new account
 * is still empty, take the local data over. The local data is only deleted after the backup
 * left the app.
 */
export function AccountMismatchNotice({
  engine,
  runExport = runExportInWorker,
  shareEnv,
  wipeLocal = defaultWipe,
}: AccountMismatchNoticeProps) {
  const { t } = useTranslation();
  const store = useStore();
  const [phase, setPhase] = useState<Phase>('idle');

  const exportAndClear = async (): Promise<void> => {
    setPhase('working');
    try {
      const { outcome } = await createBackup({
        store,
        runExport,
        ...(shareEnv ? { shareEnv } : {}),
      });
      if (outcome !== 'shared' && outcome !== 'downloaded') {
        setPhase('notSaved');
        return;
      }
      await wipeLocal(store);
    } catch (e) {
      logger.error('export before clearing failed', { err: e });
      setPhase('failed');
    }
  };

  const adopt = async (): Promise<void> => {
    setPhase('working');
    const outcome = await engine.adoptIntoCurrentAccount();
    if (outcome.kind === 'accountNotEmpty') setPhase('notEmpty');
    else setPhase(outcome.kind === 'error' ? 'failed' : 'idle');
  };

  const message = phase === 'idle' || phase === 'working' ? null : `sync.mismatch.${phase}`;
  return (
    <section
      role="region"
      aria-labelledby="sync-mismatch-title"
      data-testid="sync-account-mismatch"
      className="ka-notice ka-notice--warning"
    >
      <strong id="sync-mismatch-title">{t('sync.mismatch.title')}</strong>
      <span>{t('sync.mismatch.body')}</span>
      {message && <span role="alert">{t(message)}</span>}
      <div className="flex flex-wrap gap-3">
        <button
          type="button"
          disabled={phase === 'working'}
          className="ka-btn ka-btn--primary"
          onClick={() => void exportAndClear()}
        >
          {t('sync.mismatch.exportAndClear')}
        </button>
        <button
          type="button"
          disabled={phase === 'working'}
          className="ka-btn ka-btn--secondary"
          onClick={() => void adopt()}
        >
          {t('sync.mismatch.adopt')}
        </button>
      </div>
    </section>
  );
}
