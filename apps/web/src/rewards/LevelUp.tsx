import type { CSSProperties } from 'react';
import { useTranslation } from 'react-i18next';
import { Aeffchen, Banana, gainedOutfit, rankOf } from '@kartei/ui';
import { useMascotEnabled } from '../theme/mascot';
import { useOutfit } from './outfit';

const RAIN = Array.from({ length: 14 }, (_, i) => ({
  '--ka-confetti-x': `${(i * 43) % 94}%`,
  '--ka-confetti-drift': `${((i * 53) % 60) - 30}px`,
  '--ka-confetti-delay': `${400 + ((i * 137) % 900)}ms`,
  '--ka-confetti-turn': `${120 + ((i * 97) % 300)}deg`,
}));

/** New level: raining bananas and something new to wear, put on with one tap. */
export function LevelUp({ level, from }: { level: number; from: number }) {
  const { t } = useTranslation();
  const [mascot] = useMascotEnabled();
  const [outfit, setOutfit] = useOutfit();
  // A long session can bring several levels; the newest piece is offered, the rest is in the wardrobe.
  const fresh = gainedOutfit(from, level);
  const rank = rankOf(level);
  return (
    <div className="flex flex-col items-center gap-2" data-testid="level-up">
      <span aria-hidden="true" className="ka-confetti ka-confetti--bananas">
        {RAIN.map((style, i) => (
          <span key={i} style={style as CSSProperties}>
            <Banana size={22} />
          </span>
        ))}
      </span>
      <p className="ka-levelup">{t('rewards.levelUp')}</p>
      <p>
        {rank > rankOf(from)
          ? t(`rewards.levelText.${rank}`)
          : t('rewards.levelReached', { level })}
      </p>
      {mascot && fresh && (
        <div className="flex w-full items-center gap-3 text-left">
          <Aeffchen
            key={String(outfit === fresh)}
            mood={outfit === fresh ? 'celebrate' : 'joy'}
            size={76}
            outfit={fresh}
            className="ka-aeffchen--spin"
          />
          <div className="flex flex-1 flex-col items-start gap-2">
            <span className="font-medium">
              {t('rewards.outfits.new', { name: t(`rewards.outfits.name.${fresh}`) })}
            </span>
            {outfit === fresh ? (
              <span role="status" className="text-sm">
                {t('rewards.outfits.worn')}
              </span>
            ) : (
              <button
                type="button"
                className="ka-btn ka-btn--secondary ka-btn--compact"
                onClick={() => setOutfit(fresh)}
              >
                {t('rewards.outfits.wear')}
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
