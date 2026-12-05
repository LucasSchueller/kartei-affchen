import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { Link, useBlocker, useParams, useSearch } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { renderMarkdown } from '@kartei/content';
import { KarteiError, type ErrorCode } from '@kartei/core';
import {
  createSessionController,
  type ControllerState,
  type RatingButton,
  type SessionController,
  type SessionNotice,
  type StudyEntry,
} from '@kartei/session';
import { ErrorPanel } from '../errors/ErrorPanel';
import { logger } from '../errors/logger';
import { useStore } from '../store/StoreProvider';
import { useLive } from '../store/useLive';
import { cardFaces } from './cardFaces';
import { formatInterval } from './interval';

const UNDO_KEY = 'Z';

type Selection = 'all' | 'mistakes' | undefined;

function Markdown({ source }: { source: string }) {
  const html = useMemo(() => renderMarkdown(source), [source]);
  // renderMarkdown sanitizes its output (A6), so injecting it is safe here.
  return <div className="markdown" dangerouslySetInnerHTML={{ __html: html }} />;
}

function CardView({ entry, revealed }: { entry: StudyEntry; revealed: boolean }) {
  const { t } = useTranslation();
  const faces = cardFaces(entry.note, entry.card);
  if (!faces) {
    return <p role="alert">{t('study.unsupported')}</p>;
  }
  return (
    <div className="flex flex-col gap-3" data-testid="study-card">
      <section aria-label={t('study.front')}>
        <Markdown source={faces.front} />
      </section>
      {revealed && (
        <section
          aria-label={t('study.back')}
          className="border-t border-stone-300 pt-3"
          data-testid="study-back"
        >
          <Markdown source={faces.back} />
        </section>
      )}
    </div>
  );
}

function codeError(code: ErrorCode): KarteiError {
  return new KarteiError(code, 'study session error');
}

/** Remaining time as m:ss; re-renders every second while mounted. */
function useNow(active: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    setNow(Date.now());
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [active]);
  return now;
}

function clockText(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const seconds = String(total % 60).padStart(2, '0');
  return `${Math.floor(total / 60)}:${seconds}`;
}

function Notice({ notice }: { notice: SessionNotice | null }) {
  const { t } = useTranslation();
  if (!notice) return null;
  return (
    <p role="status" className="rounded border border-amber-300 bg-amber-50 p-3 text-sm">
      {t(`study.notice.${notice}`)}
    </p>
  );
}

function UndoButton({
  controller,
  disabled,
  onUndone,
}: {
  controller: SessionController;
  disabled: boolean;
  onUndone: (done: boolean) => void;
}) {
  const { t } = useTranslation();
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={() => {
        void controller.undo().then(onUndone);
      }}
      className="rounded border border-stone-400 px-3 py-1 hover:bg-stone-100 disabled:opacity-50"
    >
      {t('study.undo')} <kbd className="text-xs text-stone-500">{UNDO_KEY}</kbd>
    </button>
  );
}

function RatingButtons({
  buttons,
  blocked,
  onRate,
}: {
  buttons: readonly RatingButton[];
  blocked: boolean;
  onRate: (value: number) => void;
}) {
  const { t } = useTranslation();
  return (
    <div className="flex flex-wrap gap-2">
      {buttons.map((button) => {
        const interval = button.preview
          ? formatInterval(Date.parse(button.preview.due) - Date.now())
          : undefined;
        return (
          <button
            key={button.value}
            type="button"
            disabled={blocked}
            onClick={() => onRate(button.value)}
            className="flex min-w-24 flex-1 flex-col items-center rounded border border-stone-400 px-3 py-2 hover:bg-stone-100 disabled:opacity-50"
          >
            <span className="font-medium">{t(button.labelKey)}</span>
            <span className="text-sm text-stone-600">
              {interval ? t(`study.interval.${interval.unit}`, { count: interval.count }) : ''}
            </span>
            <kbd className="text-xs text-stone-500">{button.key}</kbd>
          </button>
        );
      })}
    </div>
  );
}

function Progress({ state }: { state: Extract<ControllerState, { status: 'active' }> }) {
  const { t } = useTranslation();
  // In failure rounds "5 of 5" would be wrong: show the round and the open failures instead.
  if (state.round > 0) {
    return (
      <p className="text-sm text-stone-600" data-testid="study-progress">
        {t('study.round', { round: state.round })}
        {' · '}
        {t('study.openFailures', { count: state.openFailures })}
      </p>
    );
  }
  return (
    <p className="text-sm text-stone-600" data-testid="study-progress">
      {t('study.progress', {
        position: Math.min(state.progress.done + 1, state.progress.total),
        total: state.progress.total,
      })}
    </p>
  );
}

function Waiting({
  state,
  controller,
  onUndone,
}: {
  state: Extract<ControllerState, { status: 'waiting' }>;
  controller: SessionController;
  onUndone: (done: boolean) => void;
}) {
  const { t } = useTranslation();
  const dueAt = Date.parse(state.nextDueAt);
  const now = useNow(true);
  const interval = formatInterval(dueAt - now);
  const blocked = state.saveError !== null;

  useEffect(() => {
    // Wake up when the wait ends (capped so a long timer cannot overflow).
    const wait = Math.min(Math.max(0, dueAt - Date.now()) + 50, 2_000_000_000);
    const id = window.setTimeout(() => controller.tick(), wait);
    return () => window.clearTimeout(id);
  }, [controller, dueAt]);

  useEffect(() => {
    // Safety net: the screen never stays at 0:00 (a tick may have arrived during another save).
    if (now >= dueAt) controller.tick();
  }, [controller, dueAt, now]);

  return (
    <div className="flex flex-col gap-3 rounded border border-stone-200 p-4">
      <p role="status">
        {t('study.nextCard', {
          interval: t(`study.interval.${interval.unit}`, { count: interval.count }),
        })}
      </p>
      <p className="font-mono" data-testid="study-countdown">
        {t('study.countdown', { time: clockText(dueAt - now) })}
      </p>
      {state.openFailures > 0 && (
        <p className="text-sm text-stone-600">
          {t('study.openFailures', { count: state.openFailures })}
        </p>
      )}
      <Notice notice={state.notice} />
      {blocked && <p className="text-sm">{t('study.saveBlocked')}</p>}
      <div>
        <UndoButton
          controller={controller}
          disabled={!state.canUndo || blocked}
          onUndone={onUndone}
        />
      </div>
    </div>
  );
}

function SessionView({
  controller,
  color,
}: {
  controller: SessionController;
  color: string | undefined;
}) {
  const { t } = useTranslation();
  const state = useSyncExternalStore(
    (listener) => controller.subscribe(listener),
    () => controller.getState(),
  );
  const [undone, setUndone] = useState(false);

  // Announce only if the undo was really executed and saved.
  const markUndone = (done: boolean): void => setUndone(done);

  const hasUnsaved = (): boolean => {
    const live = controller.getState();
    return (
      (live.status === 'active' || live.status === 'waiting' || live.status === 'finished') &&
      live.saveError !== null
    );
  };
  useBlocker({
    shouldBlockFn: () => hasUnsaved() && !window.confirm(t('study.leaveUnsaved')),
    enableBeforeUnload: hasUnsaved,
  });

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const target = e.target;
      if (target instanceof HTMLElement && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      // Reads the live state, not a render snapshot: effects may lag behind fast key presses.
      const live = controller.getState();
      if (e.key === 'z' || e.key === 'Z') {
        if (live.status === 'active' || live.status === 'waiting' || live.status === 'finished') {
          if (live.canUndo && live.saveError === null) {
            e.preventDefault();
            void controller.undo().then(markUndone);
          }
        }
        return;
      }
      if (live.status !== 'active') return;
      if (e.key === ' ' || e.key === 'Enter') {
        // A focused link, button or field handles its own activation.
        if (target instanceof HTMLElement && target.closest('a, button, summary, [role="button"]'))
          return;
        e.preventDefault();
        setUndone(false);
        controller.reveal();
        return;
      }
      if (!live.revealed || live.saveError !== null) return;
      const button = live.buttons.find((b) => b.key === e.key);
      if (button) {
        setUndone(false);
        void controller.rate(button.value);
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // markUndone only reads the controller, which is the effect's single dependency.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [controller]);

  const errorCode = state.status === 'error' ? state.code : null;
  const saveError =
    state.status === 'active' || state.status === 'waiting' || state.status === 'finished'
      ? state.saveError
      : null;
  const errorObject = useMemo(() => (errorCode ? codeError(errorCode) : null), [errorCode]);
  const saveErrorObject = useMemo(() => (saveError ? codeError(saveError) : null), [saveError]);

  return (
    <>
      {/* Always mounted so screen readers announce the text when it appears. */}
      <p role="status" aria-live="polite" className="text-sm text-stone-600">
        {undone ? t('study.undone') : ''}
      </p>
      {state.status === 'loading' && <p role="status">{t('store.loading')}</p>}
      {state.status === 'error' && errorObject && (
        <ErrorPanel
          error={errorObject}
          lead={t('study.error')}
          {...(state.retryable ? { onRetry: () => void controller.open() } : {})}
        />
      )}
      {state.status === 'resumeOffer' && (
        <div
          role="dialog"
          aria-labelledby="study-resume-title"
          className="flex flex-col gap-3 rounded border border-stone-300 bg-white p-4"
        >
          <h3 id="study-resume-title" className="text-lg font-semibold">
            {t('study.resume.title')}
          </h3>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => void controller.resume()}
              className="rounded bg-amber-700 px-3 py-2 text-white hover:bg-amber-800"
            >
              {t('study.resume.continue', { position: state.position, total: state.total })}
            </button>
            <button
              type="button"
              onClick={() => void controller.restart()}
              className="rounded border border-stone-400 px-3 py-2 hover:bg-stone-100"
            >
              {t('study.resume.restart')}
            </button>
          </div>
        </div>
      )}
      {state.status === 'finished' && (
        <div role="status" className="flex flex-col gap-2 rounded border border-stone-200 p-4">
          <h3 className="text-xl font-semibold">{t('study.doneTitle')}</h3>
          <p>
            {state.rated === 0
              ? t('study.nothingDue')
              : t('study.doneBody', { count: state.rated })}
          </p>
          {state.failed > 0 && <p>{t('study.failedCount', { count: state.failed })}</p>}
          <Notice notice={state.notice} />
          {saveError && saveErrorObject && (
            <ErrorPanel
              error={saveErrorObject}
              lead={t('study.saveFailed')}
              onRetry={() => void controller.retrySave()}
            />
          )}
          <div>
            <UndoButton
              controller={controller}
              disabled={!state.canUndo || state.saveError !== null}
              onUndone={markUndone}
            />
          </div>
        </div>
      )}
      {state.status === 'waiting' && (
        <>
          {saveError && saveErrorObject && (
            <ErrorPanel
              error={saveErrorObject}
              lead={t('study.saveFailed')}
              onRetry={() => void controller.retrySave()}
            />
          )}
          <Waiting state={state} controller={controller} onUndone={markUndone} />
        </>
      )}
      {state.status === 'active' && (
        <div
          className="flex flex-col gap-4 rounded border border-l-8 border-stone-200 bg-white p-4"
          style={{ borderLeftColor: state.entry.deck.color ?? color }}
        >
          <Progress state={state} />
          <CardView entry={state.entry} revealed={state.revealed} />
          <Notice notice={state.notice} />
          {saveErrorObject && (
            <ErrorPanel
              error={saveErrorObject}
              lead={t('study.saveFailed')}
              onRetry={() => void controller.retrySave()}
            />
          )}
          {saveError !== null && <p className="text-sm">{t('study.saveBlocked')}</p>}
          {!state.revealed ? (
            <button
              type="button"
              onClick={() => {
                setUndone(false);
                controller.reveal();
              }}
              className="rounded bg-amber-700 px-3 py-2 text-white hover:bg-amber-800"
            >
              {t('study.reveal')}
            </button>
          ) : (
            <RatingButtons
              buttons={state.buttons}
              blocked={saveError !== null}
              onRate={(value) => {
                setUndone(false);
                void controller.rate(value);
              }}
            />
          )}
          <div>
            <UndoButton
              controller={controller}
              disabled={!state.canUndo || saveError !== null}
              onUndone={markUndone}
            />
          </div>
          <p className="text-xs text-stone-500">{t('study.shortcuts')}</p>
        </div>
      )}
    </>
  );
}

const SELECTIONS: readonly { value: Selection; label: string }[] = [
  { value: undefined, label: 'study.quick.preset' },
  { value: 'all', label: 'study.quick.all' },
  { value: 'mistakes', label: 'study.quick.mistakes' },
];

export function StudyPage() {
  const { t } = useTranslation();
  const { deckId } = useParams({ from: '/study/$deckId' });
  const { selection } = useSearch({ from: '/study/$deckId' });
  const store = useStore();
  const deck = useLive((s) => s.decks.get(deckId), [deckId]);

  // One controller per mounted page, deck and quick choice. Created in an effect so that a
  // disposed controller (React strict mode, navigation) is never reused.
  const [controller, setController] = useState<SessionController | null>(null);
  useEffect(() => {
    const created = createSessionController({
      store,
      rootDeckId: deckId,
      logger,
      ...(selection ? { selection } : {}),
    });
    setController(created);
    void created.open();
    return () => {
      created.dispose();
      setController(null);
    };
  }, [store, deckId, selection]);

  const deckValue = deck.status === 'ready' ? deck.value : undefined;
  const color = deckValue?.color ?? '#d6d3d1';

  return (
    <section className="flex flex-col gap-4">
      <Link to="/decks" className="text-amber-800 underline">
        {t('common.back')}
      </Link>
      {deck.status === 'ready' && !deckValue && <p>{t('deck.notFound')}</p>}
      {deckValue && (
        <h2
          className="rounded border-b-4 pb-1 text-2xl font-semibold"
          style={{ borderBottomColor: color }}
        >
          {t('study.title', { name: deckValue.name })}
        </h2>
      )}
      <nav aria-label={t('study.quick.label')} className="flex flex-wrap gap-3 text-sm">
        {SELECTIONS.map((choice) => (
          <Link
            key={choice.value ?? 'preset'}
            to="/study/$deckId"
            params={{ deckId }}
            search={choice.value ? { selection: choice.value } : {}}
            activeOptions={{ includeSearch: true }}
            className={
              choice.value === selection
                ? 'font-semibold text-stone-900 underline'
                : 'text-amber-800 underline'
            }
          >
            {t(choice.label)}
          </Link>
        ))}
      </nav>
      {controller && <SessionView controller={controller} color={deckValue?.color} />}
    </section>
  );
}
