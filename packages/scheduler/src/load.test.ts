import { DEFAULT_SETTINGS } from '@kartei/core';
import { describe, expect, it } from 'vitest';
import { initialSchedule, snapshotFromSettings } from './fsrs.js';
import { forecastLoad, summarizeLoad, type LoadDeck, type LoadInput } from './load.js';

const day = { timezone: 'Europe/Berlin', dayStartHour: 4 };
const now = '2026-03-02T09:00:00.000Z';
const estimate = { newSeconds: 60, reviewSeconds: 30 };
const snapshot = snapshotFromSettings(DEFAULT_SETTINGS, null, day);

const deck = (id: string, over: Partial<LoadDeck> = {}): LoadDeck => ({
  id,
  parentId: null,
  newPerDay: 2,
  snapshot,
  newCards: 1000,
  ...over,
});

const run = (over: Partial<LoadInput>) =>
  forecastLoad({ now, day, cards: [], decks: [], estimate, ...over });

describe('forecastLoad', () => {
  it('counts existing cards on their due day, overdue ones today, with forgetting', async () => {
    const card = (due: string) => ({
      deckId: 'a',
      schedule: { ...initialSchedule(), state: 2 as const, due },
    });
    const loads = await run({
      cards: [
        card('2026-02-01T09:00:00.000Z'),
        card('2026-03-05T09:00:00.000Z'),
        card('2026-07-01T09:00:00.000Z'),
        { deckId: 'a', schedule: initialSchedule() },
      ],
    });
    expect(loads).toHaveLength(30);
    expect(loads[0]).toMatchObject({ day: '2026-03-02', newMinutes: 0, newCards: 0 });
    expect(loads[0]!.dueMinutes).toBeCloseTo((30 * 1.1) / 60);
    expect(loads[3]!.dueMinutes).toBeCloseTo((30 * 1.1) / 60);
    expect(loads.reduce((s, l) => s + l.dueMinutes, 0)).toBeCloseTo((2 * 30 * 1.1) / 60);
  });

  it('adds new cards every day and their repetitions on later days', async () => {
    const loads = await run({ decks: [deck('a')] });
    // Day one: new answer plus the learning step for each of the two cards.
    expect(loads[0]!.newMinutes).toBeCloseTo((2 * (60 + 30)) / 60);
    expect(loads.every((l) => l.newCards === 2)).toBe(true);
    expect(loads[29]!.newMinutes).toBeGreaterThan(loads[0]!.newMinutes);
  });

  it('asks for more repetitions with a higher retention and stops when the cards run out', async () => {
    const high = { ...snapshot, desiredRetention: 0.97 };
    const total = async (d: LoadDeck) =>
      (await run({ decks: [d] })).reduce((s, l) => s + l.newMinutes, 0);
    expect(await total(deck('a', { snapshot: high }))).toBeGreaterThan(await total(deck('a')));
    const few = await run({ decks: [deck('a', { newCards: 3 })] });
    expect(few.map((l) => l.newCards).slice(0, 3)).toEqual([2, 1, 0]);
  });

  it('caps a subtree with the limit of its parent', async () => {
    const loads = await run({
      decks: [
        deck('a', { newPerDay: 3, newCards: 1 }),
        deck('b', { parentId: 'a', newPerDay: 10 }),
        deck('c', { newPerDay: 1 }),
      ],
      days: 2,
    });
    expect(loads.map((l) => l.newCards)).toEqual([4, 4]);
  });
});

describe('summarizeLoad', () => {
  const loads = [
    { day: 'a', dueMinutes: 10, newMinutes: 10, newCards: 1 },
    { day: 'b', dueMinutes: 0, newMinutes: 20, newCards: 1 },
  ];

  it('warns only when the mean exceeds a general budget', () => {
    expect(summarizeLoad(loads, [null, null])).toEqual({ meanMinutes: 20, overBudget: false });
    expect(summarizeLoad(loads, [15, 15]).overBudget).toBe(true);
    expect(summarizeLoad(loads, [30, 30]).overBudget).toBe(false);
    expect(summarizeLoad(loads, [0, 60]).overBudget).toBe(false);
    expect(summarizeLoad([...loads, ...loads], [0, null, null, null]).overBudget).toBe(false);
  });
});
