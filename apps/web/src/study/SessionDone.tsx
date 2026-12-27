import type { CSSProperties, ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import type { Id } from '@kartei/core';
import { Icon } from '@kartei/ui';
import { SessionReward } from '../rewards/SessionReward';
import { useRewardsEnabled } from '../rewards/enabled';
import { Mascot } from '../theme/mascot';
import { MonkeySaying } from '../theme/Saying';
import type { SayingPool } from '../theme/sayings';
import { STREAK_FROM } from './streak';

const CONFETTI = Array.from({ length: 28 }, (_, i) => ({
  '--ka-confetti-x': `${(i * 37) % 100}%`,
  '--ka-confetti-drift': `${((i * 53) % 60) - 30}px`,
  '--ka-confetti-delay': `${(i * 71) % 500}ms`,
  '--ka-confetti-turn': `${180 + ((i * 97) % 540)}deg`,
}));

/** Falls once over the card; pure decoration, hidden when motion is reduced. */
function Confetti() {
  return (
    <span aria-hidden="true" className="ka-confetti" data-testid="confetti">
      {CONFETTI.map((style, i) => (
        <span key={i} data-tone={i % 4} style={style as CSSProperties} />
      ))}
    </span>
  );
}

export interface SessionDoneProps {
  deckId: Id;
  rated: number;
  failed: number;
  /** Stopped by the user before the first rating, although cards are left. */
  stopped: boolean;
  bestStreak: number;
  /** Start of the session (ISO); the rewards count answers from here on. */
  since: string;
  /** What this session studied; decides which next steps make sense. */
  selection: 'all' | 'mistakes' | undefined;
  /** Exam or prework cards: the quick choices would study something else, so they are left out. */
  cardList: boolean;
  /** The marked cards of the deck; without any, the end screen says so. */
  markedOnly: boolean;
  /** Only the cards of one note, started from the card list: the way back leads there. */
  singleNote?: boolean;
  /** Notices and save errors of the session. */
  children?: ReactNode;
  undo: ReactNode;
}

/** Words that fit the session: kind after a hard one, never teasing about misses. */
export function donePool(rated: number, failed: number): SayingPool {
  if (rated === 0) return 'empty';
  if (failed * 3 >= rated) return 'doneTough';
  if (rated < 5) return 'doneShort';
  return failed === 0 ? 'doneClean' : 'doneMixed';
}

/** End of a session: a short celebration and a clear next step. */
export function SessionDone({
  deckId,
  rated,
  failed,
  stopped,
  bestStreak,
  since,
  selection,
  cardList,
  markedOnly,
  singleNote = false,
  children,
  undo,
}: SessionDoneProps) {
  const { t } = useTranslation();
  const studied = rated !== 0;
  const [rewards] = useRewardsEnabled();
  return (
    <div className="ka-glass ka-pop-in relative flex flex-col items-center gap-3 px-5 py-6 text-center">
      {studied && <Confetti />}
      <div role="status" className="flex flex-col items-center gap-2">
        {studied ? (
          <Mascot
            mood="celebrate"
            size={150}
            label={t('aeffchen.celebrate')}
            className="ka-aeffchen--jump"
          />
        ) : (
          <Mascot
            mood="rest"
            size={150}
            label={t('aeffchen.rest')}
            className="ka-aeffchen--breathe"
          />
        )}
        <h3 className="text-[32px] leading-tight font-semibold">
          {t(studied ? 'study.doneTitle' : stopped ? 'study.stoppedTitle' : 'study.emptyTitle')}
        </h3>
        <p>
          {studied
            ? t('study.doneBody', { count: rated })
            : t(
                stopped
                  ? 'study.stoppedBody'
                  : markedOnly
                    ? 'study.nothingMarked'
                    : 'study.nothingDue',
              )}
        </p>
        {!stopped && <MonkeySaying pool={donePool(rated, failed)} />}
        {failed > 0 && <p>{t('study.failedCount', { count: failed })}</p>}
        {bestStreak >= STREAK_FROM && (
          <p className="ka-pill gap-1" data-testid="best-streak">
            <Icon name="flame" size={16} />
            {t('study.bestStreak', { count: bestStreak })}
          </p>
        )}
      </div>
      {studied && rewards && <SessionReward since={since} />}
      {children}
      <div className="flex flex-wrap justify-center gap-2">
        <Link
          {...(singleNote ? { to: '/decks/$deckId', params: { deckId } } : { to: '/decks' })}
          data-enter=""
          className="ka-btn ka-btn--primary"
        >
          {t(singleNote ? 'note.backToDeck' : 'study.backToDecks')}
        </Link>
        {failed > 0 && !cardList && selection !== 'mistakes' && (
          <Link
            to="/study/$deckId"
            params={{ deckId }}
            search={{ selection: 'mistakes' }}
            className="ka-btn ka-btn--secondary"
          >
            {t('study.practiceMistakes')}
          </Link>
        )}
        {!studied && !stopped && !cardList && selection !== 'all' && (
          <Link
            to="/study/$deckId"
            params={{ deckId }}
            search={{ selection: 'all' }}
            className="ka-btn ka-btn--secondary"
          >
            {t('study.practiceAll')}
          </Link>
        )}
      </div>
      {undo}
    </div>
  );
}
