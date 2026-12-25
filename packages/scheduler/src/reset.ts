import type { CardSchedule, Id, IsoDateTime, ReviewLog, SchedulerSnapshot } from '@kartei/core';
import { compareLogs, initialSchedule } from './fsrs.js';

export interface ResetLogInput {
  /** Id of the new log. */
  id: Id;
  cardId: Id;
  /** Stored schedule before the reset, kept for the history. */
  before: CardSchedule;
  /** All logs of the card. */
  logs: readonly ReviewLog[];
  at: IsoDateTime;
  deviceId: Id;
  snapshot: SchedulerSnapshot;
}

const isResetOf = (cardId: Id, l: ReviewLog): boolean =>
  l.kind === 'reset' && l.cardId.toLowerCase() === cardId.toLowerCase();

/** Ids of all logs that a reset of the card names. */
const discardedIds = (cardId: Id, logs: readonly ReviewLog[]): Set<Id> =>
  new Set(logs.flatMap((l) => (isResetOf(cardId, l) ? (l.discards ?? []) : [])));

/**
 * The newest 'reset' log of a card by (at, id), if there is one. A reset that a later one names
 * does not count: stamped by a clock that ran ahead, it would swallow real reviews.
 */
export function lastReset(cardId: Id, logs: readonly ReviewLog[]): ReviewLog | undefined {
  const discarded = discardedIds(cardId, logs);
  let last: ReviewLog | undefined;
  for (const l of logs) {
    if (!isResetOf(cardId, l) || discarded.has(l.id)) continue;
    if (!last || compareLogs(l, last) > 0) last = l;
  }
  return last;
}

/**
 * Log that puts a card back to new (ADR 0007): the recomputation only applies reviews after it.
 * It is no review (kind 'reset', not counted for FSRS), so statistics and limits ignore it.
 * Logs that lie at or after the reset (another device's clock ran ahead) are named in `discards`:
 * moving the reset behind them instead would swallow real reviews until that moment.
 */
export function createResetLog(i: ResetLogInput): ReviewLog {
  const atMs = Date.parse(i.at);
  const discards = i.logs.filter((l) => Date.parse(l.at) >= atMs).map((l) => l.id);
  return {
    id: i.id,
    cardId: i.cardId,
    at: new Date(atMs).toISOString(),
    // required by the schema, never read for this kind
    rating: 1,
    durationMs: 0,
    mode: 'scheduled',
    countedForFsrs: false,
    kind: 'reset',
    ...(discards.length > 0 ? { discards } : {}),
    fsrsBefore: i.before,
    fsrsAfter: initialSchedule(),
    scheduler: i.snapshot,
    deviceId: i.deviceId,
  };
}

/** Whether a log is void because the card was reset after it (or because the reset names it). */
export function resetFilter(cardId: Id, logs: readonly ReviewLog[]): (log: ReviewLog) => boolean {
  const last = lastReset(cardId, logs);
  if (!last) return () => false;
  const named = discardedIds(cardId, logs);
  return (log) => named.has(log.id) || compareLogs(log, last) <= 0;
}
