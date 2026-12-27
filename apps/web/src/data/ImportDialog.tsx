import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { useTranslation } from 'react-i18next';
import type { Deck } from '@kartei/core';
import type { UpdateChoices } from '@kartei/format';
import { logger } from '../errors/logger';
import { ImportFailedError, type ImportClient } from '../import/client';
import {
  DEFAULT_IMPORT_OPTIONS,
  IMPORT_ERROR_CODES,
  type ImportAnalysis,
  type ImportErrorCode,
  type ImportOptions,
  type ImportProgressMessage,
  type ImportRunReport,
  type RestoreChoice,
} from '../import/protocol';
import { IS_APP } from '../platform/shell';
import { useStore } from '../store/StoreProvider';
import { syncFirst } from '../sync/syncFirst';
import { useSync } from '../sync/useSync';
import type { ShareEnv } from './backup';
import type { ExportRunner } from './client';
import { createBackup } from './createBackup';
import { ImportDeleted } from './ImportDeleted';
import { ImportTarget, type ReplaceTarget } from './ImportTarget';
import { ImportReportView, type CopyText } from './ImportReportView';
import { ImportUpdate } from './ImportUpdate';
import { useLocalContents } from './useLocalContents';

type Step =
  | { step: 'pick' }
  | { step: 'analysing' }
  | { step: 'analysed'; file: File; analysis: ImportAnalysis }
  | { step: 'backup'; file: File; analysis: ImportAnalysis; busy: boolean; failed: boolean }
  | { step: 'running'; progress: ImportProgressMessage | null; cancelling: boolean }
  | { step: 'report'; report: ImportRunReport }
  | { step: 'stopped' }
  | { step: 'error'; code: ImportErrorCode };

/** The choices of an aborted run. */
interface Stopped {
  file: string;
  deleted: RestoreChoice | 'leave';
  update?: UpdateChoices;
}

/** One and the same list: looking up again on every render would never end. */
const NO_DECKS: readonly Deck[] = [];

export interface ImportDialogProps {
  client: ImportClient;
  /** `restore`: from "Wiederherstellen", the file is expected to be a backup. */
  mode: 'import' | 'restore';
  /** The database holds decks: "Vorher sichern" is offered. */
  hasData: boolean;
  /** Live decks: one of them can be replaced by the file. Without it only adding is offered. */
  decks?: readonly Deck[];
  /** Already chosen file (example deck, or handed over by another app): the dialog starts with its analysis. */
  initialFile?: File;
  runExport: ExportRunner;
  shareEnv?: ShareEnv;
  copy?: CopyText;
  /** After each written block of the import (and at the end). */
  onWritten?: () => void;
  onClose: () => void;
}

function toCode(e: unknown): ImportErrorCode {
  if (e instanceof ImportFailedError) {
    return IMPORT_ERROR_CODES.includes(e.code) ? e.code : 'unknown';
  }
  return 'unknown';
}

const isAbort = (e: unknown): boolean => e instanceof DOMException && e.name === 'AbortError';

function megabytes(bytes: number): string {
  return String(Math.max(1, Math.ceil(bytes / (1024 * 1024))));
}

/**
 * The import dialog (ADR 0015 section 10, plan M4 F12): file, analysis, options, optional backup,
 * progress with cancel, report. Note content is only shown to compare a package (ADR 0037).
 */
export function ImportDialog({
  client,
  mode,
  hasData,
  decks = NO_DECKS,
  initialFile,
  runExport,
  shareEnv,
  copy,
  onWritten,
  onClose,
}: ImportDialogProps) {
  const { t } = useTranslation();
  const store = useStore();
  const { engine } = useSync();
  const [state, setState] = useState<Step>({ step: initialFile ? 'analysing' : 'pick' });
  const [options, setOptions] = useState<ImportOptions>(DEFAULT_IMPORT_OPTIONS);
  const abort = useRef<AbortController | null>(null);
  // An aborted run already did part of it: the next one goes on the same way.
  const [stopped, setStopped] = useState<Stopped | null>(null);
  // closing the dialog any other way stops a running analysis or import after its block
  useEffect(() => () => abort.current?.abort(), []);

  async function analyse(file: File) {
    const ctl = new AbortController();
    abort.current = ctl;
    setState({ step: 'analysing' });
    await analyseWith(file, ctl);
  }

  async function analyseWith(file: File, ctl: AbortController) {
    // A newer analysis took over (React runs effects twice in development).
    const outdated = () => abort.current !== ctl;
    try {
      // Before the analysis: it shows what is there and what was deleted.
      await syncFirst(engine, ctl.signal);
      if (outdated()) return;
      const analysis = await client.analyse(file, { signal: ctl.signal });
      if (outdated()) return;
      setOptions(DEFAULT_IMPORT_OPTIONS);
      setState({ step: 'analysed', file, analysis });
    } catch (e) {
      if (outdated()) return;
      if (isAbort(e)) setState({ step: 'pick' });
      else {
        logger.error('import analysis failed', { err: e });
        setState({ step: 'error', code: toCode(e) });
      }
    } finally {
      if (!outdated()) abort.current = null;
    }
  }

  // Only on mount: the page opens a new dialog for every example.
  useEffect(() => {
    if (!initialFile) return;
    const ctl = new AbortController();
    abort.current = ctl;
    void analyseWith(initialFile, ctl);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function run(file: File) {
    const ctl = new AbortController();
    abort.current = ctl;
    setState({ step: 'running', progress: null, cancelling: false });
    try {
      const report = await client.run(
        file,
        { ...options, fallbackGlossaryName: t('import.fallbackGlossary') },
        {
          signal: ctl.signal,
          onProgress: (progress) =>
            setState((s) => (s.step === 'running' ? { ...s, progress } : s)),
          ...(onWritten ? { onWritten } : {}),
        },
      );
      setStopped(
        report.report.aborted
          ? {
              file: file.name,
              deleted: options.restoreDeleted ?? 'leave',
              ...(options.update ? { update: options.update } : {}),
            }
          : null,
      );
      setState({ step: 'report', report });
    } catch (e) {
      if (isAbort(e)) setState({ step: 'stopped' });
      else {
        logger.error('import failed', { err: e });
        setState({ step: 'error', code: toCode(e) });
      }
    } finally {
      abort.current = null;
    }
  }

  async function backupFirst(file: File, analysis: ImportAnalysis) {
    setState({ step: 'backup', file, analysis, busy: true, failed: false });
    try {
      const { outcome } = await createBackup({
        store,
        runExport,
        ...(shareEnv ? { shareEnv } : {}),
      });
      if (outcome === 'shared' || outcome === 'downloaded') await run(file);
      else setState({ step: 'backup', file, analysis, busy: false, failed: false });
    } catch (e) {
      logger.error('backup before import failed', { err: e });
      setState({ step: 'backup', file, analysis, busy: false, failed: true });
    }
  }

  function start(file: File, analysis: ImportAnalysis) {
    if (hasData) setState({ step: 'backup', file, analysis, busy: false, failed: false });
    else void run(file);
  }

  const isBackupFile = (a: ImportAnalysis) => a.format === 'lernpaket' && a.kind === 'backup';
  const title =
    state.step === 'analysed' && isBackupFile(state.analysis)
      ? t('import.titleRestore')
      : mode === 'restore'
        ? t('import.titleRestore')
        : t('import.title');

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="import-title"
      data-testid="import-dialog"
      className="ka-dialog max-w-none"
    >
      <h2 id="import-title" className="text-lg font-semibold">
        {title}
      </h2>

      {state.step === 'pick' && (
        <>
          <p className="text-sm text-muted">
            {mode === 'restore' ? t('import.pickRestoreHint') : t('import.pickHint')}
          </p>
          <label className="flex flex-col gap-1">
            <span>{t('import.pickFile')}</span>
            <input
              type="file"
              data-testid="import-file"
              // Android knows no type for these endings and would grey the files out.
              {...(IS_APP
                ? {}
                : { accept: mode === 'restore' ? '.lernpaket' : '.apkg,.colpkg,.zip,.lernpaket' })}
              className="ka-input"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void analyse(file);
              }}
            />
          </label>
          <div className="flex justify-end">
            <button type="button" className="ka-btn ka-btn--secondary" onClick={onClose}>
              {t('common.cancel')}
            </button>
          </div>
        </>
      )}

      {state.step === 'analysing' && (
        <>
          <p role="status">{t('import.analysing')}</p>
          <div className="flex justify-end">
            <button
              type="button"
              className="ka-btn ka-btn--secondary"
              onClick={() => abort.current?.abort()}
            >
              {t('common.cancel')}
            </button>
          </div>
        </>
      )}

      {state.step === 'analysed' && (
        <AnalysisView
          analysis={state.analysis}
          mode={mode}
          decks={decks}
          options={options}
          resume={stopped?.file === state.file.name ? stopped : null}
          onOptions={setOptions}
          onStart={() => start(state.file, state.analysis)}
          onCancel={onClose}
        />
      )}

      {state.step === 'backup' && (
        <div className="flex flex-col gap-3" data-testid="import-backup-step">
          <p>{t('import.backupFirst.body')}</p>
          {state.failed && (
            <p role="alert" className="text-sm text-danger">
              {t('backup.failed')}
            </p>
          )}
          {state.busy ? (
            <p role="status" className="text-sm">
              {t('backup.preparing')}
            </p>
          ) : (
            <div className="flex flex-wrap justify-end gap-2">
              <button
                type="button"
                data-testid="import-skip-backup"
                className="ka-btn ka-btn--secondary"
                onClick={() => void run(state.file)}
              >
                {t('import.backupFirst.skip')}
              </button>
              <button
                type="button"
                data-testid="import-backup-first"
                className="ka-btn ka-btn--primary"
                onClick={() => void backupFirst(state.file, state.analysis)}
              >
                {t('import.backupFirst.now')}
              </button>
            </div>
          )}
        </div>
      )}

      {state.step === 'running' && (
        <div className="flex flex-col gap-3" data-testid="import-progress">
          <p role="status">
            {state.cancelling
              ? t('import.cancelling')
              : state.progress
                ? t(`import.phase.${state.progress.phase}`, {
                    done: state.progress.done,
                    total: state.progress.total,
                  })
                : t('import.starting')}
          </p>
          <p className="text-sm text-muted">{t('import.keepOpen')}</p>
          <div className="flex justify-end">
            <button
              type="button"
              data-testid="import-cancel"
              className="ka-btn ka-btn--secondary"
              disabled={state.cancelling}
              onClick={() => {
                setState({ ...state, cancelling: true });
                abort.current?.abort();
              }}
            >
              {t('common.cancel')}
            </button>
          </div>
        </div>
      )}

      {state.step === 'report' && (
        <>
          <ImportReportView run={state.report} {...(copy ? { copy } : {})} />
          <div className="flex flex-wrap justify-end gap-2">
            {state.report.report.aborted && (
              <button
                type="button"
                data-testid="import-again"
                className="ka-btn ka-btn--secondary"
                onClick={() => setState({ step: 'pick' })}
              >
                {t('import.again')}
              </button>
            )}
            <button
              type="button"
              data-testid="import-done"
              className="ka-btn ka-btn--primary"
              onClick={onClose}
            >
              {t('import.close')}
            </button>
          </div>
        </>
      )}

      {state.step === 'stopped' && (
        <>
          <p role="status" data-testid="import-stopped">
            {t('import.stopped')}
          </p>
          <div className="flex flex-wrap justify-end gap-2">
            <button
              type="button"
              data-testid="import-again"
              className="ka-btn ka-btn--secondary"
              onClick={() => setState({ step: 'pick' })}
            >
              {t('import.again')}
            </button>
            <button type="button" className="ka-btn ka-btn--primary" onClick={onClose}>
              {t('import.close')}
            </button>
          </div>
        </>
      )}

      {state.step === 'error' && (
        <>
          <p role="alert" className="text-danger" data-testid="import-error">
            {t(`import.error.${state.code}`)}
          </p>
          <div className="flex flex-wrap justify-end gap-2">
            <button
              type="button"
              className="ka-btn ka-btn--secondary"
              onClick={() => setState({ step: 'pick' })}
            >
              {t('import.otherFile')}
            </button>
            <button type="button" className="ka-btn ka-btn--primary" onClick={onClose}>
              {t('import.close')}
            </button>
          </div>
        </>
      )}
    </div>
  );
}

const COUNT_KEYS = [
  'decks',
  'notes',
  'cards',
  'logs',
  'media',
  'sources',
  'glossaryEntries',
] as const;

function AnalysisView({
  analysis,
  mode,
  decks,
  options,
  resume,
  onOptions,
  onStart,
  onCancel,
}: {
  analysis: ImportAnalysis;
  mode: 'import' | 'restore';
  decks: readonly Deck[];
  options: ImportOptions;
  resume: Stopped | null;
  onOptions: Dispatch<SetStateAction<ImportOptions>>;
  onStart: () => void;
  onCancel: () => void;
}) {
  const { t } = useTranslation();
  const backup = analysis.format === 'lernpaket' && analysis.kind === 'backup';
  const { counts, space } = analysis;
  // '' = replacing is chosen, but no deck yet
  const [target, setTarget] = useState<ReplaceTarget | null>(null);
  const canReplace = mode === 'import' && !backup && !!analysis.contents && decks.length > 0;
  const replacing = canReplace && target !== null;
  // false until it is on screen what was deleted here before
  const [deletedReady, setDeletedReady] = useState(!analysis.contents);
  const [updateReady, setUpdateReady] = useState(!analysis.contents?.offer);
  const { contents, current } = useLocalContents(analysis, decks);
  const tight = space.availableBytes !== null && space.availableBytes < space.neededBytes;
  return (
    <>
      <div className="flex flex-col gap-2" data-testid="import-analysis">
        {backup && <p className="font-medium">{t('import.restoreLabel')}</p>}
        {mode === 'restore' && !backup && (
          <p role="alert" className="text-sm text-danger">
            {t('import.notABackup')}
          </p>
        )}
        <ul className="flex flex-col gap-1 text-sm">
          {COUNT_KEYS.filter((key) => counts[key] !== undefined).map((key) => (
            <li key={key} className="flex justify-between gap-3">
              <span>{t(`import.count.${key}`)}</span>
              <span className="tabular-nums" data-testid={`import-count-${key}`}>
                {counts[key]}
              </span>
            </li>
          ))}
        </ul>
        {analysis.hints.length > 0 && (
          <ul className="flex flex-col gap-1 text-sm text-secondary" data-testid="import-hints">
            {analysis.hints.map((h) => (
              <li key={h.code}>{t(`import.hint.${h.code}`, { count: h.count })}</li>
            ))}
          </ul>
        )}
        <p className="text-sm text-muted">
          {t('import.space', { size: megabytes(space.neededBytes) })}
        </p>
        {tight && (
          <p role="alert" className="text-sm text-danger">
            {t('import.error.not_enough_space')}
          </p>
        )}
      </div>
      {canReplace && analysis.contents && (
        <ImportTarget
          contents={analysis.contents}
          decks={decks}
          onChange={(next) => {
            setTarget(next);
            const {
              replaceDeckId: _deck,
              replaceSettings: _settings,
              restoreDeleted: _restore,
              update: _update,
              ...rest
            } = options;
            void _update;
            void _deck;
            void _settings;
            void _restore;
            onOptions(
              next && next.deckId !== ''
                ? { ...rest, replaceDeckId: next.deckId, replaceSettings: next.settings }
                : rest,
            );
          }}
        />
      )}
      {!replacing && contents?.offer && (
        <ImportUpdate
          contents={contents}
          offer={contents.offer}
          decks={decks}
          initial={resume?.update ?? null}
          onChange={(update, ready) => {
            setUpdateReady(ready);
            onOptions(({ update: _update, ...rest }) => {
              void _update;
              return update ? { ...rest, update } : rest;
            });
          }}
        />
      )}
      {!replacing && contents && (
        <ImportDeleted
          contents={contents}
          decks={decks}
          initial={resume?.deleted ?? null}
          onChange={(choice, ready) => {
            setDeletedReady(ready);
            // the counting takes a moment, other options may have changed meanwhile
            onOptions(({ restoreDeleted: _restore, ...rest }) => {
              void _restore;
              return choice ? { ...rest, restoreDeleted: choice } : rest;
            });
          }}
        />
      )}
      {analysis.format === 'anki' && !replacing && (
        <fieldset className="flex flex-col gap-2">
          <legend className="font-medium">{t('import.options')}</legend>
          <label className="flex items-start gap-2">
            <input
              type="checkbox"
              data-testid="import-option-parent"
              checked={options.underParentDeck}
              onChange={(e) => onOptions({ ...options, underParentDeck: e.target.checked })}
            />
            <span>{t('import.option.parent')}</span>
          </label>
          <label className="flex items-start gap-2">
            <input
              type="checkbox"
              data-testid="import-option-keep"
              checked={options.keepLocalChanges}
              onChange={(e) => onOptions({ ...options, keepLocalChanges: e.target.checked })}
            />
            <span>{t('import.option.keepLocal')}</span>
          </label>
        </fieldset>
      )}
      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" className="ka-btn ka-btn--secondary" onClick={onCancel}>
          {t('common.cancel')}
        </button>
        <button
          type="button"
          data-testid="import-start"
          className="ka-btn ka-btn--primary"
          disabled={replacing ? !target.ready : !deletedReady || !updateReady || !current}
          onClick={onStart}
        >
          {backup
            ? t('import.startRestore')
            : replacing
              ? t('import.target.start')
              : t('import.start')}
        </button>
      </div>
    </>
  );
}
