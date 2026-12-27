import { Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import type { Id } from '@kartei/core';
import type { DeckOverview } from '@kartei/session';

/** Says what "Lernen" brings today and why it can be fewer cards than the deck has. */
export function DeckToday({ deckId, count }: { deckId: Id; count: DeckOverview }) {
  const { t } = useTranslation();
  if (count.session !== undefined) {
    return (
      <p className="text-sm text-secondary" data-testid="deck-today">
        {count.session === count.total
          ? t('deck.today.all', { count: count.total })
          : t('deck.today.some', { count: count.session, total: count.total })}
      </p>
    );
  }
  return (
    <div className="flex flex-col gap-1 text-sm text-secondary" data-testid="deck-today">
      <p>
        {t('deck.today.label')}{' '}
        <span className="font-medium text-fg">
          {t('study.counts', { due: count.due, new: count.new })}
        </span>
      </p>
      {count.waiting > 0 && (
        <p>
          {t('deck.today.waiting', { count: count.waiting })}{' '}
          <Link
            to="/decks/$deckId"
            params={{ deckId }}
            search={{ tab: 'einstellungen' }}
            className="ka-link"
          >
            {t('deck.today.limit')}
          </Link>
        </p>
      )}
    </div>
  );
}
