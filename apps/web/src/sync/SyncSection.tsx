import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { IconTile } from '../settings/rows';
import { useSync } from './useSync';

const STATUS_KEY = {
  idle: 'sync.status.idle',
  syncing: 'sync.status.syncing',
  retrying: 'sync.status.retrying',
  dataLoss: 'sync.status.dataLoss',
  accountMismatch: 'sync.status.accountMismatch',
  updateRequired: 'sync.status.updateRequired',
  unauthorized: 'sync.status.unauthorized',
  signedOut: 'sync.status.signedOut',
} as const;

const MEDIA_ISSUE_KEY = {
  quota: 'sync.media.quota',
  unauthorized: 'sync.media.unauthorized',
  failed: 'sync.media.failed',
  deviceFull: 'sync.media.deviceFull',
} as const;

const ERROR_KEY = {
  network: 'sync.errorKind.network',
  server: 'sync.errorKind.server',
  serverFull: 'sync.errorKind.serverFull',
  storageFull: 'sync.errorKind.storageFull',
  unknown: 'sync.error',
} as const;

/** Sync status in the settings: state, last success, open changes, error, manual sync. */
export function SyncSection() {
  const { t, i18n } = useTranslation();
  const { engine, view, mediaIssue } = useSync();
  const [busy, setBusy] = useState(false);
  if (!engine || !view) return null;

  const last = view.lastSuccessAt
    ? new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium', timeStyle: 'short' }).format(
        new Date(view.lastSuccessAt),
      )
    : null;
  const syncNow = async (): Promise<void> => {
    setBusy(true);
    try {
      await engine.syncNow();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="ka-card flex flex-col gap-3 p-4" data-testid="sync-section">
      <div className="flex items-start gap-3">
        <IconTile name="refresh" />
        <div className="flex min-w-0 flex-1 flex-col">
          <h3 className="font-medium">{t('sync.title')}</h3>
          <p role="status" className="text-sm text-secondary">
            {t(STATUS_KEY[view.status])}
          </p>
          <p className="text-sm text-muted">
            {last ? t('sync.lastSync', { when: last }) : t('sync.neverSynced')}
          </p>
        </div>
      </div>
      {last === null && <p className="text-sm text-muted">{t('sync.firstHint')}</p>}
      {view.pending > 0 && (
        <p className="text-sm text-muted">{t('sync.pending', { count: view.pending })}</p>
      )}
      {view.stuck > 0 && (
        <p className="text-sm text-muted">{t('sync.stuck', { count: view.stuck })}</p>
      )}
      {view.refused > 0 && (
        <p role="alert" className="text-sm text-danger">
          {t('sync.refused', { count: view.refused })}
        </p>
      )}
      {view.lastError && view.failures > 0 && (
        <p role="alert" className="text-sm text-danger">
          {t(ERROR_KEY[view.lastErrorKind ?? 'unknown'])}
        </p>
      )}
      {mediaIssue && (
        <p role="alert" className="text-sm text-danger" data-testid="media-issue">
          {t(MEDIA_ISSUE_KEY[mediaIssue])}
        </p>
      )}
      <div>
        <button
          type="button"
          className="ka-btn ka-btn--secondary ka-btn--compact"
          disabled={busy || view.status === 'syncing'}
          onClick={() => void syncNow()}
        >
          {t('sync.now')}
        </button>
      </div>
    </div>
  );
}
