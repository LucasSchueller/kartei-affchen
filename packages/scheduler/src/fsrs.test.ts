import { readFileSync } from 'node:fs';
import { DEFAULT_SETTINGS, type ReviewLog, type SchedulerSnapshot } from '@kartei/core';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  applyReview,
  initialSchedule,
  previewReview,
  recomputeSchedule,
  SCHEDULER_EPOCH,
  snapshotFromSettings,
  type Grade,
} from './fsrs.js';
import { countToday } from './day.js';
import { buildGolden, type GoldenCase } from './fixtures/golden-cases.js';
import { simulate, type HistoryStep } from './fixtures/history.js';

const uuid = (n: number): string => `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;
const CARD = uuid(0xc0de);
const base = snapshotFromSettings(DEFAULT_SETTINGS);
const json = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

function longHistory(): HistoryStep[] {
  const days = ['2026-01-01', '2026-01-01', '2026-01-02', '2026-01-05', '2026-01-14', '2026-02-20'];
  return days.map((d, i) => ({
    id: uuid(i + 1),
    at: `${d}T08:${i === 1 ? '10' : '00'}:00.000Z`,
    grade: 3,
    snapshot: base,
  }));
}

describe('initialSchedule / snapshotFromSettings', () => {
  it('is a fixed new card at the epoch', () => {
    expect(initialSchedule()).toMatchObject({ due: SCHEDULER_EPOCH, state: 0, status: 'new' });
    expect(initialSchedule()).toEqual(initialSchedule());
  });

  it('freezes retention, steps and FSRS-6 model', () => {
    const s = snapshotFromSettings({ ...DEFAULT_SETTINGS, desiredRetention: 0.8 }, 'w1');
    expect(s).toMatchObject({
      model: 'FSRS-6',
      adapter: 1,
      desiredRetention: 0.8,
      enableFuzz: true,
      weightsId: 'w1',
    });
    expect(snapshotFromSettings(DEFAULT_SETTINGS).weightsId).toBeNull();
  });
});

describe('a last review from a clock that ran ahead', () => {
  it('counts as done now, so the card can still be rated and comes back in time', async () => {
    const review = (before: ReturnType<typeof initialSchedule>, at: string) => ({
      cardId: CARD,
      before,
      at,
      snapshot: base,
    });
    const ahead = await applyReview({
      ...review(initialSchedule(), '2027-06-01T08:00:00.000Z'),
      grade: 4,
    });
    const now = '2026-06-01T08:00:00.000Z';
    const next = await applyReview({ ...review(ahead, now), grade: 3 });
    expect(next.lastReview).toBe(now);
    expect(Date.parse(next.due)).toBeLessThan(Date.parse('2026-09-01T00:00:00.000Z'));
    expect((await previewReview(review(ahead, now)))[3]).toEqual(next);
  });
});

describe('recomputeSchedule', () => {
  it('returns initialSchedule without logs', async () => {
    expect(await recomputeSchedule(CARD, [])).toEqual(initialSchedule());
  });

  it('is independent of input order', async () => {
    const { logs } = await simulate(CARD, longHistory());
    const a = await recomputeSchedule(CARD, logs);
    const b = await recomputeSchedule(CARD, [...logs].reverse());
    const c = await recomputeSchedule(CARD, [
      logs[3]!,
      logs[0]!,
      logs[5]!,
      logs[2]!,
      logs[1]!,
      logs[4]!,
    ]);
    expect(b).toEqual(a);
    expect(c).toEqual(a);
  });

  it('orders logs with the same instant by id', async () => {
    const at = '2026-01-01T08:00:00.000Z';
    const steps: HistoryStep[] = [
      { id: uuid(1), at, grade: 1, snapshot: base },
      { id: uuid(2), at, grade: 4, snapshot: base },
      { id: uuid(3), at, grade: 3, snapshot: base },
    ];
    const { logs, schedule } = await simulate(CARD, steps);
    expect(await recomputeSchedule(CARD, [logs[2]!, logs[0]!, logs[1]!])).toEqual(schedule);
    // a different order of grades gives a different state, so the id order matters
    const swapped = await simulate(CARD, [
      { ...steps[1]!, id: uuid(1) },
      { ...steps[0]!, id: uuid(2) },
      steps[2]!,
    ]);
    expect(swapped.schedule).not.toEqual(schedule);
  });

  it('ignores logs with countedForFsrs false', async () => {
    const { logs, schedule } = await simulate(CARD, longHistory());
    const extra: ReviewLog = {
      ...logs[0]!,
      id: uuid(99),
      at: '2026-03-01T08:00:00.000Z',
      rating: 1,
      countedForFsrs: false,
    };
    expect(await recomputeSchedule(CARD, [...logs, extra])).toEqual(schedule);
  });

  it('skips unknown kinds and keeps working', async () => {
    const { logs, schedule } = await simulate(CARD, longHistory());
    const unknown: ReviewLog = { ...logs[2]!, id: uuid(98), kind: 'from-the-future', rating: 1 };
    expect(await recomputeSchedule(CARD, [unknown, ...logs])).toEqual(schedule);
  });

  it('ignores logs of other cards', async () => {
    const { logs, schedule } = await simulate(CARD, longHistory());
    const other = await simulate(uuid(0xbeef), longHistory());
    expect(await recomputeSchedule(CARD, [...logs, ...other.logs])).toEqual(schedule);
  });

  it('applies the snapshot stored in each log (settings change between ratings)', async () => {
    const strict = snapshotFromSettings({ ...DEFAULT_SETTINGS, desiredRetention: 0.95 });
    const steps: HistoryStep[] = [
      { id: uuid(1), at: '2026-01-01T08:00:00.000Z', grade: 3, snapshot: base },
      { id: uuid(2), at: '2026-01-01T08:10:00.000Z', grade: 3, snapshot: base },
      { id: uuid(3), at: '2026-01-02T08:00:00.000Z', grade: 3, snapshot: strict },
      { id: uuid(4), at: '2026-01-10T08:00:00.000Z', grade: 3, snapshot: base },
    ];
    const { logs, schedule } = await simulate(CARD, steps);
    expect(await recomputeSchedule(CARD, json(logs))).toEqual(schedule);
    const allBase = await simulate(
      CARD,
      steps.map((s) => ({ ...s, snapshot: base })),
    );
    // retention only shifts the interval chosen at that step, later states depend on elapsed time
    expect(allBase.logs[2]!.fsrsAfter.due).not.toEqual(logs[2]!.fsrsAfter.due);
  });

  it('lets different card ids diverge in due (fuzz is active)', async () => {
    const dues = new Set<string>();
    for (let i = 0; i < 8; i++) {
      const { schedule } = await simulate(uuid(0x500 + i), longHistory());
      dues.add(schedule.due);
    }
    expect(dues.size).toBeGreaterThan(1);
  });
});

describe('applyReview / previewReview', () => {
  it('previewReview[g] equals applyReview with g', async () => {
    const { schedule } = await simulate(CARD, longHistory().slice(0, 3));
    const input = {
      cardId: CARD,
      before: schedule,
      at: '2026-01-10T09:00:00.000Z',
      snapshot: base,
    };
    const preview = await previewReview(input);
    for (const g of [1, 2, 3, 4] as const) {
      expect(preview[g]).toEqual(await applyReview({ ...input, grade: g }));
    }
    const fresh = { ...input, before: initialSchedule() };
    const p2 = await previewReview(fresh);
    for (const g of [1, 2, 3, 4] as const) {
      expect(p2[g]).toEqual(await applyReview({ ...fresh, grade: g }));
    }
  });

  it('does not mutate the input schedule', async () => {
    const before = initialSchedule();
    await applyReview({
      cardId: CARD,
      before,
      grade: 3,
      at: '2026-01-01T08:00:00.000Z',
      snapshot: base,
    });
    expect(before).toEqual(initialSchedule());
  });
});

describe('M1 criterion: incremental state == recomputed state', () => {
  const stepsArb = fc
    .array(
      fc.record({
        gapMinutes: fc.oneof(
          fc.constant(0),
          fc.integer({ min: 1, max: 60 }),
          fc.integer({ min: 60, max: 60 * 24 * 90 }),
        ),
        grade: fc.constantFrom<Grade>(1, 2, 3, 4),
        retention: fc.constantFrom(0.7, 0.8, 0.9, 0.95, 0.97),
        steps: fc.constantFrom<string[]>(['1m', '10m'], [], ['5m'], ['5m', '30m', '1d']),
      }),
      { minLength: 1, maxLength: 40 },
    )
    .chain((list) => fc.tuple(fc.constant(list), fc.uuid(), fc.boolean()));

  it('holds for random histories with changing settings', async () => {
    await fc.assert(
      fc.asyncProperty(stepsArb, async ([list, cardId, withNoise]) => {
        let t = Date.parse('2026-01-01T08:00:00.000Z');
        const steps: HistoryStep[] = [];
        list.forEach((e, i) => {
          t += e.gapMinutes * 60_000;
          const snapshot: SchedulerSnapshot = {
            ...snapshotFromSettings({
              ...DEFAULT_SETTINGS,
              desiredRetention: e.retention,
              learningSteps: e.steps,
            }),
          };
          steps.push({ id: uuid(i + 1), at: new Date(t).toISOString(), grade: e.grade, snapshot });
          if (withNoise && i % 5 === 0) {
            steps.push({
              id: uuid(1000 + i),
              at: new Date(t).toISOString(),
              grade: 1,
              snapshot,
              kind: 'unknown-kind',
            });
          }
        });
        const { logs, schedule } = await simulate(cardId, steps);
        const stored = json(schedule);
        const shuffled = json(logs).reverse();
        expect(await recomputeSchedule(cardId, shuffled)).toEqual(stored);
      }),
      { numRuns: 100 },
    );
  });
});

describe('model and id normalization', () => {
  it('computes FSRS-6 (default weights w[2] and initial difficulty after first Good)', async () => {
    const s = await applyReview({
      cardId: CARD,
      before: initialSchedule(),
      grade: 3,
      at: '2026-01-01T08:00:00.000Z',
      snapshot: base,
    });
    expect(s.stability).toBe(2.3065);
    expect(s.difficulty).toBe(2.11810397);
  });

  it('treats upper-case ids like lower-case ids', async () => {
    const lower = uuid(0xabcdef);
    const upper = lower.toUpperCase();
    const { logs, schedule } = await simulate(lower, longHistory());
    const first = await applyReview({
      cardId: upper,
      before: initialSchedule(),
      grade: 3,
      at: '2026-01-01T08:00:00.000Z',
      snapshot: base,
    });
    expect(first).toEqual(logs[0]!.fsrsAfter);
    const upperLogs = logs.map((l) => ({ ...l, id: l.id.toUpperCase(), cardId: upper }));
    expect(await recomputeSchedule(lower, upperLogs)).toEqual(schedule);
    expect(await recomputeSchedule(upper, logs)).toEqual(schedule);
  });
});

describe('golden vectors', () => {
  const golden = JSON.parse(
    readFileSync(new URL('./fixtures/golden.json', import.meta.url), 'utf8'),
  ) as GoldenCase[];

  it('recompute from the stored logs gives the stored expectation', async () => {
    expect(golden.length).toBeGreaterThan(0);
    for (const c of golden) {
      expect(await recomputeSchedule(c.cardId, c.logs), c.name).toEqual(c.expected);
    }
  });

  it('daily counts from the stored logs give the stored expectation', () => {
    const withToday = golden.filter((c) => c.today);
    expect(withToday.length).toBeGreaterThan(0);
    for (const c of withToday) {
      const t = c.today!;
      const o = { timezone: t.timezone, dayStartHour: t.dayStartHour };
      expect(countToday(c.logs, () => 'deck', t.day, o).get('deck') ?? null, c.name).toEqual(
        t.expected,
      );
    }
  });

  it('regenerating the cases gives the stored file (ts-fsrs drift guard)', async () => {
    expect(json(await buildGolden())).toEqual(golden);
  });
});
