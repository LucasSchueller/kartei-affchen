import type { Id, IsoDateTime } from '@kartei/core';
import { createRng, deriveSeed, shuffle } from './rng.js';
import {
  SessionValidationError,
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
  dueAt: IsoDateTime;
  step: number;
}

function addMs(at: IsoDateTime, ms: number): IsoDateTime {
  return new Date(Date.parse(at) + ms).toISOString();
}

/** Pure fold of the event list over the plan (ADR 0008 section 1). */
export function replay(s: Session): SessionState {
  const { plan, config } = s;
  let queue: Id[] = [...new Set(plan.cardIds)];
  const planSize = queue.length;
  let retry: Id[] = [];
  let waiting: Waiting[] = [];
  const attempts: Record<Id, number> = {};
  const failedEver: Id[] = [];
  const learnStep = new Map<Id, number>();
  const removed = new Set<Id>();
  let round = 0;
  let rated = 0;
  let ended = false;

  const releaseDue = (at: IsoDateTime): void => {
    const due = waiting.filter((w) => w.dueAt <= at);
    if (due.length === 0) return;
    waiting = waiting.filter((w) => w.dueAt > at);
    due.sort((a, b) => (a.dueAt < b.dueAt ? -1 : a.dueAt > b.dueAt ? 1 : 0));
    queue.splice(Math.min(1, queue.length), 0, ...due.map((w) => w.cardId));
  };

  const advanceRound = (): void => {
    if (config.failedHandling !== 'endOfRun') return;
    if (queue.length > 0 || waiting.length > 0 || retry.length === 0) return;
    round += 1;
    queue =
      config.order === 'random' ? shuffle(retry, createRng(deriveSeed(plan.seed, round))) : retry;
    retry = [];
  };

  for (const e of s.events) {
    if (ended) break;
    switch (e.type) {
      case 'end':
        ended = true;
        break;
      case 'tick':
        releaseDue(e.at);
        break;
      case 'remove': {
        const gone = new Set(e.cardIds);
        for (const id of gone) if (plan.cardIds.includes(id)) removed.add(id);
        queue = queue.filter((id) => !gone.has(id));
        retry = retry.filter((id) => !gone.has(id));
        waiting = waiting.filter((w) => !gone.has(w.cardId));
        releaseDue(e.at);
        break;
      }
      case 'rate': {
        if (queue[0] !== e.cardId) break; // invalid events are ignored in the fold; dispatch rejects them
        queue = queue.slice(1);
        const n = (attempts[e.cardId] ?? 0) + 1;
        attempts[e.cardId] = n;
        rated += 1;
        if (e.failed && !failedEver.includes(e.cardId)) failedEver.push(e.cardId);
        const max = config.maxRetryRounds;
        const repeatAllowed = max === null || n - 1 < max;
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
            const steps = config.learningStepsMs;
            const prev = learnStep.get(e.cardId);
            let next: number | null = null;
            if (e.failed) next = 0;
            else if (prev !== undefined) next = prev + 1;
            const delay = next === null ? undefined : steps[next];
            if (next !== null && delay !== undefined && repeatAllowed) {
              learnStep.set(e.cardId, next);
              waiting.push({ cardId: e.cardId, dueAt: addMs(e.at, delay), step: next });
            } else {
              learnStep.delete(e.cardId);
            }
            break;
          }
          case 'none':
            break;
        }
        releaseDue(e.at);
        break;
      }
    }
    advanceRound();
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
      round > 0 || (attempts[current] ?? 0) > 0
        ? 'retryRound'
        : config.selection === 'due'
          ? 'scheduled'
          : 'offSchedule';
  }
  const nextDueAt = waiting.reduce<IsoDateTime | null>(
    (min, w) => (min === null || w.dueAt < min ? w.dueAt : min),
    null,
  );

  return {
    status,
    current,
    currentMode,
    round,
    queue,
    retry,
    waiting,
    nextDueAt,
    attempts,
    failedEver,
    rated,
    removed: [...removed],
    progress: {
      done: Object.keys(attempts).filter((id) => !removed.has(id)).length,
      total: planSize - removed.size,
    },
  };
}

/** Appends an event. A `rate` for any card other than the current one is rejected. */
export function dispatch(s: Session, e: SessionEvent): Session {
  if (e.type === 'rate') {
    const state = replay(s);
    if (state.current !== e.cardId) {
      throw new SessionValidationError(
        `Cannot rate ${e.cardId}: current card is ${state.current ?? 'none'}`,
      );
    }
  }
  return { ...s, events: [...s.events, e] };
}

/**
 * Drops the last `rate` and every later `tick` and `end` (ADR 0008 sections 1 and 3); `remove` stays.
 * Returns null when nothing was rated.
 */
export function undo(s: Session): { session: Session; target: { cardId: Id; logId: Id } } | null {
  let idx = -1;
  for (let i = s.events.length - 1; i >= 0; i--) {
    if (s.events[i]?.type === 'rate') {
      idx = i;
      break;
    }
  }
  if (idx < 0) return null;
  const target = s.events[idx] as Extract<SessionEvent, { type: 'rate' }>;
  const events = s.events.filter(
    (e, i) => i < idx || (i > idx && e.type !== 'tick' && e.type !== 'end'),
  );
  return { session: { ...s, events }, target: { cardId: target.cardId, logId: target.logId } };
}
