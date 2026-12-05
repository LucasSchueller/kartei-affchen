import type { CardSchedule, ReviewLog } from '@kartei/core';
import { DEFAULT_SETTINGS } from '@kartei/core';
import { countToday, type DayCount } from '../day.js';
import { snapshotFromSettings, type Grade } from '../fsrs.js';
import { simulate, type HistoryStep } from './history.js';

export interface GoldenCase {
  name: string;
  cardId: string;
  logs: ReviewLog[];
  expected: CardSchedule;
  /** Optional: daily count of the card's single deck on `day` (undone new card frees the allowance). */
  today?: { day: string; timezone: string; dayStartHour: number; expected: DayCount | null };
}

const uuid = (n: number): string => `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;

const base = snapshotFromSettings(DEFAULT_SETTINGS);
const strict = snapshotFromSettings({ ...DEFAULT_SETTINGS, desiredRetention: 0.95 });
const noSteps = snapshotFromSettings({ ...DEFAULT_SETTINGS, learningSteps: [] });
const longSteps = snapshotFromSettings({ ...DEFAULT_SETTINGS, learningSteps: ['5m', '30m', '1d'] });

function steps(
  start: number,
  list: readonly (readonly [string, Grade])[],
  snapshot = base,
): HistoryStep[] {
  return list.map(([at, grade], i) => ({ id: uuid(start + i), at, grade, snapshot }));
}

const T = (d: string, hhmm = '08:00'): string => `${d}T${hhmm}:00.000Z`;

/** Inputs of the golden vectors; `scripts/make-golden.ts` turns them into golden.json. */
const CASES: {
  name: string;
  cardId: string;
  steps: HistoryStep[];
  today?: { day: string; timezone: string; dayStartHour: number };
}[] = [
  {
    name: 'all good',
    cardId: uuid(0x1001),
    steps: steps(1, [
      [T('2026-01-01'), 3],
      [T('2026-01-01', '08:10'), 3],
      [T('2026-01-02'), 3],
      [T('2026-01-05'), 3],
      [T('2026-01-14'), 3],
      [T('2026-02-20'), 3],
    ]),
  },
  {
    name: 'lapse and relearning',
    cardId: uuid(0x1002),
    steps: steps(100, [
      [T('2026-01-01'), 3],
      [T('2026-01-01', '08:10'), 3],
      [T('2026-01-03'), 4],
      [T('2026-01-20'), 1],
      [T('2026-01-20', '08:10'), 3],
      [T('2026-01-25'), 2],
      [T('2026-02-10'), 3],
    ]),
  },
  {
    name: 'mixed grades',
    cardId: uuid(0x1003),
    steps: steps(200, [
      [T('2026-03-01'), 1],
      [T('2026-03-01', '08:01'), 2],
      [T('2026-03-01', '08:12'), 4],
      [T('2026-03-04'), 2],
      [T('2026-03-09'), 4],
      [T('2026-04-01'), 1],
      [T('2026-04-01', '08:10'), 2],
    ]),
  },
  {
    name: 'settings change between ratings',
    cardId: uuid(0x1004),
    steps: [
      ...steps(300, [
        [T('2026-05-01'), 3],
        [T('2026-05-01', '08:10'), 3],
      ]),
      ...steps(310, [[T('2026-05-03'), 3]], strict),
      ...steps(320, [[T('2026-05-12'), 3]], noSteps),
      ...steps(330, [[T('2026-06-30'), 1]], longSteps),
      ...steps(340, [[T('2026-06-30', '09:00'), 3]], base),
    ],
  },
  {
    name: 'unknown kind and uncounted log are ignored',
    cardId: uuid(0x1005),
    steps: [
      ...steps(400, [[T('2026-01-01'), 3]]),
      { id: uuid(410), at: T('2026-01-02'), grade: 1, snapshot: base, kind: 'future-kind' },
      {
        id: uuid(411),
        at: T('2026-01-02', '09:00'),
        grade: 1,
        snapshot: base,
        countedForFsrs: false,
      },
      ...steps(420, [[T('2026-01-03'), 3]]),
    ],
  },
  {
    name: 'rating, undo, new rating equals only the new rating',
    cardId: uuid(0x1006),
    steps: [
      ...steps(500, [[T('2026-01-01'), 3]]),
      ...steps(510, [[T('2026-01-01', '08:10'), 1]]),
      {
        id: uuid(520),
        at: T('2026-01-01', '08:11'),
        grade: 1,
        snapshot: base,
        kind: 'undo',
        countedForFsrs: false,
        undoes: uuid(510),
      },
      ...steps(530, [[T('2026-01-01', '08:12'), 3]]),
    ],
  },
  {
    name: 'undo of an unknown log and of an uncounted log change nothing',
    cardId: uuid(0x1007),
    steps: [
      ...steps(600, [[T('2026-02-01'), 3]]),
      {
        id: uuid(610),
        at: T('2026-02-01', '09:00'),
        grade: 1,
        snapshot: base,
        countedForFsrs: false,
      },
      {
        id: uuid(620),
        at: T('2026-02-01', '09:01'),
        grade: 1,
        snapshot: base,
        kind: 'undo',
        countedForFsrs: false,
        undoes: uuid(610),
      },
      {
        id: uuid(621),
        at: T('2026-02-01', '09:02'),
        grade: 1,
        snapshot: base,
        kind: 'undo',
        countedForFsrs: false,
        undoes: uuid(0x9999),
      },
      ...steps(630, [[T('2026-02-03'), 3]]),
    ],
  },
  {
    name: 'daily count: undone new card frees the allowance',
    cardId: uuid(0x1008),
    today: { day: '2026-01-01', timezone: 'UTC', dayStartHour: 4 },
    steps: [
      ...steps(700, [[T('2026-01-01'), 3]]),
      {
        id: uuid(710),
        at: T('2026-01-01', '08:01'),
        grade: 3,
        snapshot: base,
        kind: 'undo',
        countedForFsrs: false,
        undoes: uuid(700),
      },
    ],
  },
];

/** Builds all golden cases from scratch (incremental learning, recorded as logs). */
export async function buildGolden(): Promise<GoldenCase[]> {
  const out: GoldenCase[] = [];
  for (const c of CASES) {
    const { logs, schedule } = await simulate(c.cardId, c.steps);
    const entry: GoldenCase = { name: c.name, cardId: c.cardId, logs, expected: schedule };
    if (c.today) {
      const o = { timezone: c.today.timezone, dayStartHour: c.today.dayStartHour };
      const counts = countToday(logs, () => 'deck', c.today.day, o);
      entry.today = { ...c.today, expected: counts.get('deck') ?? null };
    }
    out.push(entry);
  }
  return out;
}
