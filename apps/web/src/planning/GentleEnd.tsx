import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import type { SessionController } from '@kartei/session';
import { logActionError } from '../errors/logAction';
import { Mascot } from '../theme/mascot';
import { useStore } from '../store/StoreProvider';
import { gentleEndDue, markOffered } from './gentleEnd';

/**
 * Offers once per day to stop when the day budget is used up. Studying on stays possible and the
 * session never ends by itself (ADR 0019 section 5). Checked between cards, never in the way.
 */
export function GentleEnd({ controller }: { controller: SessionController }) {
  const { t } = useTranslation();
  const store = useStore();
  const state = useSyncExternalStore(
    (listener) => controller.subscribe(listener),
    () => controller.getState(),
  );
  const [open, setOpen] = useState(false);
  const checking = useRef(false);
  // Between two cards: a new card is on screen and not yet revealed.
  const between = state.status === 'active' && !state.revealed;
  const progress = state.status === 'active' ? state.progress.done : -1;

  useEffect(() => {
    if (!between || checking.current) return;
    checking.current = true;
    void gentleEndDue(store, t)
      .then((date) => {
        if (date) {
          markOffered(date);
          setOpen(true);
        }
      })
      .catch((err: unknown) => logActionError('planning', err))
      .finally(() => {
        checking.current = false;
      });
  }, [store, t, between, progress]);

  if (!open || state.status === 'finished') return null;
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="gentle-end-title"
      className="ka-dialog max-w-none"
    >
      <div className="flex flex-col items-center gap-3 text-center">
        <Mascot mood="celebrate" size={96} label={t('aeffchen.celebrate')} />
        <h3 id="gentle-end-title" className="text-lg font-semibold">
          {t('planning.gentleEnd.title')}
        </h3>
        <p>{t('planning.gentleEnd.body')}</p>
        <div className="flex flex-wrap justify-center gap-2">
          <button
            type="button"
            autoFocus
            onClick={() => setOpen(false)}
            className="ka-btn ka-btn--primary"
          >
            {t('planning.gentleEnd.continue')}
          </button>
          <button
            type="button"
            onClick={() => {
              setOpen(false);
              void controller.end();
            }}
            className="ka-btn ka-btn--secondary"
          >
            {t('planning.gentleEnd.stop')}
          </button>
        </div>
      </div>
    </div>
  );
}
