import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { Link, useBlocker, useParams, useSearch } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { renderMarkdown } from '@kartei/content';
import {
  Icon,
  Progress as ProgressBar,
  RatingButtonView,
  RatingGroup,
  ratingTones,
} from '@kartei/ui';
import { cardRefFor, parseFields, type CardFaces } from '@kartei/card-types';
import { KarteiError, type Card, type ErrorCode, type Note } from '@kartei/core';
import {
  createSessionController,
  type ControllerState,
  type RatingButton,
  type SessionController,
  type SessionNotice,
  type StudyEntry,
} from '@kartei/session';
import { ErrorPanel } from '../errors/ErrorPanel';
import { Mascot } from '../theme/mascot';
import { logger } from '../errors/logger';
import { useStore } from '../store/StoreProvider';
import { useLive } from '../store/useLive';
import { cardTypeRegistry } from '../card-types/registry';
import { logActionError } from '../errors/logAction';
import { formatInterval } from './interval';
import { useReportStudyRunning } from '../offline/studyGate';

const UNDO_KEY = 'Z';

type Selection = 'all' | 'mistakes' | undefined;

function Markdown({ source }: { source: string }) {
  const html = useMemo(() => renderMarkdown(source), [source]);
  // renderMarkdown sanitizes its output (A6), so injecting it is safe here.
  return <div className="markdown" dangerouslySetInnerHTML={{ __html: html }} />;
}

/** Faces of a card via its type definition; undefined for unknown types or invalid fields (the UI shows a notice). */
function facesOf(note: Note, card: Card): CardFaces | undefined {
  const def = cardTypeRegistry.get(note.type);
  if (!def) return undefined;
  try {
    const fields = parseFields(def, note.fields, note.typeVersion);
    const ref = cardRefFor(def, fields, card.ordinal) ?? { key: '', ordinal: card.ordinal };
    return def.faces(fields, ref);
  } catch (err) {
    logActionError('study', err);
    return undefined;
  }
}

function CardView({ entry, revealed }: { entry: StudyEntry; revealed: boolean }) {
  const { t } = useTranslation();
  const faces = facesOf(entry.note, entry.card);
  if (!faces) {
    return <p role="alert">{t('study.unsupported')}</p>;
  }
  return (
    <div className="flex flex-col gap-4" data-testid="study-card">
      <section aria-label={t('study.front')} className="text-[26px] leading-snug font-semibold">
        <Markdown source={faces.front} />
      </section>
      {revealed && (
        <section
          aria-label={t('study.back')}
          className="border-t border-line pt-4 text-secondary"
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
    <p role="status" className="ka-notice ka-notice--warning">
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
      className="ka-btn ka-btn--glass ka-btn--compact"
    >
      <Icon name="undo" size={16} />
      {t('study.undo')} <kbd className="hidden text-xs text-muted md:inline">{UNDO_KEY}</kbd>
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
  const tones = ratingTones(buttons.length);
  return (
    <RatingGroup count={buttons.length} label={t('study.rating.groupLabel')}>
      {buttons.map((button, index) => {
        const interval = button.preview
          ? formatInterval(Date.parse(button.preview.due) - Date.now())
          : undefined;
        return (
          <RatingButtonView
            key={button.value}
            tone={tones[index] ?? 'neutral'}
            name={t(button.labelKey)}
            interval={
              interval ? t(`study.interval.${interval.unit}`, { count: interval.count }) : ''
            }
            disabled={blocked}
            onClick={() => onRate(button.value)}
          >
            <kbd className="sr-only">{button.key}</kbd>
          </RatingButtonView>
        );
      })}
    </RatingGroup>
  );
}

function Progress({ state }: { state: Extract<ControllerState, { status: 'active' }> }) {
  const { t } = useTranslation();
  // In failure rounds "5 of 5" would be wrong: show the round and the open failures instead.
  if (state.round > 0) {
    return (
      <p className="flex-1 text-sm font-medium" data-testid="study-progress">
        {t('study.round', { round: state.round })}
        {' · '}
        {t('study.openFailures', { count: state.openFailures })}
      </p>
    );
  }
  return (
    <div className="flex flex-1 flex-col gap-2">
      <p className="text-sm font-medium text-secondary" data-testid="study-progress">
        {t('study.progress', {
          position: Math.min(state.progress.done + 1, state.progress.total),
          total: state.progress.total,
        })}
      </p>
      <ProgressBar
        label={t('study.progressLabel')}
        done={state.progress.done}
        total={state.progress.total}
      />
    </div>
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
    <div className="ka-glass flex flex-col items-center gap-3 px-5 py-6 text-center">
      <Mascot mood="rest" size={140} label={t('aeffchen.rest')} />
      <p role="status">
        {t('study.nextCard', {
          interval: t(`study.interval.${interval.unit}`, { count: interval.count }),
        })}
      </p>
      <p className="font-mono" data-testid="study-countdown">
        {t('study.countdown', { time: clockText(dueAt - now) })}
      </p>
      {state.openFailures > 0 && (
        <p className="text-sm text-muted">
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
  // Holds back update and install hints until the session is over (focus mode).
  useReportStudyRunning(
    state.status === 'loading' ||
      state.status === 'active' ||
      state.status === 'waiting' ||
      state.status === 'resumeOffer',
  );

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
      <p role="status" aria-live="polite" className="text-sm text-muted">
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
        <div role="dialog" aria-labelledby="study-resume-title" className="ka-dialog max-w-none">
          <h3 id="study-resume-title" className="text-lg font-semibold">
            {t('study.resume.title')}
          </h3>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => void controller.resume()}
              className="ka-btn ka-btn--primary ka-btn--l"
            >
              {t('study.resume.continue', { position: state.position, total: state.total })}
            </button>
            <button
              type="button"
              onClick={() => void controller.restart()}
              className="ka-btn ka-btn--secondary"
            >
              {t('study.resume.restart')}
            </button>
          </div>
        </div>
      )}
      {state.status === 'finished' && (
        <div
          role="status"
          className="ka-glass flex flex-col items-center gap-2 px-5 py-6 text-center"
        >
          <Mascot mood="celebrate" size={150} label={t('aeffchen.celebrate')} />
          <h3 className="text-[32px] leading-tight font-semibold">{t('study.doneTitle')}</h3>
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
        <div className="flex flex-col gap-6">
          <div className="flex items-center justify-between gap-3">
            <Progress state={state} />
            <Mascot mood="focus" size={32} />
          </div>
          <div
            className="ka-glass ka-study-card flex flex-col justify-center gap-4 border-l-8 px-6 py-10"
            style={{ borderLeftColor: state.entry.deck.color ?? color }}
          >
            <CardView entry={state.entry} revealed={state.revealed} />
          </div>
          <Notice notice={state.notice} />
          {saveErrorObject && (
            <ErrorPanel
              error={saveErrorObject}
              lead={t('study.saveFailed')}
              onRetry={() => void controller.retrySave()}
            />
          )}
          {saveError !== null && <p className="text-sm">{t('study.saveBlocked')}</p>}
          <p className="hidden text-xs text-muted md:block">{t('study.shortcuts')}</p>
          <div aria-hidden="true" className="h-56" />
          <div className="ka-dock" data-testid="study-dock">
            {!state.revealed ? (
              <button
                type="button"
                onClick={() => {
                  setUndone(false);
                  controller.reveal();
                }}
                className="ka-btn ka-btn--primary ka-btn--l"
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
            <div className="flex justify-center">
              <UndoButton
                controller={controller}
                disabled={!state.canUndo || saveError !== null}
                onUndone={markUndone}
              />
            </div>
          </div>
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
  // Focus mode: the app header is hidden by CSS while this page is mounted.
  useEffect(() => {
    document.documentElement.dataset['focus'] = 'study';
    return () => {
      delete document.documentElement.dataset['focus'];
    };
  }, []);

  const [menuOpen, setMenuOpen] = useState(false);

  return (
    <section className="flex flex-col gap-6">
      <div className="flex items-center gap-3">
        <Link
          to="/decks"
          aria-label={t('common.back')}
          className="ka-btn ka-btn--glass ka-btn--icon"
        >
          <Icon name="left" />
        </Link>
        {deckValue ? (
          <h2 className="min-w-0 flex-1 truncate text-lg font-semibold">
            {t('study.title', { name: deckValue.name })}
          </h2>
        ) : (
          <span className="flex-1" />
        )}
        <div
          className="relative"
          onKeyDown={(e) => {
            if (e.key === 'Escape') setMenuOpen(false);
          }}
        >
          <button
            type="button"
            aria-expanded={menuOpen}
            aria-label={t('study.quick.label')}
            className="ka-btn ka-btn--glass ka-btn--icon"
            onClick={() => setMenuOpen((v) => !v)}
          >
            <Icon name="sliders" />
          </button>
          {menuOpen && (
            <nav aria-label={t('study.quick.label')} className="ka-menu">
              {SELECTIONS.map((choice) => (
                <Link
                  key={choice.value ?? 'preset'}
                  to="/study/$deckId"
                  params={{ deckId }}
                  search={choice.value ? { selection: choice.value } : {}}
                  activeOptions={{ includeSearch: true }}
                  className="ka-menu__item"
                  onClick={() => setMenuOpen(false)}
                >
                  {t(choice.label)}
                </Link>
              ))}
            </nav>
          )}
        </div>
      </div>
      {deck.status === 'ready' && !deckValue && <p>{t('deck.notFound')}</p>}
      {controller && <SessionView controller={controller} color={deckValue?.color} />}
    </section>
  );
}
