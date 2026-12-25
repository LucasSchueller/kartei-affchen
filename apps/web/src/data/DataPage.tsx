import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { importClient, type ImportClient } from '../import/client';
import { useLive } from '../store/useLive';
import { AnkiExportDialog } from './AnkiExportDialog';
import type { AnkiExportRunner } from './ankiExportClient';
import { BackupSection } from './BackupSection';
import type { ShareEnv } from './backup';
import { runExportInWorker, type ExportRunner } from './client';
import { CsvImportDialog } from './CsvImportDialog';
import { ExportDialog } from './ExportDialog';
import { parseStoredReport } from './importReport';
import { ImportDialog } from './ImportDialog';
import { ImportReportView, type CopyText } from './ImportReportView';

type Dialog = 'import' | 'csv' | 'restore' | 'export' | 'anki-export' | null;

export interface DataPageProps {
  /** Import client (tests); default: the import worker. */
  client?: ImportClient;
  runExport?: ExportRunner;
  runAnkiExport?: AnkiExportRunner;
  shareEnv?: ShareEnv;
  copy?: CopyText;
}

/** `/daten`: import, export and backup (plan M4 F12). */
export function DataPage({
  client = importClient,
  runExport = runExportInWorker,
  runAnkiExport,
  shareEnv,
  copy,
}: DataPageProps) {
  const { t } = useTranslation();
  const [dialog, setDialog] = useState<Dialog>(null);
  // The import runs in a worker with its own connection. `onWritten` bumps `written`, so the
  // queries of this page re-run even if the change notice of Dexie does not cross contexts.
  const [written, setWritten] = useState(0);
  // `written` only forces a re-run of the queries.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const decks = useLive((s) => s.decks.list(), [written]);
  const lastReport = useLive(
    async (s) => parseStoredReport(await s.settings.getLastImportReport()),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [written],
  );
  const deckList = decks.status === 'ready' ? decks.value : [];
  const report = lastReport.status === 'ready' ? lastReport.value : null;

  const dialogProps = {
    client,
    hasData: deckList.length > 0,
    runExport,
    ...(shareEnv ? { shareEnv } : {}),
    ...(copy ? { copy } : {}),
    onWritten: () => setWritten((n) => n + 1),
    onClose: () => setDialog(null),
  };

  return (
    <section className="flex flex-col gap-5" data-testid="data-page">
      <h2 className="text-2xl font-semibold">{t('data.title')}</h2>

      <div className="ka-glass flex flex-col gap-3 p-4">
        <h3 className="font-medium">{t('data.import.title')}</h3>
        <p className="text-sm text-muted">{t('data.import.hint')}</p>
        {dialog === 'import' ? (
          <ImportDialog mode="import" {...dialogProps} />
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
      </div>

      <div className="ka-glass flex flex-col gap-3 p-4">
        <h3 className="font-medium">{t('csv.cardTitle')}</h3>
        <p className="text-sm text-muted">{t('csv.cardHint')}</p>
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
      </div>

      <div className="ka-glass flex flex-col gap-3 p-4">
        <h3 className="font-medium">{t('data.export.title')}</h3>
        <p className="text-sm text-muted">{t('data.export.hint')}</p>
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
      </div>

      <div className="ka-glass flex flex-col gap-3 p-4">
        <h3 className="font-medium">{t('ankiExport.cardTitle')}</h3>
        <p className="text-sm text-muted">{t('ankiExport.cardHint')}</p>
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
      </div>

      <div className="ka-glass flex flex-col gap-4 p-4">
        <BackupSection runExport={runExport} {...(shareEnv ? { shareEnv } : {})} />
        <div className="flex flex-col gap-1">
          <h3 className="font-medium">{t('data.restore.title')}</h3>
          <p className="text-sm text-muted">{t('data.restore.hint')}</p>
        </div>
        {dialog === 'restore' ? (
          <ImportDialog mode="restore" {...dialogProps} />
        ) : (
          <button
            type="button"
            data-testid="restore-open"
            className="ka-btn ka-btn--secondary ka-btn--compact self-start"
            onClick={() => setDialog('restore')}
          >
            {t('data.restore.open')}
          </button>
        )}
      </div>
    </section>
  );
}
