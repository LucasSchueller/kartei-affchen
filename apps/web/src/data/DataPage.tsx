import { useEffect, useState, useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import { ModalScrim } from '../a11y/ModalScrim';
import { incomingFile } from '../platform/incomingFile';
import { importClient, type ImportClient } from '../import/client';
import { SettingsCard } from '../settings/rows';
import { ClaudeSkillCard } from '../skill/ClaudeSkillCard';
import { useLive } from '../store/useLive';
import { AnkiExportDialog } from './AnkiExportDialog';
import type { AnkiExportRunner } from './ankiExportClient';
import type { ShareEnv } from './backup';
import { runExportInWorker, type ExportRunner } from './client';
import { CsvImportDialog } from './CsvImportDialog';
import { ExampleDecks } from './ExampleDecks';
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
  const [example, setExample] = useState<File | null>(null);
  // A file another app handed over; each one opens a dialog of its own.
  const received = useSyncExternalStore(incomingFile.subscribe, incomingFile.get);
  const [receivedCount, setReceivedCount] = useState(0);
  useEffect(() => {
    if (!received) return;
    setExample(received);
    setReceivedCount((n) => n + 1);
    setDialog('import');
    incomingFile.clear();
  }, [received]);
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
      setDialog(null);
      setExample(null);
    },
  };

  return (
    <section className="flex flex-col gap-5" data-testid="data-page">
      <SettingsCard icon="download" title={t('data.import.title')} hint={t('data.import.hint')}>
        {dialog === 'import' && (
          <ModalScrim>
            <ImportDialog
              key={receivedCount}
              mode="import"
              decks={deckList}
              {...dialogProps}
              {...(example ? { initialFile: example } : {})}
            />
          </ModalScrim>
        )}

        <button
          type="button"
          data-testid="import-open"
          className="ka-btn ka-btn--primary self-start"
          onClick={() => setDialog('import')}
        >
          {t('data.import.open')}
        </button>
        <ExampleDecks
          decks={deckList}
          onPick={(file) => {
            setExample(file);
            setDialog('import');
          }}
        />

        {report && (
          <details data-testid="import-last">
            <summary className="min-h-11 cursor-pointer py-3 text-sm font-medium">
              {t('data.import.last', {
                date: new Date(report.at).toLocaleString('de-DE', {
                  dateStyle: 'medium',
                  timeStyle: 'short',
                }),
              })}
            </summary>
            <ImportReportView
              run={report}
              testId="import-last-report"
              {...(copy ? { copy } : {})}
            />
          </details>
        )}
      </SettingsCard>

      <ClaudeSkillCard {...(shareEnv ? { shareEnv } : {})} />

      <SettingsCard icon="spreadsheet" title={t('csv.cardTitle')} hint={t('csv.cardHint')}>
        {dialog === 'csv' && (
          <ModalScrim>
            <CsvImportDialog
              decks={deckList}
              onWritten={dialogProps.onWritten}
              onClose={dialogProps.onClose}
            />
          </ModalScrim>
        )}
        <button
          type="button"
          data-testid="csv-open"
          className="ka-btn ka-btn--secondary self-start"
          onClick={() => setDialog('csv')}
        >
          {t('csv.open')}
        </button>
      </SettingsCard>

      <SettingsCard icon="share" title={t('data.export.title')} hint={t('data.export.hint')}>
        {dialog === 'export' && (
          <ModalScrim>
            <ExportDialog
              decks={deckList}
              runExport={runExport}
              {...(shareEnv ? { shareEnv } : {})}
              onClose={() => setDialog(null)}
            />
          </ModalScrim>
        )}
        <button
          type="button"
          data-testid="export-open"
          className="ka-btn ka-btn--secondary self-start"
          onClick={() => setDialog('export')}
        >
          {t('data.export.open')}
        </button>
      </SettingsCard>

      <SettingsCard icon="upload" title={t('ankiExport.cardTitle')} hint={t('ankiExport.cardHint')}>
        {dialog === 'anki-export' && (
          <ModalScrim>
            <AnkiExportDialog
              decks={deckList}
              {...(runAnkiExport ? { runExport: runAnkiExport } : {})}
              {...(shareEnv ? { shareEnv } : {})}
              onClose={dialogProps.onClose}
            />
          </ModalScrim>
        )}
        <button
          type="button"
          data-testid="anki-export-open"
          className="ka-btn ka-btn--secondary self-start"
          onClick={() => setDialog('anki-export')}
        >
          {t('ankiExport.open')}
        </button>
      </SettingsCard>
    </section>
  );
}
