import {
  KarteiError,
  archivedDeckIds,
  cardIdFor,
  isKarteiError,
  newId,
  toKarteiError,
  type Card,
  type CardSchedule,
  type Deck,
  type ErrorCode,
  type Id,
  type IsoDateTime,
  type KarteiStore,
  type Note,
  type PresetSettings,
  type ReviewLog,
} from '@kartei/core';
import type { Logger } from '@kartei/log';
import {
  applyReview,
  compareLogs,
  effectiveLogs,
  previewReview,
  recomputeSchedule,
  snapshotFromSettings,
  studyDay,
  studyDayStart,
  type DayOptions,
  type Grade,
} from '@kartei/scheduler';
import { dispatch, replay, undo as undoEvent } from './engine.js';
import {
  dayOptionsOf,
  buildSessionPlan,
  planFromCardList,
  loadStudyContext,
  selectCards,
  sessionConfigFrom,
  settingsOf,
  type StudyContext,
} from './plan.js';
import { isFailure, ratingOptions } from './rating.js';
import {
  breakDue,
  extendBreak as extendBreakOf,
  pomodoroConfigFrom,
  remainingMs,
  resumeTimer,
  skipBreak as skipBreakOf,
  startBreak,
  startWork,
  type PomodoroState,
} from './timer.js';
import { MAX_LINKED_PER_FAIL } from './types.js';
import { restoreSession, toSnapshot, type RestoreResult } from './snapshot.js';
import type { ReviewMode, Session, SessionConfig, SessionEvent, SessionState } from './types.js';

export interface SessionControllerOptions {
  store: KarteiStore;
  rootDeckId: Id;
  clock?: () => Date;
  random?: () => number;
  logger?: Logger;
  /** Replaces `selection` of the resolved root settings for new plans of this controller only. */
  selection?: PresetSettings['selection'];
  /**
   * Study exactly these cards in this order instead of a selection (exam study, prework; ADR 0019
   * sections 5 and 6). Ratings are `offSchedule`; they count for FSRS as `offScheduleRunsAffectFsrs`
   * says. A stored session of the normal selection is not offered for resuming, and vice versa.
   */
  cardList?: readonly Id[];
  /**
   * Kind of the card list. Lists with a kind keep their own stored session, so an interrupted
   * one is never offered to another list of the same root deck.
   */
  cardListKind?: string;
  /**
   * Linked cards of a card (ADR 0019 section 3), best first. Only used when the preset has
   * `studyLinkedOnFail`. Without it nothing changes. A failing lookup is ignored.
   */
  linkedCards?: (cardId: Id) => Promise<readonly Id[]>;
  /** Runs the Pomodoro timer of the preset (`timer`); off by default (ADR 0019 section 7). */
  pomodoro?: boolean;
}

export interface StudyEntry {
  card: Card;
  note: Note;
  deck: Deck;
  settings: PresetSettings;
  /** Sub-items marked in the last effective log of the card (undone ratings do not count). */
  previousFailedSubItems: readonly string[];
}

/** What a card type view reports with a rating (ADR 0010 section 2). */
export interface RateDetail {
  failedSubItems?: readonly string[];
  response?: Readonly<Record<string, unknown>>;
}

export interface RatingButton {
  value: number;
  grade: Grade;
  labelKey: string;
  key: string;
  /** Schedule after this rating; null when the session does not count for FSRS or on failure. */
  preview: CardSchedule | null;
}

export type SessionNotice = 'removedCard' | 'snapshotFailed';

/** Fields every state with a running session carries (undo, save errors, hints). */
interface Running {
  canUndo: boolean;
  /** Code of the last failed save; the same rating is repeated by `retrySave`. */
  saveError: ErrorCode | null;
  notice: SessionNotice | null;
}

export type ControllerState =
  | { status: 'loading' }
  | { status: 'error'; code: ErrorCode; retryable: boolean }
  | { status: 'resumeOffer'; position: number; total: number; startedAt: IsoDateTime }
  | ({
      status: 'active';
      entry: StudyEntry;
      mode: ReviewMode;
      revealed: boolean;
      buttons: readonly RatingButton[];
      /** done = distinct cards rated at least once, total = plan size minus removed cards. */
      progress: { done: number; total: number };
      /** 0 = first pass, n = n-th failure round (`endOfRun`). */
      round: number;
      /** Failed cards that still have to come back (queue, retry list, waiting). */
      openFailures: number;
      /** Passed cards that come back only because their FSRS learning step is not over. */
      openSteps: number;
      /** Failures of the shown card in this session; from 3 on `dismiss` is offered. */
      failuresOfCurrent: number;
      canDismiss: boolean;
    } & Running)
  | ({
      status: 'waiting';
      nextDueAt: IsoDateTime;
      openFailures: number;
      openSteps: number;
    } & Running)
  /** Between two rounds: "continue" or "done for today" (ADR 0013 section 2). */
  | ({
      status: 'roundBreak';
      round: number;
      /** Cards of the coming round, including those that wait for their step. */
      count: number;
      openFailures: number;
      openSteps: number;
    } & Running)
  /** Pomodoro break between two cards (ADR 0019 section 7). `remainingMs` 0: waiting for "continue". */
  | ({
      status: 'break';
      endsAt: IsoDateTime;
      remainingMs: number;
      progress: { done: number; total: number };
    } & Running)
  | ({ status: 'finished'; rated: number; failed: number } & Running);

export interface SessionController {
  getState(): ControllerState;
  subscribe(l: () => void): () => void;
  /** Loads, offers resuming an interrupted session, otherwise starts a new plan. */
  open(): Promise<void>;
  resume(): Promise<void>;
  /** Starts a new plan (from the resume offer, the finished screen or any running session). */
  restart(): Promise<void>;
  reveal(): void;
  rate(value: number, detail?: RateDetail): Promise<void>;
  /** Repeats the pending save of the last rating or undo (same log, ADR 0009 section 2). */
  retrySave(): Promise<void>;
  /** Resolves to true only if the undo was executed and saved. */
  undo(): Promise<boolean>;
  /** Call when the wait of the `waiting` state is over (also harmless earlier). */
  tick(): void;
  /** "Show anyway": brings the earliest waiting card forward (state `waiting`). */
  pull(): Promise<void>;
  /** Takes the shown card out for today after repeated failures (`canDismiss`). */
  dismiss(): Promise<void>;
  /** Pauses the shown card (`suspended`) and takes it out of the session, without a rating.
   * False if nothing was done, for example while another action is running. */
  suspendCurrent(): Promise<boolean>;
  /** Buries the shown card until the next study day and takes it out of the session. */
  buryCurrent(): Promise<boolean>;
  /** What the last successful `undo` took back. */
  getLastUndo(): 'rating' | 'cardAction' | null;
  /** Leaves the break before a failure round. */
  continueRound(): Promise<void>;
  end(): Promise<void>;
  /** Pomodoro: ends or skips the break; the next answer time starts after it. */
  skipBreak(): Promise<void>;
  /** Pomodoro: break plus 5 minutes. */
  extendBreak(): Promise<void>;
  /** Current timer state (null without timer). */
  getTimer(): PomodoroState | null;
  dispose(): void;
}

type CardPatch = Parameters<KarteiStore['cards']['update']>[1];

interface CardWrite {
  cardId: Id;
  patch: CardPatch;
}

/** A save that is not yet fully applied; retried with the same log id and card values. */
interface Pending {
  kind: 'rate' | 'undo' | 'cardAction';
  /** Review or undo log; absent for suspend/bury, which write no log. */
  entry?: {
    log: ReviewLog;
    before: CardSchedule;
    after: CardSchedule;
    /** Only counted ratings change the card state; others skip the compare-and-set repair. */
    touchesSchedule: boolean;
  };
  /** Card fields written after the log (suspend, bury and their undo). */
  writes: CardWrite[];
  /** The card the action is about; a missing card here removes it from the session. */
  cardId: Id;
  /** record: log not stored yet; recompute: log stored, state must be recomputed; then writes. */
  stage: 'record' | 'recompute' | 'write';
  gone: boolean;
  apply: (s: Session, gone: boolean) => Session;
}

interface SessionMeta {
  id: Id;
  startedAt: IsoDateTime;
  studyDay: string;
  extra: Readonly<Record<string, unknown>>;
  /** failedEver of the previous run, kept until the first rating (see `createSessionController`). */
  inheritedFailed: readonly Id[];
  timer: PomodoroState | null;
}

const NOOP_LOGGER: Logger = {
  debug: () => undefined,
  info: () => undefined,
  warn: () => undefined,
  error: () => undefined,
  child: () => NOOP_LOGGER,
};

/** Failures of one card in a session after which "done for today" is offered (ADR 0013). */
export const DISMISS_AFTER_FAILURES = 3;

/** The study day after `day` ('YYYY-MM-DD'). */
function nextDay(day: string): string {
  const [y, m, d] = day.split('-').map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10);
}

const settingsCache = new WeakMap<StudyContext, Map<Id, PresetSettings>>();
function settingsFor(c: StudyContext): Map<Id, PresetSettings> {
  let m = settingsCache.get(c);
  if (!m) {
    m = settingsOf(c);
    settingsCache.set(c, m);
  }
  return m;
}

const sameId = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();

/**
 * Async session controller with the `useSyncExternalStore` contract (ADR 0008 section 1,
 * ADR 0009 section 2). Order of writes per rating: log (with state compare-and-set), engine
 * event, snapshot. A failed write keeps the rating as `pending` and repeats exactly this log.
 *
 * Decisions beyond the ADRs:
 * - Interrupted sessions count for `mistakes` / `lastRun`: the snapshot's `failedEver` is read
 *   whether the run was finished or abandoned. A new session inherits the previous list until
 *   its first rating, so opening and leaving it unrated does not erase the list.
 * - A snapshot without any rating is not offered for resuming (a new plan starts).
 * - While a save is pending, `rate` repeats the pending log (the new value is ignored), and
 *   `undo` and `end` are refused.
 * - Undo of a rating that did not count for FSRS leaves the card state untouched.
 * - Rating from a deleted card (`cards.get` empty) writes no log, it only removes the card.
 * - Settings and decks come from the context loaded at `open`; card and note are re-read per card.
 */
export function createSessionController(o: SessionControllerOptions): SessionController {
  const { store, rootDeckId } = o;
  // Card-list sessions get their own record so they never replace the resumable normal session
  // of the same root deck (and vice versa). Derived, so it is stable across reloads.
  const listKey = o.cardListKind ? `session:card-list:${o.cardListKind}` : 'session:card-list';
  const storeKey: Id = o.cardList ? cardIdFor(rootDeckId, listKey) : rootDeckId;
  const clock = o.clock ?? (() => new Date());
  const random = o.random ?? Math.random;
  const log = o.logger ?? NOOP_LOGGER;
  const listeners = new Set<() => void>();

  let state: ControllerState = { status: 'loading' };
  let disposed = false;
  let busy = false;
  let tickWanted = false;
  let committing = false;
  /** Highest failure round the user has confirmed (or resumed into); a higher one shows the break. */
  let roundAck = 0;

  let ctx: StudyContext | null = null;
  let config: SessionConfig | null = null;
  let offer: { restored: Extract<RestoreResult, { kind: 'ok' }>; studyDay: string } | null = null;
  let session: Session | null = null;
  let meta: SessionMeta | null = null;
  let pending: Pending | null = null;
  let lastUndo: 'rating' | 'cardAction' | null = null;
  let saveError: ErrorCode | null = null;
  let notice: SessionNotice | null = null;
  let view: { entry: StudyEntry; buttons: readonly RatingButton[]; revealed: boolean } | null =
    null;
  let shownAt = 0;

  const nowIso = (): IsoDateTime => clock().toISOString();

  function set(next: ControllerState): void {
    if (disposed) return;
    state = next;
    for (const l of [...listeners]) l();
  }

  function fail(e: unknown, op: string): void {
    const ke = toKarteiError(e);
    log.error('session operation failed', { op, code: ke.code, err: e });
    set({ status: 'error', code: ke.code, retryable: ke.retryable });
  }

  /** Runs one exclusive operation; unexpected errors end in the `error` state. */
  async function exclusive(op: string, fn: () => Promise<void>): Promise<void> {
    if (busy || disposed) return;
    busy = true;
    try {
      await fn();
    } catch (e) {
      fail(e, op);
    } finally {
      busy = false;
      if (tickWanted && !disposed) {
        tickWanted = false;
        if (state.status === 'waiting') void exclusive('tick', present);
      }
    }
  }

  function failedList(s: SessionState): Id[] {
    if (s.rated === 0 && meta) return [...meta.inheritedFailed];
    const removed = new Set(s.removed);
    return s.failedEver.filter((id) => !removed.has(id));
  }

  /** Cards that still come back, split into failures and passed cards in a learning step. */
  function openOf(s: SessionState): { failures: number; steps: number } {
    const ids = new Set<Id>([...s.queue, ...s.retry, ...s.waiting.map((w) => w.cardId)]);
    const stepIds = new Set(s.pendingSteps);
    let failures = 0;
    let steps = 0;
    for (const id of ids) {
      if (stepIds.has(id)) steps += 1;
      else if ((s.attempts[id] ?? 0) > 0) failures += 1;
    }
    return { failures, steps };
  }

  function emit(): void {
    if (!session) return;
    const s = replay(session);
    const running: Running = {
      canUndo: pending === null && undoEvent(session) !== null,
      saveError,
      notice,
    };
    if (s.status === 'finished') {
      set({ status: 'finished', rated: s.progress.done, failed: failedList(s).length, ...running });
    } else if (meta?.timer?.phase === 'break') {
      const t = meta.timer;
      set({
        status: 'break',
        endsAt: new Date(Date.parse(t.startedAt) + t.lengthMs).toISOString(),
        remainingMs: remainingMs(t, clock()),
        progress: s.progress,
        ...running,
      });
    } else if (s.round > roundAck) {
      const open = openOf(s);
      set({
        status: 'roundBreak',
        round: s.round,
        count: s.queue.length + s.waiting.length,
        openFailures: open.failures,
        openSteps: open.steps,
        ...running,
      });
    } else if (s.status === 'waiting') {
      const open = openOf(s);
      set({
        status: 'waiting',
        nextDueAt: s.nextDueAt as IsoDateTime,
        openFailures: open.failures,
        openSteps: open.steps,
        ...running,
      });
    } else if (view && s.current !== null && s.currentMode !== null) {
      const open = openOf(s);
      const failuresOfCurrent = s.failures[s.current] ?? 0;
      set({
        status: 'active',
        entry: view.entry,
        mode: s.currentMode,
        revealed: view.revealed,
        buttons: view.buttons,
        progress: s.progress,
        round: s.round,
        openFailures: open.failures,
        openSteps: open.steps,
        failuresOfCurrent,
        canDismiss: failuresOfCurrent >= DISMISS_AFTER_FAILURES,
        ...running,
      });
    }
  }

  /** Writes the snapshot. A failure is only a hint: the logs hold every rating (ADR 0009). */
  async function persist(): Promise<void> {
    // After dispose only a rating that is already being saved is finished (ADR 0008).
    if (!session || !meta || (disposed && !committing)) return;
    const s = replay(session);
    const at = nowIso();
    try {
      await store.sessions.put(
        toSnapshot(session, {
          id: meta.id,
          rootDeckId: storeKey,
          status: s.status === 'finished' ? 'finished' : 'active',
          studyDay: meta.studyDay,
          startedAt: meta.startedAt,
          updatedAt: at,
          failedEver: failedList(s),
          timer: meta.timer,
          extra: { ...meta.extra, inheritedFailed: meta.inheritedFailed },
        }),
      );
      if (notice === 'snapshotFailed') notice = null;
    } catch (e) {
      notice = 'snapshotFailed';
      log.warn('session snapshot not saved', { code: toKarteiError(e).code, err: e });
    }
  }

  async function loadEntry(id: Id): Promise<StudyEntry | undefined> {
    if (!ctx) return undefined;
    const card = await store.cards.get(id);
    if (!card) return undefined;
    const note = await store.notes.get(card.noteId);
    if (!note) return undefined;
    const deck = ctx.decks.find((d) => d.id === note.deckId);
    const settings = deck && settingsFor(ctx).get(deck.id);
    if (!deck || !settings) return undefined;
    return { card, note, deck, settings, previousFailedSubItems: await previousFailed(id) };
  }

  /** Marks of the last effective log; a failed read must never stop the session. */
  async function previousFailed(cardId: Id): Promise<readonly string[]> {
    try {
      const logs = effectiveLogs(await store.reviews.listByCard(cardId));
      let last: ReviewLog | undefined;
      for (const l of logs) {
        if (!last || compareLogs(l, last) > 0) last = l;
      }
      return last?.failedSubItems ?? [];
    } catch (e) {
      log.warn('previous sub-item marks not loaded', {
        cardId,
        code: toKarteiError(e).code,
        err: e,
      });
      return [];
    }
  }

  async function makeButtons(
    entry: StudyEntry,
    cfg: SessionConfig,
    counts: boolean,
  ): Promise<RatingButton[]> {
    let previews: Record<Grade, CardSchedule> | null = null;
    if (counts) {
      try {
        previews = await previewReview({
          cardId: entry.card.id,
          before: entry.card.schedule,
          at: nowIso(),
          snapshot: snapshotFromSettings(entry.settings, null, dayFrame()),
        });
      } catch (e) {
        log.warn('rating preview failed', { code: toKarteiError(e).code, err: e });
      }
    }
    return ratingOptions(cfg.ratingScheme).map((opt) => ({
      value: opt.value,
      grade: opt.grade,
      labelKey: opt.labelKey,
      key: opt.key,
      preview: previews?.[opt.grade] ?? null,
    }));
  }

  /** Shows whatever the engine state asks for; skips deleted cards and releases due waiters. */
  async function present(): Promise<void> {
    if (!session || !config) return;
    view = null;
    for (;;) {
      const s = replay(session);
      if (s.status === 'finished') return emit();
      if (meta?.timer?.phase === 'break') return emit();
      // An undo may have taken the session back to an earlier round.
      if (roundAck > s.round) roundAck = s.round;
      if (s.round > roundAck) return emit();
      if (s.status === 'waiting') {
        const next = s.nextDueAt as IsoDateTime;
        if (next <= nowIso()) {
          session = dispatch(session, { type: 'tick', at: nowIso() });
          await persist();
          continue;
        }
        return emit();
      }
      const id = s.current as Id;
      const entry = await loadEntry(id);
      if (!entry) {
        session = dispatch(session, { type: 'remove', cardIds: [id], at: nowIso() });
        notice = 'removedCard';
        log.info('card removed from session', { cardId: id });
        await persist();
        continue;
      }
      view = {
        entry,
        buttons: await makeButtons(entry, config, config.countsForFsrs && !s.added.includes(id)),
        revealed: false,
      };
      shownAt = clock().getTime();
      return emit();
    }
  }

  /**
   * FSRS due time of a learning step that ends before the next study day: such a card comes back
   * in this session (ADR 0013 section 1). Only for `selection: 'due'` and counted ratings.
   */
  function returnAtOf(
    cfg: SessionConfig,
    after: CardSchedule,
    atIso: IsoDateTime,
    counts: boolean,
  ): IsoDateTime | undefined {
    if (cfg.selection !== 'due' || !counts || !ctx) return undefined;
    if (after.status !== 'learning') return undefined;
    const opts = dayFrame();
    const nextStart = studyDayStart(nextDay(studyDay(atIso, opts)), opts);
    return after.due < nextStart && after.due > atIso ? after.due : undefined;
  }

  /**
   * Time zone and day start for the scheduler. The zone is stored in the session snapshot
   * (`extra.timezone`), so resuming and recomputing use the same study day frame.
   */
  function dayFrame(): DayOptions {
    const base = ctx ? dayOptionsOf(ctx) : { timezone: 'UTC', dayStartHour: 4 };
    const stored = meta?.extra['timezone'];
    return { ...base, timezone: typeof stored === 'string' ? stored : base.timezone };
  }

  /** Where the plan came from; a stored session is only offered to the same kind of start. */
  const origin = (): 'list' | 'selection' => (o.cardList ? 'list' : 'selection');

  function timerCfg(settings: PresetSettings): ReturnType<typeof pomodoroConfigFrom> {
    return o.pomodoro ? pomodoroConfigFrom(settings.timer) : null;
  }

  function withSelection(settings: PresetSettings): PresetSettings {
    if (o.cardList) return { ...settings, selection: 'all' };
    return o.selection ? { ...settings, selection: o.selection } : settings;
  }

  async function startNew(inherited: readonly Id[]): Promise<void> {
    const first = await loadStudyContext(store, clock(), { rootDeckId });
    const rootSettings = settingsOf(first).get(rootDeckId);
    if (!rootSettings) throw new KarteiError('not_found', 'Root deck not found');
    const cfg = sessionConfigFrom(withSelection(rootSettings), (message) => log.warn(message));
    ctx =
      cfg.selection === 'mistakes' && cfg.mistakesScope === 'days'
        ? await loadStudyContext(store, clock(), {
            rootDeckId,
            mistakesDays: cfg.mistakesDays ?? 7,
          })
        : first;
    // The plan uses the failure list of the run being replaced (live values, not a stale snapshot).
    ctx = { ...ctx, lastRunFailed: [...inherited] };
    config = cfg;
    const seed = Math.floor(random() * 0x100000000) >>> 0;
    const plan = o.cardList
      ? planFromCardList(o.cardList, ctx, seed)
      : buildSessionPlan(rootDeckId, ctx, cfg, seed);
    const at = nowIso();
    session = { plan, config: cfg, events: [] };
    meta = {
      id: newId(),
      startedAt: at,
      studyDay: studyDay(at, dayOptionsOf(ctx)),
      extra: { timezone: dayOptionsOf(ctx).timezone, origin: origin() },
      inheritedFailed: inherited,
      timer: timerCfg(rootSettings) ? startWork(timerCfg(rootSettings)!, clock()) : null,
    };
    pending = null;
    saveError = null;
    notice = null;
    offer = null;
    roundAck = 0;
    log.info('session started', {
      sessionId: meta.id,
      selection: cfg.selection,
      cards: plan.cardIds.length,
    });
    await persist();
    await present();
  }

  /**
   * Linked cards that may join the failure round: configured, not yet in the session, not
   * suspended, at most 3. A failing lookup never stops the session.
   */
  async function linkedFor(cardId: Id, s: SessionState): Promise<Id[]> {
    if (!o.linkedCards || !config?.studyLinkedOnFail || !session) return [];
    if (s.added.includes(cardId)) return [];
    try {
      const known = new Set<Id>([
        ...session.plan.cardIds,
        ...s.added,
        ...s.removed,
        ...s.dismissed,
        cardId,
      ]);
      const out: Id[] = [];
      for (const id of await o.linkedCards(cardId)) {
        if (out.length >= MAX_LINKED_PER_FAIL) break;
        if (known.has(id)) continue;
        const card = await store.cards.get(id);
        if (!card || card.suspended) continue;
        const deckId = ctx?.notes.find((n) => n.id === card.noteId)?.deckId;
        if (ctx && deckId !== undefined && archivedDeckIds(ctx.decks).has(deckId)) continue;
        known.add(id);
        out.push(id);
      }
      return out;
    } catch (e) {
      log.warn('linked cards not loaded', { cardId, code: toKarteiError(e).code, err: e });
      return [];
    }
  }

  /** Start of the study day after `at`. */
  function nextStudyDayStart(atIso: IsoDateTime): IsoDateTime {
    const opts = dayFrame();
    return studyDayStart(nextDay(studyDay(atIso, opts)), opts);
  }

  /**
   * Related cards to bury with this first counted rating (`buryRelated`, only selection `due`):
   * same note, not rated in this session, not suspended, buried or in a learning step.
   */
  async function relatedOf(card: Card, s: SessionState, atIso: IsoDateTime): Promise<Id[]> {
    try {
      const now = Date.parse(atIso);
      return (await store.cards.listByNotes([card.noteId]))
        .filter(
          (c) =>
            c.id !== card.id &&
            !c.deletedAt &&
            !c.suspended &&
            !(c.buriedUntil !== undefined && Date.parse(c.buriedUntil) > now) &&
            c.schedule.state !== 1 &&
            c.schedule.state !== 3 &&
            s.attempts[c.id] === undefined,
        )
        .map((c) => c.id);
    } catch (e) {
      log.warn('related cards not loaded', {
        cardId: card.id,
        code: toKarteiError(e).code,
        err: e,
      });
      return [];
    }
  }

  /** Writes that lift a bury again; cards changed since (another value) are left alone. */
  async function unburyWrites(
    ids: readonly Id[],
    until: IsoDateTime,
    previous?: IsoDateTime,
  ): Promise<CardWrite[]> {
    const out: CardWrite[] = [];
    for (const cardId of ids) {
      const card = await store.cards.get(cardId);
      if (card?.buriedUntil !== until) continue;
      out.push({ cardId, patch: { buriedUntil: previous } });
    }
    return out;
  }

  /** Suspend or bury the shown card: card field first, then the session event. */
  async function setAside(action: 'suspend' | 'bury'): Promise<boolean> {
    if (!session || state.status !== 'active' || pending) return false;
    if (notice === 'removedCard') notice = null;
    const cardId = replay(session).current as Id;
    const atIso = nowIso();
    const card = await store.cards.get(cardId);
    if (!card) {
      session = dispatch(session, { type: 'remove', cardIds: [cardId], at: atIso });
      notice = 'removedCard';
      await persist();
      await present();
      return false;
    }
    const until = action === 'bury' ? nextStudyDayStart(atIso) : undefined;
    const event: SessionEvent = {
      type: 'setAside',
      cardId,
      at: atIso,
      action,
      ...(until ? { until } : {}),
      ...(until && card.buriedUntil ? { previousBuriedUntil: card.buriedUntil } : {}),
    };
    pending = {
      kind: 'cardAction',
      cardId,
      writes: [{ cardId, patch: until ? { buriedUntil: until } : { suspended: true } }],
      stage: 'write',
      gone: false,
      apply: (cur, gone) =>
        dispatch(cur, gone ? { type: 'remove', cardIds: [cardId], at: atIso } : event),
    };
    log.info('card set aside', { cardId, action });
    await commit();
    return true;
  }

  /** Work time over after a rating: the break starts (ADR 0019 section 7). */
  function checkBreak(): void {
    if (!meta?.timer || !session) return;
    if (replay(session).status === 'finished') return;
    if (breakDue(meta.timer, clock())) meta.timer = startBreak(meta.timer, clock());
  }

  /** Finishes the pending write (record, repair, apply); false if it failed again. */
  async function commit(): Promise<boolean> {
    committing = true;
    try {
      return await commitPending();
    } finally {
      committing = false;
    }
  }

  async function commitPending(): Promise<boolean> {
    const p = pending;
    if (!p || !session) return true;
    const missing = (e: unknown): boolean =>
      isKarteiError(e) && (e.code === 'not_found' || e.code === 'gone');
    try {
      const entry = p.entry;
      if (p.stage === 'record') {
        if (entry) {
          const r = await store.reviews.record(entry.log, entry.after, entry.before);
          if (r === 'gone') p.gone = true;
          p.stage = r === 'stale' && entry.touchesSchedule ? 'recompute' : 'write';
          if (r === 'stale') log.info('card changed elsewhere, recomputing', { cardId: p.cardId });
        }
      }
      if (p.stage === 'recompute' && !p.gone) {
        try {
          const logs = await store.reviews.listByCard(p.cardId);
          await store.cards.setSchedule(p.cardId, await recomputeSchedule(p.cardId, logs));
        } catch (e) {
          if (!missing(e)) throw e;
          p.gone = true;
        }
      }
      p.stage = 'write';
      // Repeating a write is harmless: it sets the same value again.
      for (const w of p.writes) {
        if (p.gone) break;
        try {
          await store.cards.update(w.cardId, w.patch);
        } catch (e) {
          if (!missing(e)) throw e;
          if (w.cardId === p.cardId) p.gone = true;
        }
      }
    } catch (e) {
      const ke = toKarteiError(e);
      saveError = ke.code;
      log.warn('save failed', { code: ke.code, stage: p.stage, cardId: p.cardId, err: e });
      emit();
      return false;
    }
    session = p.apply(session, p.gone);
    if (p.gone) {
      notice = 'removedCard';
      log.info('card gone while saving', { cardId: p.cardId });
    }
    pending = null;
    saveError = null;
    if (p.kind === 'rate') checkBreak();
    await persist();
    await present();
    return true;
  }

  async function open(): Promise<void> {
    set({ status: 'loading' });
    session = null;
    pending = null;
    saveError = null;
    notice = null;
    offer = null;
    const c = await loadStudyContext(store, clock(), { rootDeckId });
    ctx = c;
    const rootSettings = settingsOf(c).get(rootDeckId);
    if (!rootSettings) throw new KarteiError('not_found', 'Root deck not found');
    config = sessionConfigFrom(rootSettings, (message) => log.warn(message));
    const stored = await store.sessions.get(storeKey);
    if (stored) {
      const id = stored['id'];
      const at = nowIso();
      const sessionLogs = typeof id === 'string' ? await store.reviews.listBySession(id) : [];
      const storedOrigin = stored['origin'] === 'list' ? 'list' : 'selection';
      const live = new Set(
        // A card list may span decks outside the root; there every live card counts.
        storedOrigin === 'list'
          ? planFromCardList(
              c.cards.map((card) => card.id),
              c,
              0,
            ).cardIds
          : // Both tiers: a resumed session keeps the tiers it started with, whatever `showTier` says now.
            selectCards(rootDeckId, c, {
              ...config,
              selection: 'all',
              tiers: ['kern', 'vertiefung'],
            }).map((card) => card.id),
      );
      const day = studyDay(at, dayOptionsOf(c));
      const r = restoreSession(stored, { studyDay: day, liveCardIds: live, sessionLogs, at });
      if (r.kind === 'ok' && storedOrigin !== origin()) {
        log.info('stored session of another origin not offered', { origin: storedOrigin });
      } else if (r.kind === 'ok') {
        const s = replay(r.session);
        // Nothing rated yet (or already finished): nothing to resume.
        if (s.status !== 'finished' && s.rated > 0) {
          const studyDayOf = typeof stored['studyDay'] === 'string' ? stored['studyDay'] : day;
          offer = { restored: r, studyDay: studyDayOf };
          set({
            status: 'resumeOffer',
            position: Math.min(s.progress.done + 1, s.progress.total),
            total: s.progress.total,
            startedAt: r.startedAt,
          });
          log.info('resume offered', { sessionId: r.id, added: r.addedFromLogs });
          return;
        }
      } else {
        log.info('stored session discarded', { reason: r.reason });
      }
    }
    await startNew(ctx.lastRunFailed ?? []);
  }

  return {
    getState: () => state,
    subscribe(l) {
      listeners.add(l);
      return () => {
        listeners.delete(l);
      };
    },

    open: () =>
      exclusive('open', async () => {
        if (pending) return;
        await open();
      }),

    resume: () =>
      exclusive('resume', async () => {
        if (!offer || !ctx) return;
        const { restored, studyDay: day } = offer;
        session = restored.session;
        config = restored.session.config;
        meta = {
          id: restored.id,
          startedAt: restored.startedAt,
          studyDay: day,
          extra: restored.extra,
          inheritedFailed: Array.isArray(restored.extra['inheritedFailed'])
            ? restored.extra['inheritedFailed'].filter((x): x is string => typeof x === 'string')
            : [],
          timer: restored.timer
            ? resumeTimer(restored.timer, clock())
            : o.pomodoro && pomodoroConfigFrom(settingsOf(ctx).get(rootDeckId)?.timer)
              ? startWork(pomodoroConfigFrom(settingsOf(ctx).get(rootDeckId)?.timer)!, clock())
              : null,
        };
        offer = null;
        // Resuming mid-round does not show the break again.
        roundAck = replay(restored.session).round;
        log.info('session resumed', { sessionId: restored.id, removed: restored.removed.length });
        await persist();
        await present();
      }),

    restart: () =>
      exclusive('restart', async () => {
        // A pending write must be finished first: restarting would drop the unsaved rating or undo.
        if (state.status === 'loading' || pending) return;
        let inherited: readonly Id[] = [];
        if (offer) inherited = offer.restored.failedEver;
        else if (session) inherited = failedList(replay(session));
        await startNew(inherited);
      }),

    reveal() {
      if (state.status !== 'active' || state.revealed || !view) return;
      view = { ...view, revealed: true };
      emit();
    },

    rate: (value, detail) =>
      exclusive('rate', async () => {
        if (state.status !== 'active' || !state.revealed || !session || !view || !config) return;
        // Only `retrySave` repeats a pending log; a key press never replaces or confirms it.
        if (pending) return;
        const option = ratingOptions(config.ratingScheme).find((x) => x.value === value);
        if (!option) {
          log.warn('unknown rating value ignored', { value });
          return;
        }
        if (notice === 'removedCard') notice = null;
        const s = replay(session);
        const cardId = s.current as Id;
        const mode = s.currentMode as ReviewMode;
        const card = await store.cards.get(cardId);
        if (!card) {
          session = dispatch(session, { type: 'remove', cardIds: [cardId], at: nowIso() });
          notice = 'removedCard';
          await persist();
          await present();
          return;
        }
        const at = clock();
        const atIso = at.toISOString();
        const entry = view.entry;
        const before = card.schedule;
        const snapshot = snapshotFromSettings(entry.settings, null, dayFrame());
        const counts = config.countsForFsrs && !s.added.includes(cardId);
        const after = counts
          ? await applyReview({ cardId, before, grade: option.grade, at: atIso, snapshot })
          : before;
        const failedSubItems = [...new Set(detail?.failedSubItems ?? [])];
        const entryLog: ReviewLog = {
          id: newId(),
          cardId,
          at: atIso,
          rating: option.grade,
          durationMs: Math.max(0, Math.round(at.getTime() - shownAt)),
          mode,
          countedForFsrs: counts,
          kind: 'review',
          sessionId: (meta as SessionMeta).id,
          answer: { scheme: config.ratingScheme, value: option.value },
          ...(failedSubItems.length > 0 ? { failedSubItems } : {}),
          ...(detail?.response ? { response: { ...detail.response } } : {}),
          fsrsBefore: before,
          fsrsAfter: after,
          scheduler: snapshot,
          deviceId: await store.settings.getDeviceId(),
        };
        const returnAt = returnAtOf(config, after, atIso, counts);
        const failed = isFailure(option.grade);
        const addCardIds = failed ? await linkedFor(cardId, s) : [];
        const bury =
          config.selection === 'due' &&
          counts &&
          s.attempts[cardId] === undefined &&
          entry.settings.buryRelated;
        const buriedIds = bury ? await relatedOf(card, s, atIso) : [];
        const until = buriedIds.length > 0 ? nextStudyDayStart(atIso) : undefined;
        const rate: SessionEvent = {
          type: 'rate',
          cardId,
          logId: entryLog.id,
          failed,
          at: atIso,
          ...(returnAt ? { returnAt } : {}),
          ...(addCardIds.length > 0 ? { addCardIds } : {}),
          ...(until ? { buried: { until, cardIds: buriedIds } } : {}),
        };
        pending = {
          kind: 'rate',
          entry: { log: entryLog, before, after, touchesSchedule: counts },
          cardId,
          writes: until
            ? buriedIds.map((id) => ({ cardId: id, patch: { buriedUntil: until } }))
            : [],
          stage: 'record',
          gone: false,
          apply: (cur, gone) =>
            dispatch(cur, gone ? { type: 'remove', cardIds: [cardId], at: atIso } : rate),
        };
        await commit();
      }),

    retrySave: () =>
      exclusive('retrySave', async () => {
        if (pending) await commit();
      }),

    async undo() {
      let done = false;
      await exclusive('undo', async () => {
        if (!session || !meta || !config || pending) return;
        const r = undoEvent(session);
        if (!r) return;
        notice = notice === 'snapshotFailed' ? notice : null;
        const restored = r.session;
        if (r.event.type === 'setAside') {
          const { cardId, action, until, previousBuriedUntil } = r.event;
          const writes: CardWrite[] =
            action === 'suspend'
              ? [{ cardId, patch: { suspended: false } }]
              : until
                ? await unburyWrites([cardId], until, previousBuriedUntil)
                : [];
          pending = {
            kind: 'cardAction',
            cardId,
            writes,
            stage: 'write',
            gone: false,
            apply: (_cur, gone) =>
              gone
                ? dispatch(restored, { type: 'remove', cardIds: [cardId], at: nowIso() })
                : restored,
          };
          done = await commit();
          if (done) lastUndo = 'cardAction';
          return;
        }
        const { cardId, logId, buried } = r.event;
        const writes = buried ? await unburyWrites(buried.cardIds, buried.until) : [];
        const logs = await store.reviews.listByCard(cardId);
        const target = logs.find((l) => sameId(l.id, logId));
        if (!target) {
          saveError = 'not_found';
          log.warn('undo target log missing', { logId });
          emit();
          return;
        }
        const card = await store.cards.get(cardId);
        const before = card?.schedule ?? target.fsrsAfter;
        const atIso = nowIso();
        const undoLog: ReviewLog = {
          id: newId(),
          cardId,
          at: atIso,
          rating: target.rating,
          durationMs: 0,
          mode: target.mode,
          countedForFsrs: false,
          kind: 'undo',
          undoes: target.id,
          sessionId: meta.id,
          fsrsBefore: before,
          fsrsAfter: before,
          scheduler: target.scheduler,
          deviceId: await store.settings.getDeviceId(),
        };
        // Always from the logs, never from `fsrsBefore`: another tab may have rated meanwhile.
        const touches = target.countedForFsrs;
        const after = touches ? await recomputeSchedule(cardId, [...logs, undoLog]) : before;
        undoLog.fsrsAfter = after;
        pending = {
          kind: 'undo',
          entry: { log: undoLog, before, after, touchesSchedule: touches },
          cardId,
          writes,
          stage: 'record',
          gone: false,
          apply: (_cur, gone) =>
            gone ? dispatch(restored, { type: 'remove', cardIds: [cardId], at: atIso }) : restored,
        };
        done = await commit();
        if (done) lastUndo = 'rating';
      });
      return done;
    },

    tick() {
      if (state.status === 'break' && !disposed && !busy) return emit();
      if (state.status !== 'waiting' || disposed) return;
      // A tick during another operation is not lost: it runs right after it.
      if (busy) tickWanted = true;
      else void exclusive('tick', present);
    },

    pull: () =>
      exclusive('pull', async () => {
        if (!session || state.status !== 'waiting' || pending) return;
        session = dispatch(session, { type: 'pull', at: nowIso() });
        await persist();
        await present();
      }),

    dismiss: () =>
      exclusive('dismiss', async () => {
        if (!session || state.status !== 'active' || pending || !state.canDismiss) return;
        const cardId = replay(session).current as Id;
        session = dispatch(session, { type: 'dismiss', cardId, at: nowIso() });
        log.info('card dismissed for today', { cardId });
        await persist();
        await present();
      }),

    suspendCurrent: async () => {
      let accepted = false;
      await exclusive('suspend', async () => {
        accepted = await setAside('suspend');
      });
      return accepted;
    },

    buryCurrent: async () => {
      let accepted = false;
      await exclusive('bury', async () => {
        accepted = await setAside('bury');
      });
      return accepted;
    },

    getLastUndo: () => lastUndo,

    continueRound: () =>
      exclusive('continueRound', async () => {
        if (!session || state.status !== 'roundBreak') return;
        roundAck = replay(session).round;
        await present();
      }),

    end: () =>
      exclusive('end', async () => {
        if (
          !session ||
          (state.status !== 'active' &&
            state.status !== 'waiting' &&
            state.status !== 'roundBreak') ||
          pending
        )
          return;
        session = dispatch(session, { type: 'end', at: nowIso() });
        log.info('session ended', { sessionId: (meta as SessionMeta).id });
        await persist();
        emit();
      }),

    skipBreak: () =>
      exclusive('skipBreak', async () => {
        if (!session || !meta?.timer || meta.timer.phase !== 'break' || pending) return;
        meta.timer = skipBreakOf(meta.timer, clock());
        await persist();
        await present();
      }),

    extendBreak: () =>
      exclusive('extendBreak', async () => {
        if (!session || !meta?.timer || meta.timer.phase !== 'break' || pending) return;
        meta.timer = extendBreakOf(meta.timer);
        await persist();
        emit();
      }),

    getTimer: () => meta?.timer ?? null,

    dispose() {
      disposed = true;
      listeners.clear();
    },
  };
}
