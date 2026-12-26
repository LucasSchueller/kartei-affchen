import { useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { countLicensed, readExportSource, type ExportReport } from '@kartei/anki';
import type { Deck } from '@kartei/core';
import { logger } from '../errors/logger';
import { useStore } from '../store/StoreProvider';
import {
  AnkiExportFailedError,
  runAnkiExportInWorker,
  type AnkiExportFormat,
  type AnkiExportRunner,
} from './ankiExportClient';
import { exportFileName, shareOrDownload, type ShareEnv } from './backup';
import { deckPathOptions } from './deckOptions';

type Licensed = ReturnType<typeof countLicensed>;

type State =
  | { status: 'idle' }
  | { status: 'license'; licensed: Licensed }
  | { status: 'running' }
  | { status: 'ready'; blob: Blob; name: string; report: ExportReport }
  | { status: 'done'; report: ExportReport }
  | { status: 'error' };

export interface AnkiExportDialogProps {
  decks: readonly Deck[];
  runExport?: AnkiExportRunner;
  shareEnv?: ShareEnv;
  onClose: () => void;
}

/** Export for Anki (ADR 0021): all decks or one with its sub-decks, warns about licensed content. */
export function AnkiExportDialog({
  decks,
  runExport = runAnkiExportInWorker,
  shareEnv,
  onClose,
}: AnkiExportDialogProps) {
  const { t } = useTranslation();
  const store = useStore();
  const options = useMemo(() => deckPathOptions(decks), [decks]);
  const [format, setFormat] = useState<AnkiExportFormat>('apkg');
  const [deckId, setDeckId] = useState('');
  const [withProgress, setWithProgress] = useState(false);
  const [state, setState] = useState<State>({ status: 'idle' });
  const abort = useRef<AbortController | null>(null);
  const deckIds = deckId === '' ? {} : { deckIds: [deckId] };

  function fail(e: unknown) {
    logger.error('anki export failed', {
      code: e instanceof AnkiExportFailedError ? e.code : 'unknown',
      err: e,
    });
    setState({ status: 'error' });
  }

  async function handOver(blob: Blob, name: string, report: ExportReport) {
    const outcome = await shareOrDownload(blob, name, shareEnv);
    setState(
      outcome === 'shared' || outcome === 'downloaded'
        ? { status: 'done', report }
        : { status: 'ready', blob, name, report },
    );
  }

  async function write() {
    const ctl = new AbortController();
    abort.current = ctl;
    setState({ status: 'running' });
    try {
      const { blob, report } = await runExport(
        {
          format,
          ...deckIds,
          includeProgress: format === 'apkg' && withProgress,
          labels: {
            sources: t('ankiExport.label.sources'),
            page: t('ankiExport.label.page'),
            annotation: t('ankiExport.label.annotation'),
            keywords: t('ankiExport.label.keywords'),
            imageMissing: t('ankiExport.label.imageMissing'),
            audioMissing: t('ankiExport.label.audioMissing'),
          },
        },
        ctl.signal,
      );
      const name = exportFileName(deckId === '' ? 'alles' : 'stapel').replace(
        /\.lernpaket$/,
        format === 'apkg' ? '.apkg' : '-crowdanki.zip',
      );
      await handOver(blob, name, report);
    } catch (e) {
      if (ctl.signal.aborted) setState({ status: 'idle' });
      else fail(e);
    } finally {
      abort.current = null;
    }
  }

  async function start() {
    setState({ status: 'running' });
    try {
      const licensed = countLicensed(
        await readExportSource(store, { ...deckIds, includeProgress: false }),
      );
      if (licensed.notes + licensed.sources + licensed.media > 0) {
        setState({ status: 'license', licensed });
      } else await write();
    } catch (e) {
      fail(e);
    }
  }

  const busy = state.status === 'running';
  const report = state.status === 'done' || state.status === 'ready' ? state.report : null;
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="anki-export-title"
      data-testid="anki-export-dialog"
      className="ka-dialog max-w-none"
    >
      <h2 id="anki-export-title" className="text-lg font-semibold">
        {t('ankiExport.title')}
      </h2>
      <fieldset className="flex flex-col gap-2" disabled={busy || state.status === 'license'}>
        <label className="flex flex-col gap-1">
          <span>{t('ankiExport.scope')}</span>
          <select
            data-testid="anki-export-deck"
            className="ka-input"
            value={deckId}
            onChange={(e) => {
              setDeckId(e.target.value);
              setState({ status: 'idle' });
            }}
          >
            <option value="">{t('ankiExport.scopeAll')}</option>
            {options.map((o) => (
              <option key={o.id} value={o.id}>
                {o.label}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1">
          <span>{t('ankiExport.format')}</span>
          <select
            data-testid="anki-export-format"
            className="ka-input"
            value={format}
            onChange={(e) => {
              setFormat(e.target.value === 'crowdanki' ? 'crowdanki' : 'apkg');
              setState({ status: 'idle' });
            }}
          >
            <option value="apkg">{t('ankiExport.formatApkg')}</option>
            <option value="crowdanki">{t('ankiExport.formatCrowdAnki')}</option>
          </select>
        </label>
        {format === 'apkg' ? (
          <>
            <label className="flex items-start gap-2">
              <input
                type="checkbox"
                data-testid="anki-export-progress"
                checked={withProgress}
                onChange={(e) => setWithProgress(e.target.checked)}
              />
              <span>{t('ankiExport.withProgress')}</span>
            </label>
            <p className="text-sm text-muted">
              {withProgress
                ? t('ankiExport.withProgressHint')
                : t('ankiExport.withoutProgressHint')}
            </p>
          </>
        ) : (
          <p className="text-sm text-muted">{t('ankiExport.crowdAnkiHint')}</p>
        )}
      </fieldset>
      {state.status === 'license' && (
        <div role="alert" className="flex flex-col gap-1 text-sm" data-testid="anki-export-license">
          <p className="font-medium text-danger">{t('ankiExport.license.title')}</p>
          <p>{t('ankiExport.license.body', state.licensed)}</p>
        </div>
      )}
      {busy && (
        <p role="status" className="text-sm">
          {t('ankiExport.running')}
        </p>
      )}
      {state.status === 'error' && (
        <p role="alert" className="text-sm text-danger">
          {t('ankiExport.failed')}
        </p>
      )}
      {report && (
        <div className="flex flex-col gap-1 text-sm" data-testid="anki-export-report">
          <p role="status">
            {state.status === 'done' ? t('ankiExport.done') : t('ankiExport.ready')}
          </p>
          <p>{t('ankiExport.report.notes', { count: report.notes })}</p>
          <p>{t('ankiExport.report.cards', { count: report.cards })}</p>
          {report.asBasic > 0 && <p>{t('ankiExport.report.asBasic', { count: report.asBasic })}</p>}
          {report.missingMedia > 0 && (
            <p>{t('ankiExport.report.missingMedia', { count: report.missingMedia })}</p>
          )}
        </div>
      )}
      <div className="flex flex-wrap justify-end gap-2">
        <button
          type="button"
          className="ka-btn ka-btn--secondary"
          onClick={() => (busy ? abort.current?.abort() : onClose())}
        >
          {busy || state.status === 'license' ? t('common.cancel') : t('import.close')}
        </button>
        {state.status === 'ready' && (
          <button
            type="button"
            className="ka-btn ka-btn--primary"
            onClick={() => void handOver(state.blob, state.name, state.report)}
          >
            {t('backup.save')}
          </button>
        )}
        {state.status === 'license' && (
          <button
            type="button"
            data-testid="anki-export-confirm"
            className="ka-btn ka-btn--primary"
            onClick={() => void write()}
          >
            {t('ankiExport.license.confirm')}
          </button>
        )}
        {(state.status === 'idle' || state.status === 'error' || state.status === 'done') && (
          <button
            type="button"
            data-testid="anki-export-start"
            className="ka-btn ka-btn--primary"
            onClick={() => void start()}
          >
            {t('ankiExport.start')}
          </button>
        )}
      </div>
    </div>
  );
}
