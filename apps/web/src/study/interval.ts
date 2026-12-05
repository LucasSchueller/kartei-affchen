export type IntervalUnit = 'minutes' | 'hours' | 'days' | 'months' | 'years';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** Rounds a time span to one display unit; below one minute counts as one minute. */
export function formatInterval(ms: number): { unit: IntervalUnit; count: number } {
  const span = Math.max(0, ms);
  if (span < HOUR) return { unit: 'minutes', count: Math.max(1, Math.round(span / MINUTE)) };
  if (span < DAY) return { unit: 'hours', count: Math.round(span / HOUR) };
  const days = span / DAY;
  if (days < 30) return { unit: 'days', count: Math.max(1, Math.round(days)) };
  if (days < 365) return { unit: 'months', count: Math.round(days / 30) };
  return { unit: 'years', count: Math.round((days / 365) * 10) / 10 };
}
