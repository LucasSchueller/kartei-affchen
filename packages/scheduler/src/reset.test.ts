import type { CardSchedule, ReviewLog } from '@kartei/core';
import { describe, expect, it } from 'vitest';
import { countToday } from './day.js';
import { estimateSeconds } from './budget.js';
import {
  applyReview,
  initialSchedule,
  recomputeSchedule,
  snapshotFromSettings,
  type Grade,
} from './fsrs.js';
import { createResetLog, lastReset } from './reset.js';
import { effectiveLogs } from './undo.js';

const CARD = '01900000-0000-7000-8000-000000000001';
const DEVICE = '01900000-0000-7000-8000-0000000000d1';
const snapshot = snapshotFromSettings({ desiredRetention: 0.9 } as never);
const day = { timezone: 'UTC', dayStartHour: 4 };
let n = 0;
const nextId = (): string => `01900000-0000-7000-8000-${String(++n).padStart(12, '0')}`;

async function review(before: CardSchedule, grade: Grade, at: string): Promise<ReviewLog> {
  const after = await applyReview({ cardId: CARD, before, grade, at, snapshot });
  return {
    id: nextId(),
    cardId: CARD,
    at,
    rating: grade,
    durationMs: 5000,
    mode: 'scheduled',
    countedForFsrs: true,
    kind: 'review',
    fsrsBefore: before,
    fsrsAfter: after,
    scheduler: snapshot,
    deviceId: DEVICE,
  };
}

function reset(logs: readonly ReviewLog[], at: string): ReviewLog {
  return createResetLog({
    id: nextId(),
    cardId: CARD,
    before: logs.at(-1)?.fsrsAfter ?? initialSchedule(),
    logs,
    at,
    deviceId: DEVICE,
    snapshot,
  });
}

describe('reset', () => {
  it('recomputes a reset card as new', async () => {
    const first = await review(initialSchedule(), 3, '2026-12-01T10:00:00.000Z');
    const logs = [first, reset([first], '2026-12-02T10:00:00.000Z')];
    expect(await recomputeSchedule(CARD, logs)).toEqual(initialSchedule());
  });

  it('gives the live state for reviews after the reset', async () => {
    const first = await review(initialSchedule(), 4, '2026-12-01T10:00:00.000Z');
    const back = reset([first], '2026-12-02T10:00:00.000Z');
    const again = await review(initialSchedule(), 3, '2026-12-03T10:00:00.000Z');
    // order of the array does not matter (sync delivers in any order)
    expect(await recomputeSchedule(CARD, [again, back, first])).toEqual(again.fsrsAfter);
    expect(again.fsrsAfter.reps).toBe(1);
    expect(lastReset(CARD, [again, back, first])?.id).toBe(back.id);
  });

  it('also discards a review stamped by a clock that ran ahead', async () => {
    const ahead = await review(initialSchedule(), 3, '2027-01-01T10:00:00.000Z');
    const back = reset([ahead], '2026-12-02T10:00:00.000Z');
    expect(await recomputeSchedule(CARD, [ahead, back])).toEqual(initialSchedule());
    // reviews after the reset count right away, not only once the other clock is reached
    const again = await review(initialSchedule(), 3, '2026-12-03T10:00:00.000Z');
    expect(await recomputeSchedule(CARD, [ahead, back, again])).toEqual(again.fsrsAfter);
  });

  it('replaces an earlier reset stamped by a clock that ran ahead', async () => {
    const ahead = reset([], '2026-12-02T10:00:00.000Z');
    const back = reset([ahead], '2026-12-01T10:00:00.000Z');
    const again = await review(initialSchedule(), 3, '2026-12-01T11:00:00.000Z');
    expect(await recomputeSchedule(CARD, [ahead, back, again])).toEqual(again.fsrsAfter);
  });

  it('is no review for limits, time estimates and error lists', () => {
    const back = reset([], '2026-12-02T10:00:00.000Z');
    expect(effectiveLogs([back])).toEqual([]);
    expect(countToday([back], () => 'deck', '2026-12-02', day).size).toBe(0);
    expect(estimateSeconds([back], '2026-12-02T11:00:00.000Z')).toEqual(
      estimateSeconds([], '2026-12-02T11:00:00.000Z'),
    );
  });
});
