import { useMemo, useState } from 'react';
import { Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import type { PlanDay } from '@kartei/scheduler';
import { Mascot } from '../theme/mascot';
import { useLive } from '../store/useLive';
import { formatDate, weekStart } from './calendar';
import type { DayKindView } from './dayKinds';
import { PlanDayRow } from './PlanDayRow';
import { PlanExams } from './PlanExams';
import { minutesOf } from './planText';
import { useStudyPlan } from './studyPlan';

/** Days shown at first, and how many more each tap brings. */
const PAGE = 14;

/** What the coming days bring, whether it is enough, and what a missing day changes (ADR 0032). */
export function PlanView({ kinds }: { kinds: readonly DayKindView[] }) {
  const { t, i18n } = useTranslation();
  const state = useStudyPlan();
  const plans = useLive((s) => s.dayPlans.list(), []);
  const [count, setCount] = useState(PAGE);
  const [open, setOpen] = useState<string | null>(null);
  const kindByDate = useMemo(
    () => new Map((plans.status === 'ready' ? plans.value : []).map((p) => [p.date, p.kind])),
    [plans],
  );

  if (state.status === 'loading') return <p role="status">{t('store.loading')}</p>;
  if (state.status === 'error') {
    return (
      <p role="alert" className="ka-notice ka-notice--error">
        {t('plan.error')}
      </p>
    );
  }
  const data = state.value;
  const idle = data.plan.days.every((d) => d.reviews + d.newCards + d.waiting === 0);
  if (idle && data.exams.length === 0) {
    return (
      <div className="ka-glass flex flex-col items-center gap-3 px-5 py-6 text-center">
        <Mascot mood="rest" size={120} label={t('aeffchen.rest')} />
        <p className="max-w-xs">{t(data.hasCards ? 'plan.idle' : 'plan.empty')}</p>
        <Link to="/decks" className="ka-btn ka-btn--secondary">
          {t('plan.toDecks')}
        </Link>
      </div>
    );
  }

  const shown = data.plan.days.slice(0, count);
  const longest = Math.max(1, ...shown.map(minutesOf));
  const weeks = new Map<string, PlanDay[]>();
  for (const day of shown) {
    const start = weekStart(day.date);
    const list = weeks.get(start);
    if (list) list.push(day);
    else weeks.set(start, [day]);
  }
  const weekTitle = (index: number, start: string): string => {
    if (index === 0) return t('plan.thisWeek');
    if (index === 1) return t('plan.nextWeek');
    return t('plan.weekOf', {
      date: formatDate(start, i18n.language, { day: 'numeric', month: 'long' }),
    });
  };

  return (
    <>
      <PlanExams data={data} />
      <div className="flex flex-col gap-1">
        <h3 className="text-lg font-semibold">{t('plan.daysTitle')}</h3>
        <p className="text-sm text-secondary">{t('plan.daysHint')}</p>
        <p className="flex flex-wrap gap-x-4 text-sm text-secondary" aria-hidden="true">
          <span className="flex items-center gap-1.5">
            <span className="ka-plan-key" data-part="review" />
            {t('plan.reviewsKey')}
          </span>
          <span className="flex items-center gap-1.5">
            <span className="ka-plan-key" data-part="new" />
            {t('plan.newKey')}
          </span>
        </p>
      </div>
      {[...weeks].map(([start, days], index) => (
        <section key={start} className="flex flex-col gap-2">
          <h4 className="px-1 font-semibold text-secondary">{weekTitle(index, start)}</h4>
          <ul className="ka-card ka-list">
            {days.map((day) => (
              <PlanDayRow
                key={day.date}
                day={day}
                data={data}
                kinds={kinds}
                kind={kindByDate.get(day.date)}
                longest={longest}
                open={open === day.date}
                onToggle={() => setOpen(open === day.date ? null : day.date)}
              />
            ))}
          </ul>
        </section>
      ))}
      {count < data.plan.days.length && (
        <button
          type="button"
          onClick={() => setCount(count + PAGE)}
          className="ka-btn ka-btn--secondary self-center"
        >
          {t('plan.more')}
        </button>
      )}
      <p className="text-sm text-muted">{t('plan.note')}</p>
    </>
  );
}
