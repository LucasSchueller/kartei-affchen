import { DEFAULT_SETTINGS, type CardSchedule, type DayPlan, type ReviewLog } from '@kartei/core';
import { initialSchedule, snapshotFromSettings } from '../fsrs.js';

export const uuid = (n: number): string =>
  `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;

const SNAP = snapshotFromSettings(DEFAULT_SETTINGS);

/** A review schedule: learned at `lastReview`, due after `scheduledDays`. */
export function reviewSchedule(
  lastReview: string,
  stability: number,
  scheduledDays = 5,
): CardSchedule {
  return {
    ...initialSchedule(),
    state: 2,
    status: 'review',
    reps: 3,
    stability,
    difficulty: 5,
    lastReview,
    scheduledDays,
    due: new Date(Date.parse(lastReview) + scheduledDays * 86_400_000).toISOString(),
  };
}

export interface LogOpts {
  id?: number;
  cardId?: number;
  at: string;
  rating?: 1 | 2 | 3 | 4;
  durationMs?: number;
  state?: 0 | 1 | 2 | 3;
  kind?: string;
  undoes?: number;
  counted?: boolean;
  mode?: ReviewLog['mode'];
}

let seq = 1;
export function log(o: LogOpts): ReviewLog {
  const state = o.state ?? 2;
  const before: CardSchedule = {
    ...initialSchedule(),
    state,
    status: state === 0 ? 'new' : 'review',
  };
  return {
    id: uuid(o.id ?? 0x100000 + seq++),
    cardId: uuid(o.cardId ?? 1),
    at: o.at,
    rating: o.rating ?? 3,
    durationMs: o.durationMs ?? 10_000,
    mode: o.mode ?? 'scheduled',
    countedForFsrs: o.counted ?? true,
    kind: o.kind ?? 'review',
    ...(o.undoes !== undefined ? { undoes: uuid(o.undoes) } : {}),
    fsrsBefore: before,
    fsrsAfter: { ...before, state: 2, status: 'review' },
    scheduler: SNAP,
    deviceId: uuid(0xd1),
  };
}

export function plan(
  date: string,
  kind: string,
  minutes: number | null,
  updatedAt = '2026-01-01T00:00:00.000Z',
): DayPlan {
  return {
    id: uuid(0x200000 + seq++),
    date,
    kind,
    minutes,
    createdAt: updatedAt,
    updatedAt,
    deletedAt: null,
  };
}
