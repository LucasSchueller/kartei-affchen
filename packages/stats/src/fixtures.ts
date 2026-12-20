import { DEFAULT_SETTINGS, type CardSchedule, type ReviewLog } from '@kartei/core';
import { initialSchedule, snapshotFromSettings } from '@kartei/scheduler';
import type { StatCard, StatsContext } from './context.js';

export const uuid = (n: number): string =>
  `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;

/** 12:00 Berlin on 2026-03-10, study day 2026-03-10 with dayStartHour 4. */
export const CTX: StatsContext = {
  now: '2026-03-10T11:00:00.000Z',
  timezone: 'Europe/Berlin',
  dayStartHour: 4,
};

const SNAP = snapshotFromSettings(DEFAULT_SETTINGS);
let seq = 1;

export interface LogOpts {
  id?: number;
  cardId?: number;
  at: string;
  rating?: 1 | 2 | 3 | 4;
  state?: 0 | 1 | 2 | 3;
  kind?: string;
  undoes?: number;
  counted?: boolean;
  mode?: ReviewLog['mode'];
}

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
    durationMs: 8000,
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

export function card(o: {
  id: number;
  deckId?: number;
  tier?: 'kern' | 'vertiefung';
  schedule?: Partial<CardSchedule>;
  suspended?: boolean;
  subItems?: StatCard['subItems'];
}): StatCard {
  return {
    id: uuid(o.id),
    deckId: uuid(o.deckId ?? 0xdec),
    tier: o.tier ?? 'kern',
    schedule: { ...initialSchedule(), ...o.schedule },
    suspended: o.suspended ?? false,
    ...(o.subItems ? { subItems: o.subItems } : {}),
  };
}
