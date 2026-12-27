import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { buildDeckTree, descendantIds, markNoteOf, type Deck, type Id } from '@kartei/core';
import type { ExportProgress } from '@kartei/format';
import { ActionErrorNotice } from '../errors/ActionErrorNotice';
import { logger } from '../errors/logger';
import { useLive } from '../store/useLive';
import { exportFileName, shareOrDownload, type ShareEnv } from './backup';
import { ExportFailedError, exportError, runExportInWorker, type ExportRunner } from './client';

type State =
  | { status: 'idle' }
  | { status: 'running'; progress: ExportProgress | null }
  | { status: 'ready'; blob: Blob; name: string }
  | { status: 'done' }
  | { status: 'error'; error: unknown };

export interface ExportDialogProps {
  decks: readonly Deck[];
  /** Opened from a deck: shares this deck, the choice of scope is left out. */
  fixedDeck?: Deck;
  runExport?: ExportRunner;
  shareEnv?: ShareEnv;
  onClose: () => void;
}

/** Deck names with their parents ("Eltern / Kind"), in tree order, for the select. */
function deckOptions(decks: readonly Deck[]): { id: Id; label: string }[] {
  const byId = new Map(decks.map((d) => [d.id, d]));
  const path = (d: Deck): string => {
    const parent = d.parentId ? byId.get(d.parentId) : undefined;
    return parent ? `${path(parent)} / ${d.name}` : d.name;
  };
  return decks
    .map((d) => ({ id: d.id, label: path(d) }))
    .sort((a, b) => a.label.localeCompare(b.label, 'de'));
}

/**
 * Export dialog (ADR 0016 section 6, plan M4 F12): all decks or one deck (with its sub-decks),
 * with or without learning progress, as a shared `.lernpaket`.
 */
export function ExportDialog({
  decks,
  fixedDeck,
  runExport = runExportInWorker,
  shareEnv,
  onClose,
}: ExportDialogProps) {
  const { t } = useTranslation();
  const options = useMemo(() => deckOptions(decks), [decks]);
  const [scope, setScope] = useState<'alles' | 'stapel'>(fixedDeck ? 'stapel' : 'alles');
  const [deckId, setDeckId] = useState<string>(fixedDeck?.id ?? options[0]?.id ?? '');
  const [withProgress, setWithProgress] = useState(false);
  const [withMarkNotes, setWithMarkNotes] = useState(true);
  const [state, setState] = useState<State>({ status: 'idle' });
  const abort = useRef<AbortController | null>(null);

  const chosen = scope === 'stapel' ? deckId : '';
  const markNotes = useLive(
    async (s) => {
      const all = await s.decks.list();
      const ids = chosen ? descendantIds(buildDeckTree(all), chosen) : all.map((d) => d.id);
      const notes = await s.notes.listByDecks(ids);
      const cards = await s.cards.listByNotes(notes.map((n) => n.id));
      return cards.filter((c) => markNoteOf(c) !== undefined).length;
    },
    [chosen],
  );
  const markNoteCount = markNotes.status === 'ready' ? markNotes.value : 0;

  // Closing the dialog also stops a running export; its file would pop up out of nowhere.
  useEffect(() => () => abort.current?.abort(), []);

  async function handOver(blob: Blob, name: string) {
    const outcome = await shareOrDownload(blob, name, shareEnv);
    setState(
      outcome === 'shared' || outcome === 'downloaded'
        ? { status: 'done' }
        : { status: 'ready', blob, name },
    );
  }

  async function start() {
    const ctl = new AbortController();
    abort.current = ctl;
    setState({ status: 'running', progress: null });
    try {
      const { blob } = await runExport(
        {
          kind: 'share',
          ...(scope === 'stapel' && deckId ? { deckIds: [deckId] } : {}),
          includeProgress: withProgress,
          // Only what the dialog has shown goes along.
          includeMarkNotes: withMarkNotes && markNoteCount > 0,
          createdBy: `Kartei-Äffchen ${__APP_VERSION__}`,
        },
        (progress) => setState({ status: 'running', progress }),
        ctl.signal,
      );
      await handOver(blob, exportFileName(scope === 'stapel' && deckId ? 'stapel' : 'alles'));
    } catch (e) {
      if (ctl.signal.aborted) {
        setState({ status: 'idle' });
        return;
      }
      logger.error('export failed', {
        code: e instanceof ExportFailedError ? e.code : 'unknown',
        err: e,
      });
      setState({ status: 'error', error: exportError(e) });
    } finally {
      abort.current = null;
    }
  }

  async function retryHandOver(blob: Blob, name: string) {
    try {
      await handOver(blob, name);
    } catch (e) {
      logger.error('handing over the export failed', { err: e });
      setState({ status: 'error', error: e });
    }
  }

  const busy = state.status === 'running';
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="export-title"
      data-testid="export-dialog"
      className={fixedDeck ? 'ka-dialog' : 'ka-dialog max-w-none'}
    >
      <h2 id="export-title" className="text-lg font-semibold">
        {fixedDeck ? t('export.deckTitle', { name: fixedDeck.name }) : t('export.title')}
      </h2>
      {fixedDeck && (
        <div className="flex flex-col gap-2 text-sm text-secondary">
          <p>{t('export.deckIntro')}</p>
          <p>{t('export.deckOpen')}</p>
        </div>
      )}
      {!fixedDeck && (
        <fieldset className="flex flex-col gap-2" disabled={busy}>
          <legend className="font-medium">{t('export.scope')}</legend>
          <label className="flex items-center gap-2">
            <input
              type="radio"
              name="export-scope"
              data-testid="export-scope-all"
              checked={scope === 'alles'}
              onChange={() => setScope('alles')}
            />
            <span>{t('export.scopeAll')}</span>
          </label>
          <label className="flex items-center gap-2">
            <input
              type="radio"
              name="export-scope"
              data-testid="export-scope-deck"
              checked={scope === 'stapel'}
              disabled={options.length === 0}
              onChange={() => setScope('stapel')}
            />
            <span>{t('export.scopeDeck')}</span>
          </label>
          {scope === 'stapel' && (
            <label className="flex flex-col gap-1">
              <span>{t('export.deck')}</span>
              <select
                data-testid="export-deck"
                className="ka-input"
                value={deckId}
                onChange={(e) => setDeckId(e.target.value)}
              >
                {options.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.label}
                  </option>
                ))}
              </select>
              <span className="text-sm text-muted">{t('export.deckHint')}</span>
            </label>
          )}
        </fieldset>
      )}
      <fieldset className="flex flex-col gap-2" disabled={busy}>
        <label className="flex items-start gap-2">
          <input
            type="checkbox"
            data-testid="export-progress-option"
            checked={withProgress}
            onChange={(e) => setWithProgress(e.target.checked)}
          />
          <span>{t('export.withProgress')}</span>
        </label>
        <p className="text-sm text-muted">
          {withProgress ? t('export.withProgressHint') : t('export.withoutProgressHint')}
        </p>
      </fieldset>
      {markNoteCount > 0 && (
        <fieldset className="flex flex-col gap-2" disabled={busy}>
          <label className="flex items-start gap-2">
            <input
              type="checkbox"
              data-testid="export-mark-notes-option"
              checked={withMarkNotes}
              onChange={(e) => setWithMarkNotes(e.target.checked)}
            />
            <span>{t('export.withMarkNotes', { count: markNoteCount })}</span>
          </label>
          <p className="text-sm text-muted">
            {t(withMarkNotes ? 'export.withMarkNotesHint' : 'export.withoutMarkNotesHint')}
          </p>
        </fieldset>
      )}
      {state.status === 'running' && (
        <p role="status" className="text-sm">
          {state.progress && state.progress.phase !== 'done'
            ? t(`backup.phase.${state.progress.phase}`, { count: state.progress.done })
            : t('export.preparing')}
        </p>
      )}
      {state.status === 'ready' && (
        <p role="status" className="text-sm">
          {t('export.ready')}
        </p>
      )}
      {state.status === 'done' && (
        <p role="status" className="text-sm" data-testid="export-done">
          {t('export.done')}
        </p>
      )}
      {state.status === 'error' && (
        <ActionErrorNotice error={state.error} lead={t('export.failed')} />
      )}
      <div className="flex flex-wrap justify-end gap-2">
        {busy ? (
          <button
            type="button"
            className="ka-btn ka-btn--secondary"
            onClick={() => abort.current?.abort()}
          >
            {t('common.cancel')}
          </button>
        ) : (
          <>
            <button type="button" className="ka-btn ka-btn--secondary" onClick={onClose}>
              {t('import.close')}
            </button>
            {state.status === 'ready' ? (
              <button
                type="button"
                className="ka-btn ka-btn--primary"
                onClick={() => void retryHandOver(state.blob, state.name)}
              >
                {t('backup.save')}
              </button>
            ) : (
              <button
                type="button"
                data-testid="export-start"
                // The offer to take the notes along must be known first.
                disabled={markNotes.status === 'loading'}
                className="ka-btn ka-btn--primary"
                onClick={() => void start()}
              >
                {t('export.start')}
              </button>
            )}
          </>
        )}
      </div>
    </div>
  );
}
