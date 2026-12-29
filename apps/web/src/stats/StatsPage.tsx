import type { IconName } from '@kartei/ui';
import { IconTile } from '../settings/rows';
import { PageTitle } from '../PageTitle';
import { useMemo } from 'react';
import { Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import type { Id } from '@kartei/core';
import type { Retention } from '@kartei/stats';
import { Mascot } from '../theme/mascot';
import { useLive } from '../store/useLive';
import { summaryOf } from '../decks/DeckPage';
import { computeStats, loadStatsData, type Stats } from './compute';
import { Heatmap, StackedBars, type BarSeries } from './charts';
import { LoadSection } from './LoadSection';
import { usePageTitle } from '../pageTitle';

const section = 'ka-glass flex flex-col gap-3 p-4';

function Section({
  icon,
  title,
  hint,
  children,
}: {
  icon: IconName;
  title: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <section className={section}>
      <div className="flex items-start gap-3">
        <IconTile name={icon} />
        <div className="min-w-0 flex-1">
          <h3 className="text-lg font-semibold">{title}</h3>
          {hint && <p className="text-sm text-muted">{hint}</p>}
        </div>
      </div>
      {children}
    </section>
  );
}

function percent(r: number): number {
  return Math.round(r * 100);
}

function RetentionValue({ r }: { r: Retention }) {
  const { t } = useTranslation();
  return r.rate === null ? (
    <span className="text-muted">{t('stats.retention.tooFew')}</span>
  ) : (
    <span>
      <strong>{t('stats.retention.value', { percent: percent(r.rate) })}</strong>{' '}
      <span className="text-sm text-muted">
        {t('stats.retention.answers', { count: r.answers })}
      </span>
    </span>
  );
}

function NoteLink({ stats, cardId, extra }: { stats: Stats; cardId: Id; extra?: string }) {
  const { t } = useTranslation();
  const note = stats.noteOfCard.get(cardId.toLowerCase());
  if (!note) return null;
  const label = summaryOf(note) ?? t('stats.weak.untitled');
  return (
    <Link to="/notes/$noteId" params={{ noteId: note.id }} className="ka-link">
      {extra ? `${label} (${extra})` : label}
    </Link>
  );
}

export function StatsView({ stats }: { stats: Stats }) {
  const { t } = useTranslation();
  const perDaySeries: BarSeries[] = [
    { key: 'new', label: t('stats.perDay.new'), color: 'var(--ka-hue-green)' },
    { key: 'review', label: t('stats.perDay.review'), color: 'var(--ka-hue-blue)' },
    { key: 'retry', label: t('stats.perDay.retry'), color: 'var(--ka-hue-amber)' },
  ];
  const forecastSeries: BarSeries[] = [
    { key: 'due', label: t('stats.forecast.due'), color: 'var(--ka-hue-blue)' },
  ];
  const deckName = (id: Id) => stats.deckNames.get(id) ?? '';
  const retentionRows = [...stats.retention.byDeck].filter(([id]) => stats.deckNames.has(id));
  const progressRows = [...stats.progress].filter(([id]) => stats.deckNames.has(id));
  const hasForecast = stats.forecast.some((d) => d.due !== 0);

  return (
    <div className="flex flex-col gap-4">
      {!stats.hasLogs && (
        <div className="ka-glass flex flex-col items-center gap-3 px-5 py-6 text-center">
          <Mascot mood="curious" size={120} label={t('aeffchen.curious')} />
          <p>{t('stats.emptyAll')}</p>
        </div>
      )}

      <Section icon="calendar" title={t('stats.heatmap.title')} hint={t('stats.heatmap.hint')}>
        {stats.hasLogs ? <Heatmap days={stats.heatmap} /> : <p>{t('stats.heatmap.empty')}</p>}
      </Section>

      <Section icon="chart" title={t('stats.perDay.title')} hint={t('stats.perDay.hint')}>
        {stats.hasLogs ? (
          <StackedBars
            testId="per-day"
            rows={stats.perDay.map((d) => ({ day: d.day, values: [d.new, d.review, d.retry] }))}
            series={perDaySeries}
            caption={t('stats.perDay.tableCaption')}
            dayLabel={t('stats.perDay.day')}
          />
        ) : (
          <p>{t('stats.perDay.empty')}</p>
        )}
      </Section>

      <Section icon="target" title={t('stats.retention.title')} hint={t('stats.retention.hint')}>
        <p data-testid="retention-overall">
          {t('stats.retention.overall')}
          {': '}
          <RetentionValue r={stats.retention.overall} />
        </p>
        {retentionRows.length > 0 && (
          <table className="w-full text-left">
            <caption className="sr-only">{t('stats.retention.tableCaption')}</caption>
            <thead className="sr-only">
              <tr>
                <th scope="col">{t('stats.retention.deck')}</th>
                <th scope="col">{t('stats.retention.title')}</th>
              </tr>
            </thead>
            <tbody>
              {retentionRows.map(([id, r]) => (
                <tr key={id}>
                  <th scope="row" className="font-normal">
                    {deckName(id)}
                  </th>
                  <td>
                    <RetentionValue r={r} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Section>

      <Section icon="clock" title={t('stats.forecast.title')} hint={t('stats.forecast.hint')}>
        {hasForecast ? (
          <StackedBars
            testId="forecast"
            rows={stats.forecast.map((d) => ({ day: d.day, values: [d.due] }))}
            series={forecastSeries}
            caption={t('stats.forecast.tableCaption')}
            dayLabel={t('stats.forecast.day')}
          />
        ) : (
          <p>{t('stats.forecast.empty')}</p>
        )}
      </Section>

      <Section icon="listChecks" title={t('stats.progress.title')} hint={t('stats.progress.hint')}>
        {progressRows.length === 0 ? (
          <p>{t('stats.progress.empty')}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left" data-testid="progress-table">
              <caption className="sr-only">{t('stats.progress.tableCaption')}</caption>
              <thead>
                <tr>
                  <th scope="col">{t('stats.progress.deck')}</th>
                  <th scope="col">{t('stats.progress.tier')}</th>
                  <th scope="col">{t('stats.progress.new')}</th>
                  <th scope="col">{t('stats.progress.working')}</th>
                  <th scope="col">{t('stats.progress.consolidated')}</th>
                </tr>
              </thead>
              <tbody>
                {progressRows.flatMap(([id, p]) =>
                  (['kern', 'vertiefung'] as const).map((tier) => (
                    <tr key={`${id}-${tier}`} data-deck={deckName(id)} data-tier={tier}>
                      <th scope="row" className="font-normal">
                        {deckName(id)}
                      </th>
                      <td>{t(`stats.progress.${tier}`)}</td>
                      <td>{p[tier].new}</td>
                      <td>{p[tier].working}</td>
                      <td>{p[tier].consolidated}</td>
                    </tr>
                  )),
                )}
              </tbody>
            </table>
          </div>
        )}
      </Section>

      <Section icon="alert" title={t('stats.weak.title')} hint={t('stats.weak.hint')}>
        {stats.weakCards.length === 0 ? (
          <p>{t('stats.weak.empty')}</p>
        ) : (
          <ul className="flex flex-col gap-1">
            {stats.weakCards.map((w) => (
              <li key={w.cardId}>
                <NoteLink
                  stats={stats}
                  cardId={w.cardId}
                  extra={t('stats.weak.card', { failed: w.failed, answers: w.answers })}
                />
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section icon="table" title={t('stats.fields.title')} hint={t('stats.fields.hint')}>
        {stats.weakFields.length === 0 ? (
          <p>{t('stats.fields.empty')}</p>
        ) : (
          <ul className="flex flex-col gap-1">
            {stats.weakFields.map((w) => (
              <li key={`${w.cardId}-${w.key}`}>
                <NoteLink
                  stats={stats}
                  cardId={w.cardId}
                  extra={t('stats.fields.entry', { key: w.key, count: w.failCount })}
                />
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section icon="timer" title={t('stats.exams.title')} hint={t('stats.exams.hint')}>
        {stats.exams.length === 0 ? (
          <p>{t('stats.exams.empty')}</p>
        ) : (
          <ul className="ka-list">
            {stats.exams.map(({ exam, readiness }) => (
              <li key={exam.id} className="flex flex-col gap-1 py-3" data-exam={exam.name}>
                <span className="font-medium">{exam.name}</span>
                <span className="text-sm text-muted">
                  {t('stats.exams.date', { date: exam.date })}
                </span>
                {readiness.total === 0 ? (
                  <span>{t('stats.exams.noCards')}</span>
                ) : (
                  <>
                    <span>
                      <strong>
                        {t('stats.exams.ready', { percent: percent(readiness.readiness) })}
                      </strong>
                    </span>
                    <span className="text-sm text-muted">
                      {t('stats.exams.learned', {
                        learned: readiness.learned,
                        total: readiness.total,
                      })}
                    </span>
                  </>
                )}
              </li>
            ))}
          </ul>
        )}
      </Section>
    </div>
  );
}

/** Statistics page: one snapshot over the repositories, computed once per change (not per render). */
export function StatsPage() {
  const { t } = useTranslation();
  usePageTitle(t('stats.title'));
  const live = useLive((s) => loadStatsData(s, new Date()), []);
  const stats = useMemo(() => (live.status === 'ready' ? computeStats(live.value) : null), [live]);
  return (
    <section className="flex flex-col gap-4">
      <PageTitle title={t('stats.title')} />
      {live.status === 'loading' && <p role="status">{t('stats.loading')}</p>}
      {live.status === 'error' && (
        <p role="alert" className="ka-notice ka-notice--error text-danger">
          {t('stats.error')}
        </p>
      )}
      {stats && <StatsView stats={stats} />}
      {stats && <LoadSection />}
    </section>
  );
}
