import { Mascot } from '../theme/mascot';
import { useSaying } from '../theme/sayings';

/** Streaks that get a cheer: 5, 10 and then every ten. */
export function isMilestone(streak: number): boolean {
  return streak === 5 || (streak > 0 && streak % 10 === 0);
}

/** The monkey looks over the edge of the card for a moment; the pill in the header stays. */
export function StreakCheer({ streak }: { streak: number }) {
  return isMilestone(streak) ? <Cheer key={streak} streak={streak} /> : null;
}

function Cheer({ streak }: { streak: number }) {
  const text = useSaying(streak >= 20 ? 'cheerHuge' : streak >= 10 ? 'cheerBig' : 'cheerGood');
  return (
    <span aria-hidden="true" className="ka-cheer" data-testid="streak-cheer">
      <span className="ka-cheer__bubble">{text}</span>
      <Mascot mood="celebrate" size={84} />
    </span>
  );
}
