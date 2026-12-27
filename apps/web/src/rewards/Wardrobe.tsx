import { useTranslation } from 'react-i18next';
import { Aeffchen, Icon, OUTFIT_IDS, outfitLevel } from '@kartei/ui';
import { useMascotEnabled } from '../theme/mascot';
import { useOutfit } from './outfit';

/** Everything the monkey can wear, in one row to swipe; later levels are still locked. */
export function Wardrobe({ level }: { level: number }) {
  const { t } = useTranslation();
  const [mascot] = useMascotEnabled();
  const [outfit, setOutfit] = useOutfit();
  if (!mascot) return null;
  return (
    <section className="flex flex-col gap-3">
      <div>
        <h3 className="text-lg font-semibold">{t('rewards.outfits.title')}</h3>
        <p className="text-sm text-muted">{t('rewards.outfits.hint')}</p>
      </div>
      <ul className="ka-wardrobe" data-testid="wardrobe">
        {[null, ...OUTFIT_IDS].map((id) => {
          const needed = id === null ? 1 : outfitLevel(id);
          const locked = level < needed;
          const name = id === null ? t('rewards.outfits.none') : t(`rewards.outfits.name.${id}`);
          return (
            <li key={id ?? 'none'}>
              <button
                type="button"
                className="ka-wardrobe__item ka-focusable"
                aria-pressed={outfit === id}
                disabled={locked}
                {...(locked
                  ? { 'aria-label': t('rewards.outfits.locked', { name, level: needed }) }
                  : {})}
                onClick={() => setOutfit(id)}
              >
                <Aeffchen
                  key={String(outfit === id)}
                  mood="joy"
                  size={76}
                  outfit={id}
                  {...(outfit === id ? { className: 'ka-aeffchen--hop' } : {})}
                />
                <span className="flex items-center gap-1">
                  {locked && <Icon name="lock" size={12} />}
                  {locked ? t('rewards.outfits.from', { level: needed }) : name}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
