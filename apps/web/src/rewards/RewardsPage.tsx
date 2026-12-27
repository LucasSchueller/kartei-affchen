import type { CSSProperties } from 'react';
import { Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import type { Rewards } from '@kartei/stats';
import { Banana, Icon } from '@kartei/ui';
import { useLive } from '../store/useLive';
import { usePageTitle } from '../pageTitle';
import { Mascot } from '../theme/mascot';
import { BadgeTile } from './BadgeTile';
import { CountUp } from './CountUp';
import { loadRewards } from './data';
import { LevelBar } from './LevelBar';
import { Records } from './Records';
import { Wardrobe } from './Wardrobe';

function weekday(day: string, language: string): { short: string; long: string } {
  // Noon UTC of the calendar day, so no time zone moves it to a neighbour.
  const date = new Date(`${day}T12:00:00.000Z`);
  const format = (weekday: 'short' | 'long') =>
    new Intl.DateTimeFormat(language, { weekday, timeZone: 'UTC' }).format(date);
  return { short: format('short').slice(0, 2), long: format('long') };
}

function Week({ week }: { week: Rewards['week'] }) {
  const { t, i18n } = useTranslation();
  const active = week.filter((d) => d.active).length;
  return (
    <section className="ka-glass flex flex-col gap-3 p-4">
      <h3 className="text-lg font-semibold">{t('rewards.week.title')}</h3>
      <ul className="grid grid-cols-7 gap-1">
        {week.map((d, i) => {
          const name = weekday(d.day, i18n.language);
          return (
            <li key={d.day} className="flex flex-col items-center gap-1 text-sm text-muted">
              <span
                className="ka-day ka-list-in"
                data-active={d.active}
                style={{ '--ka-i': i } as CSSProperties}
              >
                {d.active && <Banana size={22} />}
              </span>
              <span aria-hidden="true">{name.short}</span>
              <span className="sr-only">
                {t(d.active ? 'rewards.week.active' : 'rewards.week.free', { day: name.long })}
              </span>
            </li>
          );
        })}
      </ul>
      <p className="text-sm text-muted">{t('rewards.week.count', { count: active })}</p>
    </section>
  );
}

/** `/sammlung`: bananas, level and badges. Only ever grows, there is nothing to lose. */
export function RewardsPage() {
  const { t } = useTranslation();
  usePageTitle(t('rewards.title'));
  const live = useLive((s) => loadRewards(s, new Date()), []);
  return (
    <section className="flex flex-col gap-5">
      <Link
        to="/decks"
        className="ka-link inline-flex min-h-11 items-center gap-1 self-start no-underline"
      >
        <Icon name="left" size={16} />
        {t('rewards.back')}
      </Link>
      <h2 className="text-2xl font-semibold">{t('rewards.title')}</h2>
      {live.status === 'loading' && <p role="status">{t('store.loading')}</p>}
      {live.status === 'error' && (
        <p role="alert" className="ka-notice ka-notice--error text-danger">
          {t('rewards.error')}
        </p>
      )}
      {live.status === 'ready' && (
        <>
          <div className="ka-glass flex items-center gap-4 p-4">
            <Mascot
              mood={live.value.bananas > 0 ? 'joy' : 'curious'}
              size={96}
              label={t(live.value.bananas > 0 ? 'aeffchen.joy' : 'aeffchen.curious')}
              className="ka-aeffchen--hop"
            />
            <div className="flex min-w-0 flex-1 flex-col gap-3">
              <p className="flex items-center gap-2 text-2xl font-semibold" data-testid="bananas">
                <Banana size={28} />
                <span>
                  <CountUp value={live.value.bananas} />{' '}
                  {t('rewards.bananaWord', { count: live.value.bananas })}
                </span>
              </p>
              <LevelBar level={live.value.level} />
              <p className="text-sm text-secondary">
                {t(`rewards.levelText.${live.value.level.level}`)}
              </p>
            </div>
          </div>
          <Wardrobe level={live.value.level.level} />
          <Records records={live.value.records} />
          <section className="flex flex-col gap-3">
            <h3 className="text-lg font-semibold">{t('rewards.badges')}</h3>
            <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {live.value.badges.map((badge, i) => (
                <BadgeTile key={badge.id} badge={badge} index={i} />
              ))}
            </ul>
          </section>
          <Week week={live.value.week} />
          <p className="text-sm text-muted">{t('rewards.explain')}</p>
        </>
      )}
    </section>
  );
}
