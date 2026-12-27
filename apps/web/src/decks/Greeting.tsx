import { useState } from 'react';
import { Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { Banana, type AeffchenMood } from '@kartei/ui';
import { loadBananasToday } from '../rewards/data';
import { useRewardsEnabled } from '../rewards/enabled';
import { useLive } from '../store/useLive';
import { Mascot, useMascotEnabled } from '../theme/mascot';
import { useSay } from '../theme/sayings';
import { currentGreeting } from './greeting';

/** What the monkey does when tapped, in turn. */
const REACTIONS = [
  { mood: 'celebrate', move: 'hop' },
  { mood: 'curious', move: 'nod' },
  { mood: 'joy', move: 'swing' },
  { mood: 'encourage', move: 'hop' },
  { mood: 'celebrate', move: 'spin' },
  { mood: 'rest', move: 'nod' },
  { mood: 'joy', move: 'squash' },
] as const satisfies readonly { mood: AeffchenMood; move: string }[];

function RewardsLink({ refresh }: { refresh: number }) {
  const { t } = useTranslation();
  const live = useLive((s) => loadBananasToday(s, new Date()), [], { refresh });
  const today = live.status === 'ready' ? live.value : 0;
  return (
    <Link to="/sammlung" className="ka-banana-link ka-focusable" data-testid="rewards-link">
      <Banana size={18} />
      {today > 0 ? t('rewards.today', { count: today }) : t('rewards.title')}
    </Link>
  );
}

/** Head of the start page: the monkey answers a tap, below it what is due and the bananas. */
export function Greeting({ due, minute }: { due: string | null; minute: number }) {
  const { t } = useTranslation();
  const [mascot] = useMascotEnabled();
  const [rewards] = useRewardsEnabled();
  const say = useSay();
  const [greeting] = useState(() => currentGreeting(new Date().getHours(), say));
  const [{ taps, text }, setTap] = useState({ taps: 0, text: '' });
  const reaction = taps > 0 ? REACTIONS[(taps - 1) % REACTIONS.length] : undefined;
  const mood = reaction?.mood ?? 'joy';
  return (
    <div className="flex items-center gap-3">
      {mascot && (
        <button
          type="button"
          className="ka-mascot-button ka-focusable"
          aria-label={t('mascot.poke')}
          onClick={() => setTap({ taps: taps + 1, text: say('poke') })}
        >
          {/* The key restarts the movement with every tap. */}
          <Mascot
            key={taps}
            mood={mood}
            size={88}
            className={`ka-aeffchen--${reaction?.move ?? 'hop'}`}
          />
        </button>
      )}
      <div className="flex min-w-0 flex-1 flex-col items-start gap-1">
        <h2 className="text-2xl font-semibold" aria-live="polite" data-testid="greeting">
          {/* Without the monkey nobody makes jokes. */}
          {mascot ? text || greeting : t('deck.greeting')}
        </h2>
        {due !== null && (
          <p className="text-secondary" data-testid="due-today">
            {due}
          </p>
        )}
        {rewards && <RewardsLink refresh={minute} />}
      </div>
    </div>
  );
}
