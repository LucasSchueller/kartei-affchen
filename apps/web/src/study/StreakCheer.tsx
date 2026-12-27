import { useTranslation } from 'react-i18next';
import { Mascot } from '../theme/mascot';

/** Streaks that get a cheer: 5, 10 and then every ten. */
export function isMilestone(streak: number): boolean {
  return streak === 5 || (streak > 0 && streak % 10 === 0);
}

/** The monkey looks over the edge of the card for a moment; the pill in the header stays. */
export function StreakCheer({ streak }: { streak: number }) {
  const { t } = useTranslation();
  if (!isMilestone(streak)) return null;
  return (
    <span key={streak} aria-hidden="true" className="ka-cheer" data-testid="streak-cheer">
      <span className="ka-cheer__bubble">
        {t(`study.cheer.${streak >= 20 ? 'huge' : streak >= 10 ? 'big' : 'good'}`)}
      </span>
      <Mascot mood="celebrate" size={84} />
    </span>
  );
}
