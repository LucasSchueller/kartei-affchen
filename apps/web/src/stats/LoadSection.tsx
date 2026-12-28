import { useTranslation } from 'react-i18next';
import { roundMinutes, useLoadForecast } from '../planning/load';
import { StackedBars, type BarSeries } from './charts';

/** "What is coming": estimated minutes per day for the next 30 days (concept 4.8). */
export function LoadSection() {
  const { t } = useTranslation();
  const load = useLoadForecast();
  const series: BarSeries[] = [
    { key: 'due', label: t('stats.load.due'), color: 'var(--ka-hue-blue)' },
    { key: 'new', label: t('stats.load.new'), color: 'var(--ka-hue-green)' },
  ];
  return (
    <section className="ka-glass flex flex-col gap-3 p-4">
      <div>
        <h3 className="text-lg font-semibold">{t('stats.load.title')}</h3>
        <p className="text-sm text-muted">{t('stats.load.hint')}</p>
      </div>
      {load.status === 'loading' && <p role="status">{t('stats.loading')}</p>}
      {load.status === 'error' && (
        <p role="alert" className="ka-notice ka-notice--error text-danger">
          {t('stats.load.error')}
        </p>
      )}
      {load.status === 'ready' &&
        (load.value.meanMinutes === 0 ? (
          <p>{t('stats.load.empty')}</p>
        ) : (
          <>
            <p data-testid="load-mean">
              {t('stats.load.mean', { minutes: Math.max(1, Math.round(load.value.meanMinutes)) })}
            </p>
            <StackedBars
              testId="load"
              rows={load.value.days.map((d) => ({
                day: d.day,
                values: [roundMinutes(d.dueMinutes), roundMinutes(d.newMinutes)],
              }))}
              series={series}
              caption={t('stats.load.tableCaption')}
              dayLabel={t('stats.load.day')}
            />
          </>
        ))}
    </section>
  );
}
