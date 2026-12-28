import { useTranslation } from 'react-i18next';
import { ActionErrorNotice } from '../errors/ActionErrorNotice';
import { useAction } from '../errors/useAction';
import { useStore } from '../store/StoreProvider';
import { formatDate } from './calendar';
import { clearDayKind, setDayKind } from './dayPlans';
import type { DayKindView } from './dayKinds';

/** Chooses the kind of one day; shared by the calendar and the study plan. */
export function DayKindPicker({
  date,
  kinds,
  current,
  className = '',
}: {
  date: string;
  kinds: readonly DayKindView[];
  /** Key of the kind set for the day, if any. */
  current: string | undefined;
  className?: string;
}) {
  const { t, i18n } = useTranslation();
  const store = useStore();
  const { error, run } = useAction('planning');
  const choose = (kind: DayKindView | null) =>
    run(() => (kind ? setDayKind(store, date, kind) : clearDayKind(store, date)));
  const name = `day-kind-${date}`;
  return (
    <>
      <fieldset className={`flex flex-col gap-2 ${className}`}>
        {/* Floating takes it off the edge of the surface, where browsers draw a legend. */}
        <legend className="float-left font-medium">
          {t('planning.pick.title', {
            date: formatDate(date, i18n.language, {
              weekday: 'long',
              day: 'numeric',
              month: 'long',
            }),
          })}
        </legend>
        {kinds.map((k) => (
          <label key={k.key} className="flex min-h-10 cursor-pointer items-center gap-3">
            <input
              type="radio"
              name={name}
              checked={current === k.key}
              onChange={() => void choose(k)}
            />
            <span>{k.label}</span>
            <span className="text-sm text-muted">
              {k.minutes === null
                ? t('planning.minutesNone')
                : t('planning.minutes', { count: k.minutes })}
            </span>
          </label>
        ))}
        <label className="flex min-h-10 cursor-pointer items-center gap-3">
          <input
            type="radio"
            name={name}
            checked={current === undefined}
            onChange={() => void choose(null)}
          />
          <span>{t('planning.pick.standard')}</span>
        </label>
      </fieldset>
      <ActionErrorNotice error={error} lead={t('planning.error')} />
    </>
  );
}
