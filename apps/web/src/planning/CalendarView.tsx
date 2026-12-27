import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useLive } from '../store/useLive';
import { monthRange, shiftMonth } from './calendar';
import { DayKindPicker } from './DayKindPicker';
import type { DayKindView } from './dayKinds';
import { LoadWarning } from './LoadWarning';
import { MonthCalendar } from './MonthCalendar';

/** Month calendar with day kinds (ADR 0019 section 5). */
export function CalendarView({ today, kinds }: { today: string; kinds: readonly DayKindView[] }) {
  const { t } = useTranslation();
  const [view, setView] = useState<{ year: number; month0: number } | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const shown = view ?? { year: Number(today.slice(0, 4)), month0: Number(today.slice(5, 7)) - 1 };
  const range = monthRange(shown.year, shown.month0);
  const plans = useLive((s) => s.dayPlans.listRange(range.from, range.to), [range.from, range.to]);
  const kindByDate = new Map(
    (plans.status === 'ready' ? plans.value : []).map((p) => [p.date, p.kind]),
  );
  return (
    <>
      <p className="text-secondary">{t('planning.intro')}</p>
      <LoadWarning />
      <MonthCalendar
        year={shown.year}
        month0={shown.month0}
        today={today}
        selected={selected}
        kindByDate={kindByDate}
        kinds={kinds}
        onSelect={setSelected}
        onMonth={(by) => setView(shiftMonth(shown.year, shown.month0, by))}
      />
      {selected ? (
        <DayKindPicker
          key={selected}
          date={selected}
          kinds={kinds}
          current={kindByDate.get(selected)}
          className="ka-glass p-4"
        />
      ) : (
        <p className="text-sm text-muted">{t('planning.pick.hint')}</p>
      )}
    </>
  );
}
