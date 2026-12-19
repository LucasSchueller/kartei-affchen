import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { SyncEngine, SyncOutcome } from '@kartei/sync-client';

/**
 * Data loss on the server (ADR 0017 section 9): offers to restore the server from this device
 * or to ignore it. Never blocks learning; ignoring needs an explicit choice.
 */
export function DataLossNotice({ engine }: { engine: SyncEngine }) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  const run = async (action: () => Promise<SyncOutcome>) => {
    setBusy(true);
    setFailed(false);
    const outcome = await action();
    setBusy(false);
    setFailed(outcome.kind === 'error');
  };

  return (
    <section
      role="region"
      aria-labelledby="sync-loss-title"
      data-testid="sync-data-loss"
      className="ka-notice ka-notice--warning"
    >
      <strong id="sync-loss-title">{t('sync.dataLoss.title')}</strong>
      <span>{t('sync.dataLoss.body')}</span>
      {failed && <span role="alert">{t('sync.dataLoss.failed')}</span>}
      <div className="flex flex-wrap gap-3">
        <button
          type="button"
          disabled={busy}
          className="ka-btn ka-btn--primary"
          onClick={() => void run(() => engine.restoreServerFromDevice())}
        >
          {t('sync.dataLoss.restore')}
        </button>
        <button
          type="button"
          disabled={busy}
          className="ka-btn ka-btn--secondary"
          onClick={() => void run(() => engine.ignoreDataLoss())}
        >
          {t('sync.dataLoss.ignore')}
        </button>
      </div>
    </section>
  );
}
