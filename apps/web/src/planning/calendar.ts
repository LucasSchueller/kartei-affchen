/** Pure calendar helpers on 'YYYY-MM-DD' strings (no time zone involved). */

export const pad = (n: number): string => String(n).padStart(2, '0');

export const isoDate = (year: number, month0: number, day: number): string =>
  `${year}-${pad(month0 + 1)}-${pad(day)}`;

/** Weeks of a month, Monday first; days outside the month are null. */
export function monthGrid(year: number, month0: number): (string | null)[][] {
  const first = new Date(Date.UTC(year, month0, 1));
  const lead = (first.getUTCDay() + 6) % 7;
  const length = new Date(Date.UTC(year, month0 + 1, 0)).getUTCDate();
  const cells: (string | null)[] = [
    ...Array.from({ length: lead }, () => null),
    ...Array.from({ length }, (_, i) => isoDate(year, month0, i + 1)),
  ];
  while (cells.length % 7 !== 0) cells.push(null);
  const weeks: (string | null)[][] = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
  return weeks;
}

export function shiftMonth(
  year: number,
  month0: number,
  by: number,
): { year: number; month0: number } {
  const d = new Date(Date.UTC(year, month0 + by, 1));
  return { year: d.getUTCFullYear(), month0: d.getUTCMonth() };
}

/** First and last day of a month. */
export function monthRange(year: number, month0: number): { from: string; to: string } {
  const last = new Date(Date.UTC(year, month0 + 1, 0)).getUTCDate();
  return { from: isoDate(year, month0, 1), to: isoDate(year, month0, last) };
}

export function formatDate(date: string, locale: string, opts: Intl.DateTimeFormatOptions): string {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  return new Intl.DateTimeFormat(locale, { timeZone: 'UTC', ...opts }).format(
    new Date(Date.UTC(y, m - 1, d)),
  );
}

/** Monday of the week a day belongs to. */
export function weekStart(date: string): string {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  const lead = (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7;
  return new Date(Date.UTC(y, m - 1, d - lead)).toISOString().slice(0, 10);
}
