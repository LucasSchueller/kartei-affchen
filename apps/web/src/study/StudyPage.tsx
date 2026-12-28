import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Link, useBlocker, useNavigate, useParams, useSearch } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import {
  Icon,
  Progress as ProgressBar,
  RatingButtonView,
  RatingGroup,
  ratingTones,
  type IconName,
} from '@kartei/ui';
import type { SuggestedRating } from '@kartei/card-types';
import { KarteiError, type ErrorCode, type Id } from '@kartei/core';
import {
  createSessionController,
  type ControllerState,
  type RateDetail,
  type RatingButton,
  type SessionController,
  type SessionNotice,
  type StudyEntry,
} from '@kartei/session';
import { activatesItself, inOpenMenu, isTyping } from '../a11y/keys';
import { shortcutsStore } from '../a11y/shortcutsStore';
import { motionAllowed } from '../theme/motionAllowed';
import { moveInCard, moveInRatings } from './cardKeys';
import { ErrorPanel } from '../errors/ErrorPanel';
import { Mascot } from '../theme/mascot';
import { MonkeySaying } from '../theme/Saying';
import { logger } from '../errors/logger';
import { useStore } from '../store/StoreProvider';
import { linkedCardsFor } from '../links/data';
import { useLive } from '../store/useLive';
import type { RevealDetail } from '../card-types/types';
import { CardStage } from './CardStage';
import { useCardTap } from './useCardTap';
import { ScratchPad } from './ScratchPad';
import { MarkToggle } from './MarkToggle';
import { RunningMarkNote } from './RunningMarkNote';
import { MARKED_LIST } from './marked';
import { CardMenu, LeechHint } from './CardMenu';
import { SessionDone } from './SessionDone';
import { STREAK_FROM, useStreak, type LastStep } from './streak';
import { CardExit } from './CardExit';
import { Runner } from './Runner';
import { StreakCheer } from './StreakCheer';
import { recommendedValue, resolveCard } from './resolveCard';
import { formatInterval } from './interval';
import { useReportStudyRunning } from '../offline/studyGate';
import { GentleEnd } from '../planning/GentleEnd';
import { PomodoroBreak } from '../planning/PomodoroBreak';
import { PomodoroClock } from '../planning/PomodoroClock';
import { useStudyOptions } from '../planning/useStudyOptions';
import { usePageTitle } from '../pageTitle';
import { noteOfList } from './noteList';

const UNDO_KEY = 'Z';

type Selection = 'all' | 'mistakes' | undefined;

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
        void undoRating(controller).then(onUndone);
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
  recommended,
  onRate,
}: {
  buttons: readonly RatingButton[];
  blocked: boolean;
  recommended: number | undefined;
  onRate: (value: number) => void;
}) {
  const { t } = useTranslation();
  const tones = ratingTones(buttons.length);
  return (
    <>
      <RatingGroup
        count={buttons.length}
        label={t('study.rating.groupLabel')}
        recommended={recommended}
        recommendedDescription={t('study.rating.recommended')}
      >
        {buttons.map((button, index) => {
          const interval = button.preview
            ? formatInterval(Date.parse(button.preview.due) - Date.now())
            : undefined;
          return (
            <RatingButtonView
              key={button.value}
              value={button.value}
              tone={tones[index] ?? 'neutral'}
              name={t(button.labelKey)}
              interval={
                interval ? t(`study.interval.${interval.unit}`, { count: interval.count }) : ''
              }
              disabled={blocked}
              onClick={() => onRate(button.value)}
            >
              <kbd className="sr-only">{button.key}</kbd>
              <kbd aria-hidden="true" className="ka-key">
                {button.key}
              </kbd>
            </RatingButtonView>
          );
        })}
      </RatingGroup>
      {buttons.length === 2 && (
        <p className="text-center text-xs text-muted">{t('study.rating.partialHint')}</p>
      )}
    </>
  );
}

/** Open failures and open learning steps, counted separately (ADR 0013 section 1). */
function OpenCounts({ failures, steps }: { failures: number; steps: number }) {
  const { t } = useTranslation();
  const parts: string[] = [];
  if (failures > 0 || steps === 0) parts.push(t('study.openFailures', { count: failures }));
  if (steps > 0) parts.push(t('study.openSteps', { count: steps }));
  return <>{parts.join(' · ')}</>;
}

function Progress({ state }: { state: Extract<ControllerState, { status: 'active' }> }) {
  const { t } = useTranslation();
  // In failure rounds "5 of 5" would be wrong: show the round and the open failures instead.
  if (state.round > 0) {
    return (
      <p className="flex-1 text-sm font-medium" data-testid="study-progress">
        {t(state.openSteps > 0 ? 'study.roundRepeat' : 'study.round', { round: state.round })}
        {' · '}
        <OpenCounts failures={state.openFailures} steps={state.openSteps} />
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
      <Runner done={state.progress.done} total={state.progress.total}>
        <ProgressBar
          label={t('study.progressLabel')}
          done={state.progress.done}
          total={state.progress.total}
        />
      </Runner>
    </div>
  );
}

/** Progress, streak and card menu. Stays mounted from card to card, so its changes can move. */
function StudyHeader({
  controller,
  state,
  streak,
  onSetAside,
}: {
  controller: SessionController;
  state: ActiveState;
  /** Cards known in a row; shown from `STREAK_FROM` on. */
  streak: number;
  onSetAside: () => void;
}) {
  const { t } = useTranslation();
  return (
    <div className="flex items-center justify-between gap-3">
      <Progress state={state} />
      {streak >= STREAK_FROM && (
        <span
          key={streak}
          className="ka-pill ka-streak"
          data-heat={streak >= 10 ? 2 : streak >= 5 ? 1 : 0}
          data-testid="study-streak"
        >
          <Icon name="flame" size={16} />
          {/* On a phone the progress needs the room: only the number is visible there. */}
          <span aria-hidden="true" className="sm:hidden">
            {streak}
          </span>
          <span className="sr-only sm:not-sr-only">{t('study.streak', { count: streak })}</span>
        </span>
      )}
      {state.round > 0 && <Mascot mood="focus" size={32} />}
      <MarkToggle key={`mark:${state.entry.card.id}`} cardId={state.entry.card.id} />
      <CardMenu
        key={entryKey(state.entry)}
        controller={controller}
        entry={state.entry}
        disabled={state.saveError !== null}
        onSetAside={onSetAside}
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
    <div className="ka-glass ka-pop-in flex flex-col items-center gap-3 px-5 py-6 text-center">
      <Mascot mood="rest" size={140} label={t('aeffchen.rest')} className="ka-aeffchen--breathe" />
      <MonkeySaying pool="wait" />
      <p role="status">
        {t('study.nextCard', {
          interval: t(`study.interval.${interval.unit}`, { count: interval.count }),
        })}
      </p>
      <p className="font-mono" data-testid="study-countdown">
        {t('study.countdown', { time: clockText(dueAt - now) })}
      </p>
      {state.openFailures + state.openSteps > 0 && (
        <p className="text-sm text-muted">
          <OpenCounts failures={state.openFailures} steps={state.openSteps} />
        </p>
      )}
      <Notice notice={state.notice} />
      {blocked && <p className="text-sm">{t('study.saveBlocked')}</p>}
      <div className="flex flex-wrap justify-center gap-2">
        <button
          type="button"
          disabled={blocked}
          onClick={() => void controller.pull()}
          className="ka-btn ka-btn--primary"
        >
          {t('study.wait.pull')}
        </button>
        <button
          type="button"
          disabled={blocked}
          onClick={() => void controller.end()}
          className="ka-btn ka-btn--secondary"
        >
          {t('study.wait.end')}
        </button>
        <UndoButton
          controller={controller}
          disabled={!state.canUndo || blocked}
          onUndone={onUndone}
        />
      </div>
    </div>
  );
}

function RoundBreak({
  state,
  controller,
  onUndone,
}: {
  state: Extract<ControllerState, { status: 'roundBreak' }>;
  controller: SessionController;
  onUndone: (done: boolean) => void;
}) {
  const { t } = useTranslation();
  const blocked = state.saveError !== null;
  return (
    <div
      role="dialog"
      aria-labelledby="study-round-title"
      className="ka-glass ka-pop-in flex flex-col items-center gap-3 px-5 py-6 text-center"
    >
      <Mascot
        mood="encourage"
        size={120}
        label={t('aeffchen.encourage')}
        className="ka-aeffchen--breathe"
      />
      <MonkeySaying pool="round" />
      <h3 id="study-round-title" className="text-lg font-semibold">
        {t('study.roundBreak.title', { round: state.round, count: state.count })}
      </h3>
      <p className="text-sm text-muted">
        <OpenCounts failures={state.openFailures} steps={state.openSteps} />
      </p>
      <p className="text-sm text-muted">{t('study.roundBreak.hint')}</p>
      <Notice notice={state.notice} />
      {blocked && <p className="text-sm">{t('study.saveBlocked')}</p>}
      <div className="flex flex-wrap justify-center gap-2">
        <button
          type="button"
          disabled={blocked}
          onClick={() => void controller.continueRound()}
          data-enter=""
          className="ka-btn ka-btn--primary ka-btn--l"
        >
          {t('study.roundBreak.continue')}
        </button>
        <button
          type="button"
          disabled={blocked}
          onClick={() => void controller.end()}
          className="ka-btn ka-btn--secondary"
        >
          {t('study.roundBreak.done')}
        </button>
        <UndoButton
          controller={controller}
          disabled={!state.canUndo || blocked}
          onUndone={onUndone}
        />
      </div>
    </div>
  );
}

type ActiveState = Extract<ControllerState, { status: 'active' }>;

const undoing = new WeakSet<SessionController>();

/** Undo; ratings pressed while it is still saving are held back (the controller drops them). */
async function undoRating(controller: SessionController) {
  undoing.add(controller);
  try {
    return await controller.undo();
  } finally {
    undoing.delete(controller);
  }
}

let controllerCounter = 0;
const controllerKeys = new WeakMap<SessionController, number>();

function controllerKey(controller: SessionController): number {
  let n = controllerKeys.get(controller);
  if (n === undefined) {
    n = ++controllerCounter;
    controllerKeys.set(controller, n);
  }
  return n;
}

let entryCounter = 0;
const entryKeys = new WeakMap<StudyEntry, number>();

/** Unique per displayed card (also when undo or a failure round shows the same card again). */
function entryKey(entry: StudyEntry): string {
  let n = entryKeys.get(entry);
  if (n === undefined) {
    n = ++entryCounter;
    entryKeys.set(entry, n);
  }
  return `${entry.card.id}:${n}`;
}

/**
 * The running card with its dock. Mounted with a key per showing, so everything the card type
 * view reports (suggestion, response, marked sub-items, reveal signal) starts fresh.
 */
function ActiveSession({
  controller,
  state,
  color,
  last,
  saveErrorObject,
  onAction,
  onRated,
  onDismiss,
  onUndone,
}: {
  controller: SessionController;
  state: ActiveState;
  color: string | undefined;
  last: LastStep;
  saveErrorObject: KarteiError | null;
  onAction: () => void;
  onRated: (known: boolean) => void;
  onDismiss: () => void;
  onUndone: (done: boolean) => void;
}) {
  const { t } = useTranslation();
  const { entry } = state;
  const resolved = useMemo(() => resolveCard(entry), [entry]);
  // Fixed for this showing: rating this card must not start its entrance again.
  // An undo shows its card before it reports back, so the running undo is asked directly.
  const [entrance] = useState<LastStep>(() => (undoing.has(controller) ? 'undo' : last));
  const [revealSignal, setRevealSignal] = useState(0);
  const [suggested, setSuggested] = useState<SuggestedRating | undefined>(undefined);
  // Refs are written before the controller call, so a fast key press already sees them.
  const suggestedRef = useRef<SuggestedRating | undefined>(undefined);
  const responseRef = useRef<Readonly<Record<string, unknown>> | undefined>(undefined);
  const failedRef = useRef<readonly string[]>([]);
  const ratedRef = useRef(false);
  const saveError = state.saveError;
  const view = resolved.kind === 'ok' ? resolved.view : undefined;
  const ownReveal = resolved.kind === 'ok' && resolved.Review !== undefined;

  const onReveal = useCallback(
    (detail?: RevealDetail) => {
      suggestedRef.current = detail?.suggested;
      responseRef.current = detail?.response;
      setSuggested(detail?.suggested);
      controller.reveal();
    },
    [controller],
  );
  const onFailedSubItemsChange = useCallback((ids: readonly string[]) => {
    failedRef.current = ids;
  }, []);

  const rate = useCallback(
    (value: number) => {
      if (undoing.has(controller)) return;
      onAction();
      // One rating per showing: a double tap is ignored by the controller and must not count.
      const live = controller.getState();
      const button =
        live.status === 'active' ? live.buttons.find((b) => b.value === value) : undefined;
      if (button && !ratedRef.current) {
        ratedRef.current = true;
        onRated(button.grade > 1);
      }
      const detail: RateDetail = {
        ...(failedRef.current.length > 0 ? { failedSubItems: failedRef.current } : {}),
        ...(responseRef.current ? { response: responseRef.current } : {}),
      };
      void controller.rate(value, detail);
    },
    [controller, onAction, onRated],
  );

  // The primary action: a type view with its own `Review` runs its reveal logic and calls
  // `onReveal`; the default view is revealed directly.
  const primary = useCallback(() => {
    onAction();
    if (ownReveal) setRevealSignal((n) => n + 1);
    else controller.reveal();
  }, [controller, onAction, ownReveal]);

  const tap = useCardTap(resolved, state.revealed, primary);

  const cardRef = useRef<HTMLDivElement>(null);
  const dockRef = useRef<HTMLDivElement>(null);
  const navigate = useNavigate();
  const noteId = entry.note.id;

  // A long question can push the answer below the fold.
  useEffect(() => {
    if (!state.revealed) return;
    // A card that shows its result in place says so and is not scrolled away.
    if (cardRef.current?.querySelector('[data-answer-in-place]')) return;
    cardRef.current
      ?.querySelector('[data-answer]')
      ?.scrollIntoView?.({ block: 'nearest', behavior: motionAllowed() ? 'smooth' : 'auto' });
  }, [state.revealed]);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const target = e.target;
      // Reads the live state, not a render snapshot: effects may lag behind fast key presses.
      const live = controller.getState();
      if (e.defaultPrevented || live.status !== 'active') return;
      // The only shortcut that also works while typing an answer.
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !live.revealed) {
        e.preventDefault();
        if (!e.repeat) primary();
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey || inOpenMenu(target)) return;
      if (isTyping(target)) {
        // Back to the shortcuts without a mouse.
        if (e.key === 'Escape' && target instanceof HTMLElement) target.blur();
        return;
      }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        if (cardRef.current && moveInCard(cardRef.current, e.key === 'ArrowDown' ? 1 : -1))
          e.preventDefault();
        return;
      }
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        if (!live.revealed || !dockRef.current || target instanceof HTMLMediaElement) return;
        e.preventDefault();
        moveInRatings(dockRef.current, live.buttons, e.key === 'ArrowRight' ? 1 : -1);
        return;
      }
      if (e.key === ' ' || e.key === 'Enter') {
        // A focused link, button or field handles its own activation.
        if (activatesItself(target)) return;
        // Space ticks a focused answer option, Enter checks the card.
        if (e.key === ' ' && target instanceof HTMLInputElement) return;
        e.preventDefault();
        // A held key must not run through one card after the other.
        if (e.repeat) return;
        if (!live.revealed) {
          primary();
        } else if (e.key === 'Enter' && live.saveError === null) {
          const value = recommendedValue(live.buttons, suggestedRef.current);
          if (value !== undefined) rate(value);
        }
        return;
      }
      if (e.repeat || live.saveError !== null) return;
      if (e.key === 'e' || e.key === 'E') {
        e.preventDefault();
        void navigate({ to: '/notes/$noteId', params: { noteId } });
        return;
      }
      if (!live.revealed) return;
      const button = live.buttons.find((b) => b.key === e.key);
      if (button) rate(button.value);
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [controller, primary, rate, navigate, noteId]);

  return (
    <div className="flex flex-col gap-6">
      <div className="relative">
        <div
          ref={cardRef}
          data-entrance={entrance ?? undefined}
          {...tap.handlers}
          className={`ka-glass ka-study-card ${tap.className} flex flex-col justify-center gap-4 border-l-8 px-6 py-10`}
          style={{ borderLeftColor: entry.deck.color ?? color }}
        >
          <CardStage
            entry={entry}
            resolved={resolved}
            mode={state.mode}
            revealed={state.revealed}
            revealSignal={revealSignal}
            onReveal={onReveal}
            onFailedSubItemsChange={onFailedSubItemsChange}
          />
        </div>
        <CardExit entrance={entrance} />
      </div>
      <ScratchPad />
      {state.revealed && <LeechHint entry={entry} />}
      <Notice notice={state.notice} />
      {saveErrorObject && (
        <ErrorPanel
          error={saveErrorObject}
          lead={t('study.saveFailed')}
          onRetry={() => void controller.retrySave()}
        />
      )}
      {saveError !== null && <p className="text-sm">{t('study.saveBlocked')}</p>}
      {state.canDismiss && (
        <div className="flex flex-col items-center gap-1 text-center">
          <p className="text-sm text-muted">{t('study.dismiss.hint')}</p>
          <button
            type="button"
            disabled={saveError !== null}
            onClick={() => {
              onDismiss();
              void controller.dismiss();
            }}
            className="ka-btn ka-btn--glass ka-btn--compact"
          >
            {t('study.dismiss.action')}
          </button>
        </div>
      )}
      <button
        type="button"
        onClick={() => shortcutsStore.set(true)}
        className="ka-link ka-btn-text ka-keyboard-only items-center gap-2 self-start text-sm"
      >
        {t('shortcuts.show')}
        <kbd aria-hidden="true" className="ka-key">
          {'?'}
        </kbd>
      </button>
      <div aria-hidden="true" className="h-56" />
      <p role="status" className="sr-only">
        {state.revealed ? t('study.revealed') : ''}
      </p>
      <div ref={dockRef} className="ka-dock ka-dock--study" data-testid="study-dock">
        {!state.revealed ? (
          <button type="button" onClick={primary} className="ka-btn ka-btn--primary ka-btn--l">
            {t(view?.revealLabelKey ?? 'study.reveal')}
            <kbd aria-hidden="true" className="ka-key">
              {t('shortcuts.key.space')}
            </kbd>
          </button>
        ) : (
          <RatingButtons
            buttons={state.buttons}
            blocked={saveError !== null}
            recommended={recommendedValue(state.buttons, suggested)}
            onRate={rate}
          />
        )}
        <div className="flex justify-center">
          <UndoButton
            controller={controller}
            disabled={!state.canUndo || saveError !== null}
            onUndone={onUndone}
          />
        </div>
      </div>
    </div>
  );
}

function SessionView({
  controller,
  deckId,
  selection,
  list,
  singleNote,
  color,
}: {
  controller: SessionController;
  deckId: Id;
  selection: Selection;
  list: string | undefined;
  singleNote: boolean;
  color: string | undefined;
}) {
  const { t } = useTranslation();
  const { streak, last, add: addToStreak, undo: undoStreak, settle } = useStreak();
  // Answers from here on belong to this session (rewards at the end).
  const [since] = useState(() => new Date().toISOString());
  const state = useSyncExternalStore(
    (listener) => controller.subscribe(listener),
    () => controller.getState(),
  );
  const [undone, setUndone] = useState(false);
  const paused =
    state.status === 'waiting' || state.status === 'roundBreak' || state.status === 'break';
  useEffect(() => {
    if (paused) settle();
  }, [paused, settle]);
  // Tells "stopped before the first rating" from "there was nothing to study".
  const [hadCards, setHadCards] = useState(false);
  if (state.status === 'active' && !hadCards) setHadCards(true);
  // Holds back update and install hints until the session is over (focus mode).
  useReportStudyRunning(
    state.status === 'loading' ||
      state.status === 'active' ||
      state.status === 'waiting' ||
      state.status === 'roundBreak' ||
      state.status === 'break' ||
      state.status === 'resumeOffer',
  );

  const setAside = useCallback(() => addToStreak(null), [addToStreak]);

  // Announce only if the undo was really executed and saved.
  const markUndone = (done: boolean): void => {
    setUndone(done);
    if (done) undoStreak();
  };

  const hasUnsaved = (): boolean => {
    const live = controller.getState();
    return (
      (live.status === 'active' ||
        live.status === 'waiting' ||
        live.status === 'roundBreak' ||
        live.status === 'finished') &&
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
      if (isTyping(target)) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      // Reads the live state, not a render snapshot: effects may lag behind fast key presses.
      const live = controller.getState();
      if (e.key === 'z' || e.key === 'Z') {
        if (
          live.status === 'active' ||
          live.status === 'waiting' ||
          live.status === 'roundBreak' ||
          live.status === 'finished'
        ) {
          if (live.canUndo && live.saveError === null) {
            e.preventDefault();
            void undoRating(controller).then(markUndone);
          }
        }
        return;
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // markUndone only calls stable setters, so the controller is the single dependency.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [controller]);

  const errorCode = state.status === 'error' ? state.code : null;
  const saveError =
    state.status === 'active' ||
    state.status === 'waiting' ||
    state.status === 'roundBreak' ||
    state.status === 'finished'
      ? state.saveError
      : null;
  const errorObject = useMemo(() => (errorCode ? codeError(errorCode) : null), [errorCode]);
  const saveErrorObject = useMemo(() => (saveError ? codeError(saveError) : null), [saveError]);

  return (
    <>
      {/* Always mounted so screen readers announce the text when it appears. */}
      <p role="status" aria-live="polite" className="text-sm text-muted">
        {undone
          ? t(controller.getLastUndo() === 'cardAction' ? 'study.cardMenu.undone' : 'study.undone')
          : ''}
      </p>
      <PomodoroClock controller={controller} />
      <GentleEnd controller={controller} />
      {state.status === 'break' && <PomodoroBreak state={state} controller={controller} />}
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
              data-enter=""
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
        <SessionDone
          deckId={deckId}
          rated={state.rated}
          failed={state.failed}
          stopped={hadCards && state.rated === 0}
          bestStreak={streak.best}
          since={since}
          selection={selection}
          cardList={list !== undefined}
          markedOnly={list === MARKED_LIST}
          singleNote={singleNote}
          undo={
            <UndoButton
              controller={controller}
              disabled={!state.canUndo || state.saveError !== null}
              onUndone={markUndone}
            />
          }
        >
          <Notice notice={state.notice} />
          {saveError && saveErrorObject && (
            <ErrorPanel
              error={saveErrorObject}
              lead={t('study.saveFailed')}
              onRetry={() => void controller.retrySave()}
            />
          )}
        </SessionDone>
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
      {state.status === 'roundBreak' && (
        <>
          {saveError && saveErrorObject && (
            <ErrorPanel
              error={saveErrorObject}
              lead={t('study.saveFailed')}
              onRetry={() => void controller.retrySave()}
            />
          )}
          <RoundBreak state={state} controller={controller} onUndone={markUndone} />
        </>
      )}
      {state.status === 'active' && (
        <div className="flex flex-col gap-6">
          <StudyHeader
            controller={controller}
            state={state}
            streak={streak.current}
            onSetAside={setAside}
          />
          <RunningMarkNote key={`note:${entryKey(state.entry)}`} cardId={state.entry.card.id} />
          <div className="relative">
            <ActiveSession
              key={entryKey(state.entry)}
              controller={controller}
              state={state}
              color={color}
              last={last}
              saveErrorObject={saveErrorObject}
              onAction={() => setUndone(false)}
              onRated={addToStreak}
              onDismiss={settle}
              onUndone={markUndone}
            />
            {last === 'known' && <StreakCheer streak={streak.current} />}
          </div>
        </div>
      )}
    </>
  );
}

const SELECTIONS: readonly { value: Selection; label: string; icon: IconName }[] = [
  { value: undefined, label: 'study.quick.preset', icon: 'sliders' },
  { value: 'all', label: 'study.quick.all', icon: 'stacks' },
  { value: 'mistakes', label: 'study.quick.mistakes', icon: 'repeat' },
];

export function StudyPage() {
  const { t } = useTranslation();
  const { deckId } = useParams({ from: '/study/$deckId' });
  const { selection, list } = useSearch({ from: '/study/$deckId' });
  const store = useStore();
  // Budget-limited store, card list of an exam or prework session, and the timer (ADR 0019).
  const options = useStudyOptions(store, deckId, list);
  const deck = useLive((s) => s.decks.get(deckId), [deckId]);

  // One controller per mounted page, deck and quick choice. Created in an effect so that a
  // disposed controller (React strict mode, navigation) is never reused.
  const [controller, setController] = useState<SessionController | null>(null);
  useEffect(() => {
    if (!options) return;
    const created = createSessionController({
      store: options.store,
      rootDeckId: deckId,
      logger,
      linkedCards: linkedCardsFor(options.store),
      pomodoro: options.pomodoro,
      ...(options.cardList ? { cardList: options.cardList } : {}),
      ...(options.cardListKind ? { cardListKind: options.cardListKind } : {}),
      ...(selection ? { selection } : {}),
    });
    setController(created);
    void created.open();
    return () => {
      created.dispose();
      setController(null);
    };
  }, [options, deckId, selection]);

  const deckValue = deck.status === 'ready' ? deck.value : undefined;
  usePageTitle(deckValue && t('study.title', { name: deckValue.name }));
  // Focus mode: the app header is hidden by CSS while this page is mounted.
  useEffect(() => {
    document.documentElement.dataset['focus'] = 'study';
    return () => {
      delete document.documentElement.dataset['focus'];
    };
  }, []);

  const [menuOpen, setMenuOpen] = useState(false);
  // A single card is started from the card list, so that is the way back.
  const singleNote = noteOfList(list) !== undefined;

  return (
    <section className="flex flex-col gap-6">
      <div className="flex items-center gap-3">
        <Link
          {...(singleNote ? { to: '/decks/$deckId', params: { deckId } } : { to: '/decks' })}
          aria-label={t(singleNote ? 'note.backToDeck' : 'common.back')}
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
                  <Icon name={choice.icon} size={20} />
                  {t(choice.label)}
                </Link>
              ))}
              <Link
                to="/study/$deckId"
                params={{ deckId }}
                search={{ list: MARKED_LIST }}
                activeOptions={{ includeSearch: true }}
                className="ka-menu__item"
                onClick={() => setMenuOpen(false)}
              >
                <Icon name="flag" size={20} />
                {t('study.quick.marked')}
              </Link>
              <Link to="/zu-zweit/$deckId" params={{ deckId }} className="ka-menu__item">
                <Icon name="arrowLeftRight" size={20} />
                {t('pair.menu')}
              </Link>
            </nav>
          )}
        </div>
      </div>
      {deck.status === 'ready' && !deckValue && <p>{t('deck.notFound')}</p>}
      {controller && (
        <SessionView
          // A quick choice starts another session: streak and end screen start fresh.
          key={controllerKey(controller)}
          controller={controller}
          deckId={deckId}
          selection={selection}
          list={list}
          singleNote={singleNote}
          color={deckValue?.color}
        />
      )}
    </section>
  );
}
