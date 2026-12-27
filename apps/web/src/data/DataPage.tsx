import { useEffect, useState, useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import { incomingFile } from '../platform/incomingFile';
import { importClient, type ImportClient } from '../import/client';
import { SettingsCard } from '../settings/rows';
import { useLive } from '../store/useLive';
import { AnkiExportDialog } from './AnkiExportDialog';
import type { AnkiExportRunner } from './ankiExportClient';
import type { ShareEnv } from './backup';
import { runExportInWorker, type ExportRunner } from './client';
import { CsvImportDialog } from './CsvImportDialog';
import { ExportDialog } from './ExportDialog';
import { parseStoredReport } from './importReport';
import { ImportDialog } from './ImportDialog';
import { ImportReportView, type CopyText } from './ImportReportView';

type Dialog = 'import' | 'csv' | 'export' | 'anki-export' | null;

export interface DataPageProps {
  /** Import client (tests); default: the import worker. */
  client?: ImportClient;
  runExport?: ExportRunner;
  runAnkiExport?: AnkiExportRunner;
  shareEnv?: ShareEnv;
  copy?: CopyText;
}

/** `/daten`: import and export (plan M4 F12). */
export function DataPage({
  client = importClient,
  runExport = runExportInWorker,
  runAnkiExport,
  shareEnv,
  copy,
}: DataPageProps) {
  const { t } = useTranslation();
  const [dialog, setDialog] = useState<Dialog>(null);
  const offered = useSyncExternalStore(incomingFile.subscribe, incomingFile.get);
  const [received, setReceived] = useState<File | null>(null);
  useEffect(() => {
    if (!offered) return;
    setReceived(offered);
    setDialog('import');
    incomingFile.clear();
  }, [offered]);
  // The import runs in a worker with its own connection. `onWritten` bumps `written`, so the
  // queries of this page re-run even if the change notice of Dexie does not cross contexts.
  const [written, setWritten] = useState(0);
  const decks = useLive((s) => s.decks.list(), [], { refresh: written });
  const lastReport = useLive(
    async (s) => parseStoredReport(await s.settings.getLastImportReport()),
    [],
    { refresh: written },
  );
  const deckList = decks.status === 'ready' ? decks.value : [];
  const report = lastReport.status === 'ready' ? lastReport.value : null;

  const dialogProps = {
    client,
    // Unknown counts as data: rather offer a backup too often than overwrite something.
    hasData: decks.status !== 'ready' || deckList.length > 0,
    runExport,
    ...(shareEnv ? { shareEnv } : {}),
    ...(copy ? { copy } : {}),
    onWritten: () => setWritten((n) => n + 1),
    onClose: () => {
      setReceived(null);
      setDialog(null);
    },
  };

  return (
    <section className="flex flex-col gap-5" data-testid="data-page">
      <SettingsCard icon="download" title={t('data.import.title')} hint={t('data.import.hint')}>
        {dialog === 'import' ? (
          <ImportDialog
            // A new file from another app starts over; cleanup stops a running import after its block.
            key={received ? `${received.name}-${String(received.lastModified)}` : 'pick'}
            mode="import"
            {...(received ? { initialFile: received } : {})}
            {...dialogProps}
          />
        ) : (
          <button
            type="button"
            data-testid="import-open"
            className="ka-btn ka-btn--primary self-start"
            onClick={() => setDialog('import')}
          >
            {t('data.import.open')}
          </button>
        )}
        {report && dialog !== 'import' && (
          <div className="flex flex-col gap-2" data-testid="import-last">
            <h4 className="text-sm font-medium">
              {t('data.import.last', {
                date: new Date(report.at).toLocaleString('de-DE', {
                  dateStyle: 'medium',
                  timeStyle: 'short',
                }),
              })}
            </h4>
            <ImportReportView
              run={report}
              testId="import-last-report"
              {...(copy ? { copy } : {})}
            />
          </div>
        )}
      </SettingsCard>

      <SettingsCard icon="spreadsheet" title={t('csv.cardTitle')} hint={t('csv.cardHint')}>
        {dialog === 'csv' ? (
          <CsvImportDialog
            decks={deckList}
            onWritten={dialogProps.onWritten}
            onClose={dialogProps.onClose}
          />
        ) : (
          <button
            type="button"
            data-testid="csv-open"
            className="ka-btn ka-btn--secondary self-start"
            onClick={() => setDialog('csv')}
          >
            {t('csv.open')}
          </button>
        )}
      </SettingsCard>

      <SettingsCard icon="share" title={t('data.export.title')} hint={t('data.export.hint')}>
        {dialog === 'export' ? (
          <ExportDialog
            decks={deckList}
            runExport={runExport}
            {...(shareEnv ? { shareEnv } : {})}
            onClose={() => setDialog(null)}
          />
        ) : (
          <button
            type="button"
            data-testid="export-open"
            className="ka-btn ka-btn--secondary self-start"
            onClick={() => setDialog('export')}
          >
            {t('data.export.open')}
          </button>
        )}
      </SettingsCard>

      <SettingsCard icon="upload" title={t('ankiExport.cardTitle')} hint={t('ankiExport.cardHint')}>
        {dialog === 'anki-export' ? (
          <AnkiExportDialog
            decks={deckList}
            {...(runAnkiExport ? { runExport: runAnkiExport } : {})}
            {...(shareEnv ? { shareEnv } : {})}
            onClose={dialogProps.onClose}
          />
        ) : (
          <button
            type="button"
            data-testid="anki-export-open"
            className="ka-btn ka-btn--secondary self-start"
            onClick={() => setDialog('anki-export')}
          >
            {t('ankiExport.open')}
          </button>
        )}
      </SettingsCard>
    </section>
  );
}
