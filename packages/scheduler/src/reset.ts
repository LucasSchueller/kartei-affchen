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

/** The newest 'reset' log of a card by (at, id), if there is one. */
export function lastReset(cardId: Id, logs: readonly ReviewLog[]): ReviewLog | undefined {
  let last: ReviewLog | undefined;
  for (const l of logs) {
    if (l.kind !== 'reset' || l.cardId.toLowerCase() !== cardId.toLowerCase()) continue;
    if (!last || compareLogs(l, last) > 0) last = l;
  }
  return last;
}

/**
 * Log that puts a card back to new (ADR 0007): the recomputation only applies reviews after it.
 * It is no review (kind 'reset', not counted for FSRS), so statistics and limits ignore it.
 * `at` is moved behind the newest existing log, so a clock that ran ahead on another device
 * cannot keep an old review alive.
 */
export function createResetLog(i: ResetLogInput): ReviewLog {
  let atMs = Date.parse(i.at);
  for (const l of i.logs) atMs = Math.max(atMs, Date.parse(l.at) + 1);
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
    fsrsBefore: i.before,
    fsrsAfter: initialSchedule(),
    scheduler: i.snapshot,
    deviceId: i.deviceId,
  };
}
