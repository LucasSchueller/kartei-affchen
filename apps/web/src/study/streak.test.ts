import { describe, expect, it } from 'vitest';
import { streakOf } from './streak';

describe('streakOf', () => {
  it('counts known cards in a row, starts over after a miss and keeps the best run', () => {
    expect(streakOf([])).toEqual({ current: 0, best: 0 });
    expect(streakOf([true, true, true])).toEqual({ current: 3, best: 3 });
    expect(streakOf([true, true, true, false, true])).toEqual({ current: 1, best: 3 });
  });
});
