import { KarteiError, type Id, type IsoDateTime } from '@kartei/core';
import { createRng, deriveSeed, shuffle } from './rng.js';
import {
  MAX_LINKED_PER_FAIL,
  type ReviewMode,
  type Session,
  type SessionEvent,
  type SessionState,
} from './types.js';

const UNIT_MS: Readonly<Record<string, number>> = {
  s: 1000,
  m: 60_000,
  h: 3_600_000,
  d: 86_400_000,
};

/** '10m' -> 600000. Units s, m, h, d. Throws RangeError on anything else. */
export function stepToMs(step: string): number {
  const match = /^(\d+(?:\.\d+)?)([smhd])$/.exec(step.trim());
  if (!match) throw new RangeError(`Invalid learning step: ${step}`);
  const value = Number(match[1]) * (UNIT_MS[match[2] as string] as number);
  if (!(value > 0)) throw new RangeError(`Invalid learning step: ${step}`);
  return Math.round(value);
}

interface Waiting {
  cardId: Id;
  /** Released into the queue from this time on. */
  dueAt: IsoDateTime;
  /** Shown from this time on when nothing else is left (learn ahead); never after `dueAt`. */
  showAt: IsoDateTime;
  step: number;
}

/** Pure fold of the event list over the plan (ADR 0008 section 1, ADR 0013). */
export function replay(s: Session): SessionState {
  const { plan, config } = s;
  const stepsMs = config.sessionStepsMs ?? config.learningStepsMs;
  const learnAhead = Math.max(0, config.learnAheadMs ?? 0);
  let queue: Id[] = [...new Set(plan.cardIds)];
  const planSize = queue.length;
  let retry: Id[] = [];
  /** Passed cards that wait for the next round only because of an FSRS step (behind the failures). */
  let retryStep: Id[] = [];
  let waiting: Waiting[] = [];
  const attempts: Record<Id, number> = {};
  const failures: Record<Id, number> = {};
  const failedEver: Id[] = [];
  const learnStep = new Map<Id, number>();
  const removed = new Set<Id>();
  const dismissed = new Set<Id>();
  /** Linked cards pulled in by failures (ADR 0019 section 3). */
  const added = new Set<Id>();
  const inSession = (id: Id): boolean => plan.cardIds.includes(id) || added.has(id);
  /** Cards whose last rating was a pass but whose FSRS step is not over. */
  const stepCards = new Set<Id>();
  /** FSRS due time (ms) of the last rating of a card, if it came back from a learning step. */
  const returnAtMs = new Map<Id, number>();
  let round = 0;
  let rated = 0;
  let ended = false;
  let now = Number.NEGATIVE_INFINITY;

  const wait = (cardId: Id, dueMs: number, showMs: number, step: number): void => {
    waiting.push({
      cardId,
      dueAt: new Date(dueMs).toISOString(),
      showAt: new Date(showMs).toISOString(),
      step,
    });
  };

  const releaseDue = (): void => {
    if (waiting.length === 0) return;
    const at = new Date(now).toISOString();
    const due = waiting.filter((w) => w.dueAt <= at);
    if (due.length === 0) return;
    waiting = waiting.filter((w) => w.dueAt > at);
    due.sort((a, b) => (a.dueAt < b.dueAt ? -1 : a.dueAt > b.dueAt ? 1 : 0));
    queue.splice(Math.min(1, queue.length), 0, ...due.map((w) => w.cardId));
  };

  /** Learn ahead: with nothing else left, waiting cards inside the window are shown now. */
  const releaseAhead = (): void => {
    if (queue.length > 0 || waiting.length === 0) return;
    const at = new Date(now).toISOString();
    const ahead = waiting.filter((w) => w.showAt <= at);
    if (ahead.length === 0) return;
    waiting = waiting.filter((w) => w.showAt > at);
    ahead.sort((a, b) => (a.showAt < b.showAt ? -1 : a.showAt > b.showAt ? 1 : 0));
    queue.push(...ahead.map((w) => w.cardId));
  };

  const advanceRound = (): void => {
    if (config.failedHandling !== 'endOfRun') return;
    if (queue.length > 0 || waiting.length > 0 || retry.length + retryStep.length === 0) return;
    round += 1;
    // Failures first, then learning-step returners (ADR 0013 section 1.3).
    const all = [...retry, ...retryStep];
    const next =
      config.order === 'random' ? shuffle(all, createRng(deriveSeed(plan.seed, round))) : all;
    retry = [];
    retryStep = [];
    queue = [];
    for (const id of next) {
      const ra = returnAtMs.get(id);
      // A step that ends later than the learn-ahead window waits instead of joining the round.
      if (ra !== undefined && ra - learnAhead > now) wait(id, ra - learnAhead, ra - learnAhead, 0);
      else queue.push(id);
    }
  };

  const settle = (): void => {
    releaseDue();
    releaseAhead();
    advanceRound();
  };

  /** Linked cards of a failure join the next failure round (ADR 0019 section 3). */
  const addLinked = (e: Extract<SessionEvent, { type: 'rate' }>): void => {
    if (!e.failed || !config.studyLinkedOnFail || added.has(e.cardId)) return;
    // Without a failure round there is nowhere to put linked cards.
    if (config.failedHandling === 'none') return;
    const max = config.maxRetryRounds;
    if (config.failedHandling === 'endOfRun' && !(max === null || round < max)) return;
    let taken = 0;
    for (const id of e.addCardIds ?? []) {
      if (taken >= MAX_LINKED_PER_FAIL) break;
      if (id === e.cardId || inSession(id) || removed.has(id) || dismissed.has(id)) continue;
      taken += 1;
      added.add(id);
      if (config.failedHandling === 'endOfRun') retry.push(id);
      else queue.push(id);
    }
  };

  /** Takes cards out of the session for good. */
  const drop = (ids: readonly Id[]): void => {
    const gone = new Set(ids);
    for (const id of gone) if (inSession(id)) removed.add(id);
    queue = queue.filter((id) => !gone.has(id));
    retry = retry.filter((id) => !gone.has(id));
    retryStep = retryStep.filter((id) => !gone.has(id));
    waiting = waiting.filter((w) => !gone.has(w.cardId));
  };

  for (const e of s.events) {
    if (ended) break;
    if (e.type !== 'end') now = Math.max(now, Date.parse(e.at));
    switch (e.type) {
      case 'end':
        ended = true;
        break;
      case 'tick':
        break;
      case 'pull': {
        if (waiting.length === 0) break;
        const first = [...waiting].sort((a, b) => (a.showAt < b.showAt ? -1 : 1))[0] as Waiting;
        waiting = waiting.filter((w) => w !== first);
        queue.splice(Math.min(1, queue.length), 0, first.cardId);
        break;
      }
      case 'remove':
        drop(e.cardIds);
        break;
      case 'setAside':
        drop([e.cardId]);
        break;
      case 'dismiss': {
        if (!inSession(e.cardId)) break;
        dismissed.add(e.cardId);
        queue = queue.filter((id) => id !== e.cardId);
        retry = retry.filter((id) => id !== e.cardId);
        retryStep = retryStep.filter((id) => id !== e.cardId);
        waiting = waiting.filter((w) => w.cardId !== e.cardId);
        break;
      }
      case 'rate': {
        if (queue[0] !== e.cardId) break; // invalid events are ignored in the fold; dispatch rejects them
        queue = queue.slice(1);
        if (e.buried) drop(e.buried.cardIds.filter((id) => id !== e.cardId));
        const n = (attempts[e.cardId] ?? 0) + 1;
        attempts[e.cardId] = n;
        rated += 1;
        if (e.failed) {
          failures[e.cardId] = (failures[e.cardId] ?? 0) + 1;
          if (!failedEver.includes(e.cardId)) failedEver.push(e.cardId);
        }
        stepCards.delete(e.cardId);
        returnAtMs.delete(e.cardId);
        const max = config.maxRetryRounds;
        const repeatAllowed = max === null || n - 1 < max;
        const returnMs = e.returnAt === undefined ? Number.NaN : Date.parse(e.returnAt);
        // `maxRetryRounds` still limits failures; only pure step returners are exempt (ADR 0013 1.6).
        const failureAllowed =
          config.failedHandling === 'endOfRun' ? max === null || round < max : repeatAllowed;
        if (!Number.isNaN(returnMs) && (!e.failed || failureAllowed)) {
          // FSRS keeps the card in a learning step that ends today: it comes back (ADR 0013
          // section 1). `failedHandling` decides where; session-local steps do not apply.
          returnAtMs.set(e.cardId, returnMs);
          if (!e.failed) stepCards.add(e.cardId);
          learnStep.delete(e.cardId);
          switch (config.failedHandling) {
            case 'endOfRun':
              if (e.failed) {
                if (!retry.includes(e.cardId)) retry.push(e.cardId);
              } else if (!retryStep.includes(e.cardId)) retryStep.push(e.cardId);
              break;
            case 'afterNCards':
              if (returnMs - learnAhead > now) {
                wait(e.cardId, returnMs - learnAhead, returnMs - learnAhead, 0);
              } else {
                queue.splice(Math.min(Math.max(0, config.failedAfterN), queue.length), 0, e.cardId);
              }
              break;
            case 'learningSteps':
            case 'none':
              wait(e.cardId, returnMs, returnMs - learnAhead, 0);
              break;
          }
          addLinked(e);
          break;
        }
        switch (config.failedHandling) {
          case 'endOfRun':
            if (e.failed && (max === null || round < max) && !retry.includes(e.cardId)) {
              retry.push(e.cardId);
            }
            break;
          case 'afterNCards':
            if (e.failed && repeatAllowed) {
              queue.splice(Math.min(Math.max(0, config.failedAfterN), queue.length), 0, e.cardId);
            }
            break;
          case 'learningSteps': {
            const prev = learnStep.get(e.cardId);
            let next: number | null = null;
            if (e.failed) next = 0;
            else if (prev !== undefined) next = prev + 1;
            const delay = next === null ? undefined : stepsMs[next];
            if (next !== null && delay !== undefined && repeatAllowed) {
              learnStep.set(e.cardId, next);
              const due = Date.parse(e.at) + delay;
              wait(e.cardId, due, due, next);
            } else {
              learnStep.delete(e.cardId);
            }
            break;
          }
          case 'none':
            break;
        }
        addLinked(e);
        break;
      }
    }
    settle();
  }

  const status: SessionState['status'] = ended
    ? 'finished'
    : queue.length > 0
      ? 'active'
      : waiting.length > 0
        ? 'waiting'
        : 'finished';
  const current = status === 'active' ? (queue[0] as Id) : null;
  let currentMode: ReviewMode | null = null;
  if (current !== null) {
    currentMode =
      round > 0 || (attempts[current] ?? 0) > 0 || added.has(current)
        ? 'retryRound'
        : config.selection === 'due'
          ? 'scheduled'
          : 'offSchedule';
  }
  // With cards in the queue only `dueAt` matters; when idle the learn-ahead time does.
  const nextDueAt = waiting.reduce<IsoDateTime | null>((min, w) => {
    const t = queue.length > 0 ? w.dueAt : w.showAt;
    return min === null || t < min ? t : min;
  }, null);
  const outstanding = new Set<Id>([
    ...queue,
    ...retry,
    ...retryStep,
    ...waiting.map((w) => w.cardId),
  ]);
  const done = new Set<Id>([...Object.keys(attempts), ...dismissed]);

  return {
    status,
    current,
    currentMode,
    round,
    queue,
    retry: [...retry, ...retryStep],
    waiting: waiting.map(({ cardId, dueAt, step }) => ({ cardId, dueAt, step })),
    nextDueAt,
    attempts,
    failures,
    failedEver,
    dismissed: [...dismissed],
    pendingSteps: [...stepCards].filter((id) => outstanding.has(id)),
    rated,
    added: [...added],
    removed: [...removed],
    progress: {
      done: [...done].filter((id) => !removed.has(id)).length,
      total: planSize + added.size - removed.size,
    },
  };
}

/** Events that depend on the clock: they are dropped by undo and recomputed. */
export function isTimeEvent(e: SessionEvent): boolean {
  return e.type === 'tick' || e.type === 'pull' || e.type === 'end';
}

/** Appends an event. A `rate` for any card other than the current one is rejected. */
export function dispatch(s: Session, e: SessionEvent): Session {
  if (e.type === 'rate') {
    const state = replay(s);
    if (state.current !== e.cardId) {
      throw new KarteiError(
        'validation',
        `Cannot rate ${e.cardId}: current card is ${state.current ?? 'none'}`,
      );
    }
  }
  return { ...s, events: [...s.events, e] };
}

export type UndoTarget = Extract<SessionEvent, { type: 'rate' | 'setAside' }>;

/**
 * Drops the last `rate` or `setAside` and every later `tick`, `pull` and `end` (ADR 0008
 * sections 1 and 3, ADR 0013); `remove` and `dismiss` stay.
 * Returns null when there is nothing to take back.
 */
export function undo(
  s: Session,
): { session: Session; target: { cardId: Id; logId?: Id }; event: UndoTarget } | null {
  let idx = -1;
  for (let i = s.events.length - 1; i >= 0; i--) {
    const type = s.events[i]?.type;
    if (type === 'rate' || type === 'setAside') {
      idx = i;
      break;
    }
  }
  if (idx < 0) return null;
  const event = s.events[idx] as UndoTarget;
  const events = s.events.filter((e, i) => i < idx || (i > idx && !isTimeEvent(e)));
  const target =
    event.type === 'rate' ? { cardId: event.cardId, logId: event.logId } : { cardId: event.cardId };
  return { session: { ...s, events }, target, event };
}
