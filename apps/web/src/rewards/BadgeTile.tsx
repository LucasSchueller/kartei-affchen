import type { CSSProperties } from 'react';
import { useTranslation } from 'react-i18next';
import type { Badge, BadgeId } from '@kartei/stats';
import { Icon, type IconName } from '@kartei/ui';

const ICONS: Record<BadgeId, IconName> = {
  days: 'calendar',
  answers: 'stacks',
  run: 'flame',
  recovered: 'repeat',
  consolidated: 'sprout',
  comeback: 'party',
};

export function BadgeMedal({ badge, size = 28 }: { badge: Badge; size?: number }) {
  return (
    <span
      className="ka-medal"
      data-earned={badge.stars > 0}
      style={{ '--ka-medal': `${size * 2}px` } as CSSProperties}
    >
      <Icon name={ICONS[badge.id]} size={size} />
    </span>
  );
}

function Stars({ badge }: { badge: Badge }) {
  const { t } = useTranslation();
  return (
    <span
      className="flex gap-0.5"
      role="img"
      aria-label={t('rewards.stars', { stars: badge.stars, max: badge.maxStars })}
    >
      {Array.from({ length: badge.maxStars }, (_, i) => (
        <Icon key={i} name="star" size={14} className="ka-star" data-on={i < badge.stars} />
      ))}
    </span>
  );
}

/** One badge: what it is for, the stars and the way to the next one. */
export function BadgeTile({ badge, index }: { badge: Badge; index: number }) {
  const { t } = useTranslation();
  return (
    <li
      className="ka-card ka-list-in flex flex-col items-center gap-2 px-3 py-4 text-center"
      style={{ '--ka-i': index } as CSSProperties}
      data-badge={badge.id}
    >
      <BadgeMedal badge={badge} />
      <span className="font-medium">{t(`rewards.badge.${badge.id}.name`)}</span>
      <Stars badge={badge} />
      <span className="text-sm text-muted">
        {t(`rewards.badge.${badge.id}.text`, { count: badge.count })}
        {badge.next !== null && (
          <>
            <br />
            {t('rewards.nextStar', { goal: badge.next })}
          </>
        )}
      </span>
    </li>
  );
}
