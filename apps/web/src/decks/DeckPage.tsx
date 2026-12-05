import { Link, useParams } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { useLive } from '../store/useLive';

/** Placeholder for the card list (A9); shows the deck so the tree links resolve. */
export function DeckPage() {
  const { t } = useTranslation();
  const { deckId } = useParams({ from: '/decks/$deckId' });
  const live = useLive((s) => s.decks.get(deckId), [deckId]);
  return (
    <section className="flex flex-col gap-3">
      <Link to="/decks" className="text-amber-800 underline">
        {t('common.back')}
      </Link>
      {live.status === 'ready' && !live.value && <p>{t('deck.notFound')}</p>}
      {live.status === 'ready' && live.value && (
        <h2 className="text-2xl font-semibold">{live.value.name}</h2>
      )}
    </section>
  );
}
