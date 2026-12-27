import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pill } from '@kartei/ui';
import { REVIEW_NEEDED_FLAG, type Id } from '@kartei/core';
import { setReviewNeeded } from '../browser/actions';
import { useStore } from '../store/StoreProvider';
import { useLive } from '../store/useLive';

/** Quiet "to be checked" mark of a card with the review flag, after revealing (concept 4.7). */
export function ReviewNeeded({ cardId }: { cardId: Id }) {
  const { t } = useTranslation();
  const store = useStore();
  const card = useLive((s) => s.cards.get(cardId), [cardId]);
  const [failed, setFailed] = useState(false);
  if (card.status !== 'ready' || !card.value?.flags?.includes(REVIEW_NEEDED_FLAG)) return null;
  async function checked() {
    setFailed(false);
    const result = await setReviewNeeded(store, [cardId], false);
    if (result.error !== undefined) setFailed(true);
  }
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm" data-testid="review-needed">
      <Pill>{t('sources.review.flag')}</Pill>
      <button
        type="button"
        onClick={() => void checked()}
        className="ka-btn ka-btn--secondary ka-btn--compact"
      >
        {t('sources.review.checked')}
      </button>
      {failed && (
        <p role="alert" className="text-danger">
          {t('sources.review.clearFailed')}
        </p>
      )}
    </div>
  );
}
