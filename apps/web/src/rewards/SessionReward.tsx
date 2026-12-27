import { Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { Banana } from '@kartei/ui';
import { useLive } from '../store/useLive';
import { BadgeMedal } from './BadgeTile';
import { CountUp } from './CountUp';
import { loadSessionRewards } from './data';
import { LevelUp } from './LevelUp';
import { RecordIcon } from './Records';
import { LevelBar } from './LevelBar';

/** What this session brought: bananas, the way to the next level and new stars. */
export function SessionReward({ since }: { since: string }) {
  const { t } = useTranslation();
  const live = useLive((s) => loadSessionRewards(s, since, new Date()), [since]);
  // A cheer is never worth an error message; the session itself is saved.
  if (live.status !== 'ready') return null;
  const { before, after, gain } = live.value;
  if (gain.bananas === 0 && gain.badges.length === 0) return null;
  return (
    <div
      className="ka-reward ka-pop-in flex w-full max-w-sm flex-col gap-4 p-4"
      data-testid="session-reward"
    >
      {gain.bananas > 0 && (
        <p className="flex items-center justify-center gap-2 text-2xl font-semibold">
          <Banana size={32} className="ka-banana--drop" />
          <span>
            {'+'}
            <CountUp value={gain.bananas} />
          </span>
          <span className="text-base font-medium">
            {t('rewards.bananaWord', { count: gain.bananas })}
          </span>
        </p>
      )}
      {gain.levelUp && <LevelUp level={after.level.level} from={before.level.level} />}
      <LevelBar level={after.level} from={gain.levelUp ? 0 : before.level.progress} />
      {gain.records.length > 0 && (
        <ul className="flex flex-col gap-2" data-testid="new-records">
          {gain.records.map((r) => (
            <li key={r.id} className="flex items-center gap-3 text-left">
              <RecordIcon id={r.id} />
              <span className="flex flex-col">
                <span className="font-medium">{t('rewards.records.new')}</span>
                <span className="text-sm">
                  {t(`rewards.records.value.${r.id}`, { count: r.value })}
                </span>
              </span>
            </li>
          ))}
        </ul>
      )}
      {gain.badges.length > 0 && (
        <ul className="flex flex-col gap-2" data-testid="new-badges">
          {gain.badges.map((badge) => (
            <li key={badge.id} className="flex items-center gap-3 text-left">
              <BadgeMedal badge={badge} size={20} />
              <span className="flex flex-col">
                <span className="font-medium">{t(`rewards.badge.${badge.id}.name`)}</span>
                <span className="text-sm">
                  {t('rewards.newStar', { stars: badge.stars, max: badge.maxStars })}
                </span>
              </span>
            </li>
          ))}
        </ul>
      )}
      <Link to="/sammlung" className="ka-link self-center text-sm">
        {t('rewards.open')}
      </Link>
    </div>
  );
}
