import type { CardSchedule, Id, IsoDateTime, ReviewLog, SchedulerSnapshot } from '@kartei/core';
import { applyReview, initialSchedule, type Grade } from '../fsrs.js';

export interface HistoryStep {
  id: Id;
  at: IsoDateTime;
  grade: Grade;
  snapshot: SchedulerSnapshot;
  kind?: string;
  countedForFsrs?: boolean;
}

export const DEVICE_ID = '00000000-0000-4000-8000-0000000000d1';

/**
 * Simulates learning: applies every step incrementally (the way the app stores state)
 * and returns the logs plus the stored schedule. Steps that recompute must skip
 * (other kind, not counted) leave the stored schedule untouched.
 */
export async function simulate(
  cardId: Id,
  steps: readonly HistoryStep[],
): Promise<{ logs: ReviewLog[]; schedule: CardSchedule }> {
  let schedule = initialSchedule();
  const logs: ReviewLog[] = [];
  for (const s of steps) {
    const kind = s.kind ?? 'review';
    const counted = s.countedForFsrs ?? true;
    const before = schedule;
    const after =
      kind === 'review' && counted
        ? await applyReview({ cardId, before, grade: s.grade, at: s.at, snapshot: s.snapshot })
        : before;
    logs.push({
      id: s.id,
      cardId,
      at: s.at,
      rating: s.grade,
      durationMs: 1000,
      mode: 'scheduled',
      countedForFsrs: counted,
      kind,
      fsrsBefore: before,
      fsrsAfter: after,
      scheduler: s.snapshot,
      deviceId: DEVICE_ID,
    });
    schedule = after;
  }
  return { logs, schedule };
}
