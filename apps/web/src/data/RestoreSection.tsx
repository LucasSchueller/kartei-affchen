import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { importClient, type ImportClient } from '../import/client';
import { ModalScrim } from '../a11y/ModalScrim';
import { SettingsCard } from '../settings/rows';
import { useLive } from '../store/useLive';
import type { ShareEnv } from './backup';
import { runExportInWorker, type ExportRunner } from './client';
import { ImportDialog } from './ImportDialog';

export interface RestoreSectionProps {
  /** Import client (tests); default: the import worker. */
  client?: ImportClient;
  runExport?: ExportRunner;
  shareEnv?: ShareEnv;
}

/** Reads a backup file back in, through the same dialog as an import. */
export function RestoreSection({
  client = importClient,
  runExport = runExportInWorker,
  shareEnv,
}: RestoreSectionProps) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  // The import writes through a worker: re-run the query even if its change notice gets lost.
  const [written, setWritten] = useState(0);
  const decks = useLive((s) => s.decks.list(), [], { refresh: written });
  return (
    <SettingsCard icon="restore" title={t('data.restore.title')} hint={t('data.restore.hint')}>
      {open && (
        <ModalScrim>
          <ImportDialog
            mode="restore"
            client={client}
            // Unknown counts as data: rather offer a backup too often than overwrite something.
            hasData={decks.status !== 'ready' || decks.value.length > 0}
            runExport={runExport}
            {...(shareEnv ? { shareEnv } : {})}
            onWritten={() => setWritten((n) => n + 1)}
            onClose={() => setOpen(false)}
          />
        </ModalScrim>
      )}
      <button
        type="button"
        data-testid="restore-open"
        className="ka-btn ka-btn--secondary self-start"
        onClick={() => setOpen(true)}
      >
        {t('data.restore.open')}
      </button>
    </SettingsCard>
  );
}
