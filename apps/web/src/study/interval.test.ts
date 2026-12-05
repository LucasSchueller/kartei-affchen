import { describe, expect, it } from 'vitest';
import { formatInterval } from './interval';

describe('formatInterval', () => {
  it('picks a readable unit', () => {
    expect(formatInterval(30_000)).toEqual({ unit: 'minutes', count: 1 });
    expect(formatInterval(10 * 60_000)).toEqual({ unit: 'minutes', count: 10 });
    expect(formatInterval(3 * 3_600_000)).toEqual({ unit: 'hours', count: 3 });
    expect(formatInterval(4 * 86_400_000)).toEqual({ unit: 'days', count: 4 });
    expect(formatInterval(90 * 86_400_000)).toEqual({ unit: 'months', count: 3 });
    expect(formatInterval(730 * 86_400_000)).toEqual({ unit: 'years', count: 2 });
  });
});
