import { useMemo } from 'react';
import { Link, useSearch } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { studyDay } from '@kartei/scheduler';
import { Icon } from '@kartei/ui';
import { useLive } from '../store/useLive';
import { NavRow } from '../settings/rows';
import { CalendarView } from './CalendarView';
import { dayKindViews } from './dayKinds';
import { PlanView } from './PlanView';
import { usePageTitle } from '../pageTitle';

const TABS = [
  { tab: undefined, label: 'planning.tabPlan' },
  { tab: 'kalender', label: 'planning.tabCalendar' },
] as const;

/** Planning: the study plan first (ADR 0034), the month calendar with day kinds in a second view. */
export function PlanningPage() {
  const { t } = useTranslation();
  usePageTitle(t('planning.title'));
  const { tab } = useSearch({ from: '/planung' });
  const user = useLive((s) => s.settings.getUser(), [], { critical: true });
  const today = useMemo(() => {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const u = user.status === 'ready' ? user.value : undefined;
    return studyDay(new Date().toISOString(), {
      timezone: u?.timezone ?? tz,
      dayStartHour: u?.dayStartHour ?? 4,
    });
  }, [user]);

  if (user.status !== 'ready') return <p role="status">{t('store.loading')}</p>;
  const kinds = dayKindViews(user.value, t);

  return (
    <section className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-2xl font-semibold">{t('planning.title')}</h2>
        <Link to="/pruefungen" className="ka-btn ka-btn--glass ka-btn--compact">
          <Icon name="listChecks" size={16} />
          {t('planning.toExams')}
        </Link>
      </div>
      <nav aria-label={t('planning.tabs')} className="ka-tabs">
        {TABS.map((item) => (
          <Link
            key={item.label}
            to="/planung"
            search={item.tab ? { tab: item.tab } : {}}
            activeOptions={{ exact: true, includeSearch: true }}
            replace
            className="ka-tab"
          >
            {t(item.label)}
          </Link>
        ))}
      </nav>
      {tab === 'kalender' ? (
        <CalendarView today={today} kinds={kinds} />
      ) : (
        <PlanView kinds={kinds} />
      )}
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
