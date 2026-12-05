import { DEFAULT_SETTINGS } from '@kartei/core';
import { describe, expect, it, vi } from 'vitest';

let failNext = true;
vi.mock('ts-fsrs', async (orig) => {
  const actual = await orig<typeof import('ts-fsrs')>();
  return {
    ...actual,
    DefaultScheduler: (...args: Parameters<typeof actual.DefaultScheduler>) => {
      if (failNext) {
        failNext = false;
        return Promise.reject(new Error('boom'));
      }
      return actual.DefaultScheduler(...args);
    },
  };
});

describe('scheduler cache', () => {
  it('does not keep a rejected scheduler promise', async () => {
    const { applyReview, initialSchedule, snapshotFromSettings } = await import('./fsrs.js');
    const input = {
      cardId: '00000000-0000-4000-8000-000000000001',
      before: initialSchedule(),
      grade: 3 as const,
      at: '2026-01-01T08:00:00.000Z',
      snapshot: snapshotFromSettings({ ...DEFAULT_SETTINGS, desiredRetention: 0.85 }),
    };
    await expect(applyReview(input)).rejects.toThrow('boom');
    expect((await applyReview(input)).reps).toBe(1);
  });
});
