import { useMemo, useState } from 'react';
import { Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { studyDay } from '@kartei/scheduler';
import { Icon } from '@kartei/ui';
import { useStore } from '../store/StoreProvider';
import { useLive } from '../store/useLive';
import { ActionErrorNotice } from '../errors/ActionErrorNotice';
import { useAction } from '../errors/useAction';
import { NavRow } from '../settings/rows';
import { formatDate, monthRange, shiftMonth } from './calendar';
import { clearDayKind, setDayKind } from './dayPlans';
import { dayKindViews } from './dayKinds';
import { MonthCalendar } from './MonthCalendar';
import { LoadWarning } from './LoadWarning';
import { usePageTitle } from '../pageTitle';

/** Planning: month calendar with day kinds, the kinds and the default budget (ADR 0019 section 5). */
export function PlanningPage() {
  const { t, i18n } = useTranslation();
  usePageTitle(t('planning.title'));
  const store = useStore();
  const user = useLive((s) => s.settings.getUser(), [], { critical: true });
  const today = useMemo(() => {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const u = user.status === 'ready' ? user.value : undefined;
    return studyDay(new Date().toISOString(), {
      timezone: u?.timezone ?? tz,
      dayStartHour: u?.dayStartHour ?? 4,
    });
  }, [user]);
  const [view, setView] = useState<{ year: number; month0: number } | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const { error, run } = useAction('planning');
  const shown = view ?? { year: Number(today.slice(0, 4)), month0: Number(today.slice(5, 7)) - 1 };
  const range = monthRange(shown.year, shown.month0);
  const plans = useLive((s) => s.dayPlans.listRange(range.from, range.to), [range.from, range.to]);

  if (user.status !== 'ready') return <p role="status">{t('store.loading')}</p>;
  const kinds = dayKindViews(user.value, t);
  const kindByDate = new Map(
    (plans.status === 'ready' ? plans.value : []).map((p) => [p.date, p.kind]),
  );
  const current = selected ? kindByDate.get(selected) : undefined;

  async function choose(key: string | null) {
    if (!selected) return;
    await run(async () => {
      const kind = kinds.find((k) => k.key === key);
      if (kind) await setDayKind(store, selected, kind);
      else await clearDayKind(store, selected);
    });
  }

  return (
    <section className="flex flex-col gap-6">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-2xl font-semibold">{t('planning.title')}</h2>
        <Link to="/pruefungen" className="ka-btn ka-btn--glass ka-btn--compact">
          <Icon name="listChecks" size={16} />
          {t('planning.toExams')}
        </Link>
      </div>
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
        <fieldset className="ka-glass flex flex-col gap-2 p-4">
          <legend className="px-1 font-medium">
            {t('planning.pick.title', {
              date: formatDate(selected, i18n.language, {
                weekday: 'long',
                day: 'numeric',
                month: 'long',
              }),
            })}
          </legend>
          {kinds.map((k) => (
            <label key={k.key} className="flex items-center gap-2">
              <input
                type="radio"
                name="day-kind"
                checked={current === k.key}
                onChange={() => void choose(k.key)}
              />
              <span>{k.label}</span>
              <span className="text-sm text-muted">
                {k.minutes === null
                  ? t('planning.minutesNone')
                  : t('planning.minutes', { count: k.minutes })}
              </span>
            </label>
          ))}
          <label className="flex items-center gap-2">
            <input
              type="radio"
              name="day-kind"
              checked={current === undefined}
              onChange={() => void choose(null)}
            />
            <span>{t('planning.pick.standard')}</span>
          </label>
        </fieldset>
      ) : (
        <p className="text-sm text-muted">{t('planning.pick.hint')}</p>
      )}
      <ActionErrorNotice error={error} lead={t('planning.error')} />
      <div className="ka-card ka-list">
        <NavRow
          to="/einstellungen/lerntag"
          icon="clock"
          title={t('planning.toStudyDay')}
          hint={t('planning.toStudyDayHint')}
        />
      </div>
    </section>
  );
}
