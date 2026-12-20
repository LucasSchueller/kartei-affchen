import { useTranslation } from 'react-i18next';
import { Link } from '@tanstack/react-router';
import type { Id } from '@kartei/core';
import { useLive } from '../store/useLive';
import { loadLinkedFromDeck } from './data';
import { kindLabel } from './kinds';

/** Deck page: notes that link to this deck (ADR 0019 section 3). Renders nothing if none do. */
export function LinkedFrom({ deckId }: { deckId: Id }) {
  const { t } = useTranslation();
  const live = useLive(
    async (s) => ({
      rows: await loadLinkedFromDeck(s, deckId),
      custom: (await s.settings.getUser()).linkKinds,
    }),
    [deckId],
  );
  if (live.status !== 'ready' || live.value.rows.length === 0) return null;
  return (
    <section aria-label={t('links.linkedFrom.title')} className="flex flex-col gap-2">
      <h3 className="text-lg font-semibold">{t('links.linkedFrom.title')}</h3>
      <ul className="flex flex-col gap-2" data-testid="linked-from">
        {live.value.rows.map(({ link, source }) => (
          <li key={link.id} className="ka-card flex flex-col gap-1 p-3">
            <Link to="/notes/$noteId" params={{ noteId: source.noteId }} className="ka-link">
              {source.title ?? t('note.noSummary')}
            </Link>
            <span className="text-sm text-muted">
              {kindLabel(t, link.kind, live.value.custom, false)}
              {source.deckName ? ` · ${t('links.inDeck', { deck: source.deckName })}` : ''}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
