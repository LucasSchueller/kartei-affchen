import { describe, expect, it } from 'vitest';
import { monthGrid, monthRange, shiftMonth } from './calendar';

describe('calendar helpers', () => {
  it('builds Monday-first weeks with empty cells around the month', () => {
    // December 2026 starts on a Tuesday and ends on a Thursday.
    const weeks = monthGrid(2026, 11);
    expect(weeks[0]).toEqual([
      null,
      '2026-12-01',
      '2026-12-02',
      '2026-12-03',
      '2026-12-04',
      '2026-12-05',
      '2026-12-06',
    ]);
    expect(weeks.at(-1)).toEqual([
      '2026-12-28',
      '2026-12-29',
      '2026-12-30',
      '2026-12-31',
      null,
      null,
      null,
    ]);
    expect(weeks.every((w) => w.length === 7)).toBe(true);
  });

  it('moves across year boundaries and finds month ends', () => {
    expect(shiftMonth(2026, 11, 1)).toEqual({ year: 2027, month0: 0 });
    expect(shiftMonth(2027, 0, -1)).toEqual({ year: 2026, month0: 11 });
    expect(monthRange(2028, 1)).toEqual({ from: '2028-02-01', to: '2028-02-29' });
  });
});
