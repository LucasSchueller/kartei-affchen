import { useTranslation } from 'react-i18next';
import { Mascot, useMascotEnabled } from '../theme/mascot';
import { useSaying } from '../theme/sayings';

/** Streaks that get a cheer: 5, 10 and then every ten. */
export function isMilestone(streak: number): boolean {
  return streak === 5 || (streak > 0 && streak % 10 === 0);
}

/** The monkey looks over the edge of the card for a moment; the pill in the header stays. */
export function StreakCheer({ streak }: { streak: number }) {
  return isMilestone(streak) ? <Cheer key={streak} streak={streak} /> : null;
}

/** Without the monkey it stays at the first, plain word of the list. */
function Cheer({ streak }: { streak: number }) {
  const { t } = useTranslation();
  const [mascot] = useMascotEnabled();
  const pool = streak >= 20 ? 'cheerHuge' : streak >= 10 ? 'cheerBig' : 'cheerGood';
  const text = useSaying(pool);
  return (
    <span aria-hidden="true" className="ka-cheer" data-testid="streak-cheer">
      <span className="ka-cheer__bubble">{mascot ? text : t(`sayings.${pool}.0`)}</span>
      <Mascot mood="celebrate" size={84} />
    </span>
  );
}
