import { DEFAULT_SETTINGS } from '@kartei/core';
import { expect, it } from 'vitest';
import { shiftDay } from './day.js';
import { initialSchedule, snapshotFromSettings } from './fsrs.js';
import { prepareStudyPlan, simulateStudyPlan, type StudyPlanCard } from './study-plan.js';

it('plans 10,000 cards and three exams over half a year', async () => {
  const day = { timezone: 'Europe/Berlin', dayStartHour: 4 };
  const today = '2026-03-02';
  const snapshot = snapshotFromSettings(DEFAULT_SETTINGS, null, day);
  const cards = Array.from({ length: 10_000 }, (_, n): StudyPlanCard => {
    const base = { deckId: `d${n % 40}`, examIds: [`x${n % 3}`], regular: true };
    if (n % 3 === 0) return { ...base, schedule: initialSchedule() };
    const stability = 1 + ((n * 7919) % 2000) / 10;
    const due = n % 60;
    return {
      ...base,
      schedule: {
        ...initialSchedule(),
        state: 2,
        status: 'review',
        stability,
        difficulty: 1 + (n % 9),
        scheduledDays: Math.ceil(stability),
        due: `${shiftDay(today, due)}T09:00:00.000Z`,
        lastReview: `${shiftDay(today, due - Math.ceil(stability))}T09:00:00.000Z`,
      },
    };
  });
  const started = performance.now();
  const prepared = await prepareStudyPlan({
    now: `${today}T09:00:00.000Z`,
    day,
    cards,
    decks: Array.from({ length: 40 }, (_, n) => ({
      id: `d${n}`,
      parentId: null,
      newPerDay: 5,
      snapshot,
    })),
    exams: [30, 90, 180].map((n, k) => ({
      id: `x${k}`,
      date: shiftDay(today, n),
      targetRetention: 0.9,
      newPerDay: 20,
    })),
    estimate: { newSeconds: 40, reviewSeconds: 20 },
  });
  const ready = performance.now();
  simulateStudyPlan(prepared, () => 60);
  const done = performance.now();
  expect(ready - started).toBeLessThan(3000);
  expect(done - ready).toBeLessThan(300);
});
