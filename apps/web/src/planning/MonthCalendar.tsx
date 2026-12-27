import { useTranslation } from 'react-i18next';
import { Icon } from '@kartei/ui';
import { formatDate, monthGrid } from './calendar';
import type { DayKindView } from './dayKinds';

export interface MonthCalendarProps {
  year: number;
  month0: number;
  today: string;
  selected: string | null;
  /** Day kind key per date. */
  kindByDate: ReadonlyMap<string, string>;
  kinds: readonly DayKindView[];
  onSelect: (date: string) => void;
  onMonth: (by: number) => void;
}

/** Month view: tap a day to choose its kind. Kinds are shown by label, not by color alone. */
export function MonthCalendar({
  year,
  month0,
  today,
  selected,
  kindByDate,
  kinds,
  onSelect,
  onMonth,
}: MonthCalendarProps) {
  const { t, i18n } = useTranslation();
  const locale = i18n.language;
  const labelOf = (key: string) =>
    kinds.find((k) => k.key === key)?.label ?? t('planning.kinds.removed');
  const monthName = formatDate(`${year}-${String(month0 + 1).padStart(2, '0')}-01`, locale, {
    month: 'long',
    year: 'numeric',
  });
  // 2024-01-01 was a Monday.
  const weekdays = Array.from({ length: 7 }, (_, i) =>
    formatDate(`2024-01-0${i + 1}`, locale, { weekday: 'short' }),
  );
  return (
    <div className="ka-glass flex flex-col gap-3 p-4">
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => onMonth(-1)}
          aria-label={t('planning.calendar.prev')}
          className="ka-btn ka-btn--glass ka-btn--icon"
        >
          <Icon name="chevron" className="rotate-180" />
        </button>
        <h3 className="text-lg font-semibold" aria-live="polite">
          {monthName}
        </h3>
        <button
          type="button"
          onClick={() => onMonth(1)}
          aria-label={t('planning.calendar.next')}
          className="ka-btn ka-btn--glass ka-btn--icon"
        >
          <Icon name="chevron" />
        </button>
      </div>
      <table className="w-full table-fixed border-separate border-spacing-1 text-center">
        <thead>
          <tr>
            {weekdays.map((w) => (
              <th key={w} scope="col" className="text-xs font-medium text-muted">
                {w}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {monthGrid(year, month0).map((week) => (
            <tr key={week.find((d) => d !== null) ?? 'empty'}>
              {week.map((date, i) => {
                if (!date) return <td key={`gap-${i}`} />;
                const kind = kindByDate.get(date);
                const dayNumber = Number(date.slice(8));
                const full = formatDate(date, locale, { day: 'numeric', month: 'long' });
                return (
                  <td key={date}>
                    <button
                      type="button"
                      data-date={date}
                      aria-pressed={selected === date}
                      aria-current={date === today ? 'date' : undefined}
                      aria-label={
                        kind
                          ? t('planning.calendar.dayWithKind', { date: full, kind: labelOf(kind) })
                          : full
                      }
                      onClick={() => onSelect(date)}
                      className={`ka-btn ka-btn--compact flex w-full flex-col items-center gap-0 px-0 ${
                        selected === date ? 'ka-btn--primary' : 'ka-btn--glass'
                      }`}
                    >
                      <span>{dayNumber}</span>
                      <span
                        aria-hidden="true"
                        className="max-w-full truncate text-[0.625rem] leading-3"
                      >
                        {kind ? labelOf(kind) : '\u00a0'}
                      </span>
                    </button>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
