import { useMemo, type CSSProperties } from 'react';
import { useTranslation } from 'react-i18next';
import type { DayActivity } from '@kartei/stats';

/** Monday-first weekday (0..6) of a `YYYY-MM-DD` study day. */
export function weekdayOf(day: string): number {
  const [y, m, d] = day.split('-').map(Number) as [number, number, number];
  return (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7;
}

const CELL = 12;
const GAP = 2;

/** Opacity step 1..4 of a day relative to the busiest day; 0 for a day without reviews. */
export function levelOf(count: number, max: number): 0 | 1 | 2 | 3 | 4 {
  if (count <= 0 || max <= 0) return 0;
  return Math.min(4, Math.ceil((count / max) * 4)) as 1 | 2 | 3 | 4;
}

const LEVEL_OPACITY = [0, 0.3, 0.5, 0.75, 1] as const;

/** Heatmap of study days (weeks as columns, Monday on top) plus a monthly table for screen readers. */
export function Heatmap({ days }: { days: readonly DayActivity[] }) {
  const { t } = useTranslation();
  const { cells, weeks, max, months } = useMemo(() => {
    const first = days.length > 0 ? weekdayOf(days[0]!.day) : 0;
    let maxCount = 0;
    const byMonth = new Map<string, { reviews: number; active: number }>();
    const cellList = days.map((d, i) => {
      maxCount = Math.max(maxCount, d.count);
      const m = byMonth.get(d.day.slice(0, 7)) ?? { reviews: 0, active: 0 };
      m.reviews += d.count;
      if (d.count > 0) m.active += 1;
      byMonth.set(d.day.slice(0, 7), m);
      return { ...d, col: Math.floor((i + first) / 7), row: (i + first) % 7 };
    });
    return {
      cells: cellList,
      weeks: Math.floor((days.length - 1 + first) / 7) + 1,
      max: maxCount,
      months: [...byMonth],
    };
  }, [days]);
  const step = CELL + GAP;
  return (
    <div>
      <div className="overflow-x-auto">
        <svg
          aria-hidden="true"
          width={weeks * step}
          height={7 * step}
          viewBox={`0 0 ${weeks * step} ${7 * step}`}
          data-testid="heatmap"
        >
          {cells.map((c) => {
            const level = levelOf(c.count, max);
            return (
              <rect
                key={c.day}
                data-day={c.day}
                data-count={c.count}
                data-level={level}
                x={c.col * step}
                y={c.row * step}
                width={CELL}
                height={CELL}
                rx={3}
                fill={level === 0 ? 'var(--ka-border-subtle)' : 'var(--ka-primary)'}
                fillOpacity={level === 0 ? 1 : LEVEL_OPACITY[level]}
              >
                <title>{t('stats.heatmap.cell', { day: c.day, count: c.count })}</title>
              </rect>
            );
          })}
        </svg>
      </div>
      <p className="mt-1 flex items-center gap-1 text-sm text-muted" aria-hidden="true">
        {t('stats.heatmap.less')}
        <svg width={5 * step} height={CELL}>
          {LEVEL_OPACITY.map((o, i) => (
            <rect
              key={o}
              x={i * step}
              width={CELL}
              height={CELL}
              rx={3}
              fill={i === 0 ? 'var(--ka-border-subtle)' : 'var(--ka-primary)'}
              fillOpacity={i === 0 ? 1 : o}
            />
          ))}
        </svg>
        {t('stats.heatmap.more')}
      </p>
      <div className="sr-only">
        <table data-testid="heatmap-table">
          <caption>{t('stats.heatmap.tableCaption')}</caption>
          <thead>
            <tr>
              <th scope="col">{t('stats.heatmap.month')}</th>
              <th scope="col">{t('stats.heatmap.reviews')}</th>
              <th scope="col">{t('stats.heatmap.activeDays')}</th>
            </tr>
          </thead>
          <tbody>
            {months.map(([month, m]) => (
              <tr key={month}>
                <th scope="row">{month}</th>
                <td>{m.reviews}</td>
                <td>{m.active}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export interface BarSeries {
  key: string;
  label: string;
  /** CSS color, a design token such as `var(--ka-primary)`. */
  color: string;
}

export interface BarRow {
  day: string;
  values: readonly number[];
}

const BAR_W = 14;
const BAR_GAP = 4;
const BAR_H = 100;

/** Stacked bars per day with a table alternative (series as columns). */
export function StackedBars({
  rows,
  series,
  caption,
  dayLabel,
  testId,
}: {
  rows: readonly BarRow[];
  series: readonly BarSeries[];
  caption: string;
  dayLabel: string;
  testId: string;
}) {
  const max = Math.max(1, ...rows.map((r) => r.values.reduce((a, b) => a + b, 0)));
  const width = rows.length * (BAR_W + BAR_GAP);
  return (
    <div>
      <div className="overflow-x-auto">
        <svg
          aria-hidden="true"
          width={width}
          height={BAR_H}
          viewBox={`0 0 ${width} ${BAR_H}`}
          data-testid={testId}
        >
          {rows.map((r, i) => {
            let y = BAR_H;
            return (
              <g
                key={r.day}
                data-day={r.day}
                className="ka-bar-in"
                style={{ '--ka-i': i } as CSSProperties}
              >
                {r.values.map((v, s) => {
                  const h = (v / max) * (BAR_H - 2);
                  y -= h;
                  return h > 0 ? (
                    <rect
                      key={series[s]!.key}
                      x={i * (BAR_W + BAR_GAP)}
                      y={y}
                      width={BAR_W}
                      height={h}
                      rx={2}
                      fill={series[s]!.color}
                    />
                  ) : null;
                })}
              </g>
            );
          })}
        </svg>
      </div>
      {series.length > 1 && (
        <ul className="mt-1 flex flex-wrap gap-3 text-sm text-muted" aria-hidden="true">
          {series.map((s) => (
            <li key={s.key} className="flex items-center gap-1">
              <svg width={10} height={10}>
                <rect width={10} height={10} rx={2} fill={s.color} />
              </svg>
              {s.label}
            </li>
          ))}
        </ul>
      )}
      <div className="sr-only">
        <table data-testid={`${testId}-table`}>
          <caption>{caption}</caption>
          <thead>
            <tr>
              <th scope="col">{dayLabel}</th>
              {series.map((s) => (
                <th key={s.key} scope="col">
                  {s.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.day}>
                <th scope="row">{r.day}</th>
                {r.values.map((v, s) => (
                  <td key={series[s]!.key}>{v}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
