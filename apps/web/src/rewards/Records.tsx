import type { CSSProperties } from 'react';
import { useTranslation } from 'react-i18next';
import type { PersonalBest, RecordId } from '@kartei/stats';
import { Icon, type IconName } from '@kartei/ui';

const ICONS: Record<RecordId, IconName> = {
  run: 'flame',
  memory: 'hourglass',
  nut: 'nut',
  day: 'basket',
};

export function RecordIcon({ id, earned = true }: { id: RecordId; earned?: boolean }) {
  return (
    <span
      className="ka-medal"
      data-earned={earned}
      style={{ '--ka-medal': '40px' } as CSSProperties}
    >
      <Icon name={ICONS[id]} size={20} />
    </span>
  );
}

/** The user's own bests with the day they were reached; no goal and no comparison with others. */
export function Records({ records }: { records: readonly PersonalBest[] }) {
  const { t, i18n } = useTranslation();
  const date = (day: string) =>
    new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium', timeZone: 'UTC' }).format(
      new Date(`${day}T12:00:00.000Z`),
    );
  return (
    <section className="flex flex-col gap-3">
      <div>
        <h3 className="text-lg font-semibold">{t('rewards.records.title')}</h3>
        <p className="text-sm text-muted">{t('rewards.records.hint')}</p>
      </div>
      <ul className="ka-card ka-list" data-testid="records">
        {records.map((r) => (
          <li key={r.id} className="flex items-center gap-3 px-4 py-3" data-record={r.id}>
            <RecordIcon id={r.id} earned={r.day !== null} />
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="font-medium">{t(`rewards.records.name.${r.id}`)}</span>
              <span className="text-sm text-secondary">
                {r.day === null
                  ? t('rewards.records.empty')
                  : t(`rewards.records.value.${r.id}`, { count: r.value })}
              </span>
              {r.day !== null && (
                <span className="text-sm text-muted">
                  {t('rewards.records.reached', { date: date(r.day) })}
                </span>
              )}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
