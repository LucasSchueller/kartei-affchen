import { DEFAULT_SETTINGS, type ReviewLog } from '@kartei/core';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { countToday } from './day.js';
import { recomputeSchedule, snapshotFromSettings, type Grade } from './fsrs.js';
import { simulate, type HistoryStep } from './fixtures/history.js';
import { effectiveLogs } from './undo.js';

const uuid = (n: number): string => `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;
const CARD = uuid(0xc0de);
const base = snapshotFromSettings(DEFAULT_SETTINGS);
const T = (m: number): string => new Date(Date.UTC(2026, 0, 1, 8, m)).toISOString();
const rate = (n: number, m: number, grade: Grade): HistoryStep => ({
  id: uuid(n),
  at: T(m),
  grade,
  snapshot: base,
});
const undo = (n: number, m: number, target: number): HistoryStep => ({
  id: uuid(n),
  at: T(m),
  grade: 3,
  snapshot: base,
  kind: 'undo',
  countedForFsrs: false,
  undoes: uuid(target),
});
const build = async (steps: HistoryStep[]) => (await simulate(CARD, steps)).logs;
const ids = (l: ReviewLog[]) => l.map((x) => x.id);

describe('effectiveLogs', () => {
  it('drops the undone review and the undo log itself, keeps order', async () => {
    const logs = await build([rate(1, 0, 3), rate(2, 10, 1), undo(3, 11, 2), rate(4, 12, 3)]);
    expect(ids(effectiveLogs(logs))).toEqual([uuid(1), uuid(4)]);
  });

  it('undo of the last rating restores the state before it', async () => {
    const logs = await build([rate(1, 0, 3), rate(2, 10, 3), undo(3, 11, 2)]);
    const expected = (await simulate(CARD, [rate(1, 0, 3)])).schedule;
    expect(await recomputeSchedule(CARD, logs)).toEqual(expected);
    expect(logs[2]!.fsrsAfter).toEqual(expected);
  });

  it('handles repeated undo, one rating after the other', async () => {
    const logs = await build([
      rate(1, 0, 3),
      rate(2, 10, 3),
      rate(3, 20, 4),
      undo(4, 21, 3),
      undo(5, 22, 2),
    ]);
    expect(ids(effectiveLogs(logs))).toEqual([uuid(1)]);
    expect(await recomputeSchedule(CARD, logs)).toEqual(
      (await simulate(CARD, [rate(1, 0, 3)])).schedule,
    );
  });

  it('has no effect on undo of an undo: the target undo stays in force, nothing returns', async () => {
    const logs = await build([rate(1, 0, 3), rate(2, 10, 1), undo(3, 11, 2), undo(4, 12, 3)]);
    expect(ids(effectiveLogs(logs))).toEqual([uuid(1)]);
  });

  it('ignores an undo with unknown undoes and one without undoes', async () => {
    const logs = await build([rate(1, 0, 3), undo(2, 1, 0x9999)]);
    const rest = { ...logs[1]! } as Partial<ReviewLog>;
    delete rest.undoes;
    const bare = { ...rest, id: uuid(3) } as ReviewLog;
    expect(ids(effectiveLogs([...logs, bare]))).toEqual([uuid(1)]);
    expect(await recomputeSchedule(CARD, logs)).toEqual(logs[0]!.fsrsAfter);
  });

  it('an undo of card A has no effect on a log of card B', async () => {
    const [a] = await build([rate(1, 0, 3)]);
    const b = (await simulate(uuid(0xbeef), [rate(2, 1, 3)])).logs[0]!;
    const foreign = { ...a!, id: uuid(3), kind: 'undo', countedForFsrs: false, undoes: b.id };
    expect(ids(effectiveLogs([a!, b, foreign as ReviewLog]))).toEqual([uuid(1), uuid(2)]);
  });

  it('matches ids case-insensitively', async () => {
    const logs = await build([rate(0xab, 0, 3), undo(0xcd, 1, 0xab)]);
    const upper = logs.map((l) => ({ ...l, undoes: l.undoes?.toUpperCase() }));
    expect(effectiveLogs(upper)).toEqual([]);
  });

  it('with equal timestamps the order is decided by id, undo or not', async () => {
    const logs = await build([rate(2, 5, 1), rate(1, 5, 3), rate(3, 5, 4), undo(9, 6, 1)]);
    const expected = (await simulate(CARD, [rate(2, 5, 1), rate(3, 5, 4)])).schedule;
    expect(await recomputeSchedule(CARD, logs)).toEqual(expected);
    expect(await recomputeSchedule(CARD, [...logs].reverse())).toEqual(expected);
  });

  it('is identity for histories without undo', async () => {
    const logs = await build([rate(1, 0, 3), rate(2, 10, 2)]);
    expect(effectiveLogs(logs)).toEqual(logs);
  });
});

describe('countToday with undo', () => {
  it('gives the daily allowance of an undone new card back', async () => {
    const logs = await build([rate(1, 0, 3), undo(2, 1, 1)]);
    const o = { timezone: 'UTC', dayStartHour: 4 };
    const deck = uuid(0xdec);
    expect(countToday(logs.slice(0, 1), () => deck, '2026-01-01', o).get(deck)).toEqual({
      new: 1,
      review: 0,
    });
    expect(countToday(logs, () => deck, '2026-01-01', o).get(deck)).toBeUndefined();
  });
});

describe('property: recompute with undo equals recompute without withdrawn logs', () => {
  it('holds for random histories', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(
          fc.record({
            grade: fc.constantFrom<Grade>(1, 2, 3, 4),
            gap: fc.integer({ min: 2, max: 3000 }),
            undone: fc.boolean(),
          }),
          { minLength: 1, maxLength: 12 },
        ),
        async (items) => {
          let minute = 0;
          const all: HistoryStep[] = [];
          const kept: HistoryStep[] = [];
          items.forEach((it, i) => {
            minute += it.gap;
            const step = rate(100 + i, minute, it.grade);
            all.push(step);
            if (it.undone) all.push(undo(500 + i, minute + 1, 100 + i));
            else kept.push(step);
          });
          const withUndo = (await simulate(CARD, all)).logs;
          const without = (await simulate(CARD, kept)).logs;
          expect(await recomputeSchedule(CARD, withUndo)).toEqual(
            await recomputeSchedule(CARD, without),
          );
        },
      ),
      { numRuns: 40 },
    );
  });
});
