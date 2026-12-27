import { useId, useMemo, type CSSProperties } from 'react';
import { useTranslation } from 'react-i18next';
import { dayOffEffect, type PlanDay } from '@kartei/scheduler';
import { Icon } from '@kartei/ui';
import { formatDate } from './calendar';
import { DayKindPicker } from './DayKindPicker';
import type { DayKindView } from './dayKinds';
import { cardsText, minutesOf, roundedMinutes, shortfallText } from './planText';
import type { PlanData } from './studyPlan';

/** What happens if nothing is learned on the day. Only calculated while the day is open. */
function DayOff({ day, data }: { day: PlanDay; data: PlanData }) {
  const { t, i18n } = useTranslation();
  const effect = useMemo(
    () => dayOffEffect(data.prepared, data.budgetOf, data.plan, day.date),
    [data, day.date],
  );
  const names = new Map(data.exams.map((e) => [e.exam.id, e.exam.name]));
  return (
    <div className="ka-notice" data-testid="plan-day-off">
      <h5 className="font-semibold">{t('plan.off.title')}</h5>
      {effect.moved === 0 ? (
        <p>{t('plan.off.nothing')}</p>
      ) : (
        <p>
          {t('plan.off.moved', { count: effect.moved })}{' '}
          {effect.busiest &&
            t('plan.off.busiest', {
              weekday: formatDate(effect.busiest.date, i18n.language, { weekday: 'long' }),
              count: roundedMinutes(effect.busiest.minutes),
            })}
        </p>
      )}
      {effect.moved > 0 && effect.exams.length > 0 && (
        <ul className="flex flex-col gap-1">
          {effect.exams.map(({ id, before, after }) => (
            <li key={id}>
              <strong className="font-medium">{t('plan.off.exam', { name: names.get(id) })}</strong>{' '}
              {after.enough
                ? t('plan.off.stillEnough')
                : before.introduced === after.introduced && before.openReviews === after.openReviews
                  ? t('plan.off.same')
                  : after.introduced < before.introduced
                    ? t('plan.off.fewer', { before: before.introduced, after: after.introduced })
                    : shortfallText(t, after)}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** One day of the plan; opens to its topics, the "what if" and the kind of the day. */
export function PlanDayRow({
  day,
  data,
  kinds,
  kind,
  longest,
  open,
  onToggle,
}: {
  day: PlanDay;
  data: PlanData;
  kinds: readonly DayKindView[];
  kind: string | undefined;
  /** Minutes of the longest day shown, the full width of the bar. */
  longest: number;
  open: boolean;
  onToggle: () => void;
}) {
  const { t, i18n } = useTranslation();
  const panel = useId();
  const minutes = roundedMinutes(minutesOf(day));
  const cards = cardsText(t, day);
  const isToday = day.date === data.today;
  const kindLabel =
    kind === undefined
      ? undefined
      : (kinds.find((k) => k.key === kind)?.label ?? t('planning.kinds.removed'));
  const exams = data.exams.filter((e) => day.examIds.includes(e.exam.id));
  const width = (part: number): CSSProperties => ({ width: `${(part / longest) * 100}%` });
  return (
    <li data-testid="plan-day" data-date={day.date}>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={open ? panel : undefined}
        onClick={onToggle}
        className="ka-plan-day"
      >
        <span className="flex w-14 flex-none flex-col">
          <span className="font-medium">
            {isToday ? t('plan.today') : formatDate(day.date, i18n.language, { weekday: 'short' })}
          </span>
          <span className="text-sm text-muted">
            {formatDate(day.date, i18n.language, { day: 'numeric', month: 'numeric' })}
          </span>
        </span>
        <span className="flex min-w-0 flex-1 flex-col gap-1">
          {exams.map((e) => (
            <span key={e.exam.id} className="flex items-center gap-1.5 font-medium text-primary">
              <Icon name="target" size={16} className="flex-none" />
              <span className="min-w-0 break-words">
                {t('plan.examDay', { name: e.exam.name })}
              </span>
            </span>
          ))}
          <span className="text-sm text-secondary">
            {cards ||
              (day.budget === 0
                ? (kindLabel ?? t('plan.dayOff'))
                : isToday
                  ? t('plan.nothingToday')
                  : t('plan.nothing'))}
          </span>
          {minutes > 0 && (
            <span className="ka-plan-bar" aria-hidden="true">
              <span data-part="review" style={width(day.reviewMinutes)} />
              <span data-part="new" style={width(day.newMinutes)} />
            </span>
          )}
          {kindLabel && !(day.budget === 0 && !cards) && (
            <span className="text-sm text-muted">{kindLabel}</span>
          )}
        </span>
        {minutes > 0 && (
          <span className="flex-none text-right font-medium">
            {t('plan.minutes', { count: minutes })}
          </span>
        )}
        <Icon name={open ? 'up' : 'down'} size={20} className="flex-none text-muted" />
      </button>
      {open && (
        <div id={panel} className="flex flex-col gap-4 px-4 pt-2 pb-4">
          {day.decks.length > 0 && (
            <ul className="flex flex-col gap-1">
              {day.decks.map((d) => (
                <li key={d.deckId} className="flex flex-wrap justify-between gap-x-3">
                  <span className="min-w-0 break-words">{data.deckNames.get(d.deckId)}</span>
                  <span className="text-sm text-muted">{cardsText(t, d)}</span>
                </li>
              ))}
            </ul>
          )}
          {day.waiting > 0 && (
            <p className="text-sm text-secondary">{t('plan.waiting', { count: day.waiting })}</p>
          )}
          {day.budget !== 0 && <DayOff day={day} data={data} />}
          <DayKindPicker date={day.date} kinds={kinds} current={kind} />
        </div>
      )}
    </li>
  );
}
