import { useState } from 'react';
import { Link, useParams } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { buildDeckTree, descendantIds, type Card, type Note } from '@kartei/core';
import { parseFields } from '@kartei/card-types';
import { cardTypeRegistry } from '../card-types/registry';
import { useStore } from '../store/StoreProvider';
import { useLive } from '../store/useLive';

/** Creation order (UUIDv7 ids sort by time), by code units. */
function compareById(a: Note, b: Note): number {
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

function summaryOf(note: Note): string | undefined {
  const def = cardTypeRegistry.get(note.type);
  if (!def) return undefined;
  try {
    return def.summary(parseFields(def, note.fields, note.typeVersion));
  } catch {
    return undefined;
  }
}

/** Card list of a deck (optionally with its sub-decks) with a summary per note. */
export function DeckPage() {
  const { t } = useTranslation();
  const store = useStore();
  const { deckId } = useParams({ from: '/decks/$deckId' });
  const [withChildren, setWithChildren] = useState(true);
  const [deleting, setDeleting] = useState<Note | null>(null);
  const [error, setError] = useState(false);

  const live = useLive(
    async (s) => {
      const decks = await s.decks.list();
      const deck = decks.find((d) => d.id === deckId);
      if (!deck) return { deck: undefined, names: new Map<string, string>(), notes: [], cards: [] };
      const ids = withChildren ? descendantIds(buildDeckTree(decks), deckId) : [deckId];
      const notes = await s.notes.listByDecks(ids);
      const cards = await s.cards.listByNotes(notes.map((n) => n.id));
      return { deck, names: new Map(decks.map((d) => [d.id, d.name])), notes, cards };
    },
    [deckId, withChildren],
  );

  async function confirmDelete() {
    const note = deleting;
    setDeleting(null);
    if (!note) return;
    try {
      setError(false);
      await store.notes.softDelete(note.id);
    } catch {
      setError(true);
    }
  }

  const data = live.status === 'ready' ? live.value : undefined;
  const cardCount = (noteId: string): number =>
    data?.cards.filter((c: Card) => c.noteId === noteId).length ?? 0;
  const notes = [...(data?.notes ?? [])].sort(compareById);

  return (
    <section className="flex flex-col gap-3">
      <Link to="/decks" className="text-amber-800 underline">
        {t('common.back')}
      </Link>
      {data && !data.deck && <p>{t('deck.notFound')}</p>}
      {data?.deck && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-2xl font-semibold">{data.deck.name}</h2>
            <div className="flex gap-2">
              <Link
                to="/decks/$deckId/notes/new"
                params={{ deckId }}
                className="rounded bg-amber-700 px-3 py-1 text-white hover:bg-amber-800"
              >
                {t('note.new')}
              </Link>
            </div>
          </div>
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={withChildren}
              onChange={(e) => setWithChildren(e.target.checked)}
            />
            {t('note.withChildren')}
          </label>
          {error && (
            <p role="alert" className="rounded bg-red-100 p-2 text-red-800">
              {t('note.saveError')}
            </p>
          )}
          {notes.length === 0 && <p>{t('note.empty')}</p>}
          {notes.length > 0 && (
            <ul data-testid="note-list" className="flex flex-col gap-2">
              {notes.map((note) => {
                const summary = summaryOf(note);
                const count = cardCount(note.id);
                return (
                  <li
                    key={note.id}
                    className="flex flex-wrap items-center gap-2 rounded border border-stone-300 p-2"
                  >
                    <Link
                      to="/notes/$noteId"
                      params={{ noteId: note.id }}
                      className="flex-1 font-medium text-amber-800 underline"
                    >
                      {summary === undefined
                        ? t('note.unknownType', { type: note.type })
                        : summary || t('note.noSummary')}
                    </Link>
                    {note.deckId !== deckId && (
                      <span className="text-sm text-stone-600">
                        {data.names.get(note.deckId) ?? ''}
                      </span>
                    )}
                    <span className="text-sm text-stone-600">
                      {t('note.tierLabel', { tier: t(`note.tier_${note.tier}`) })}
                    </span>
                    <span className="text-sm text-stone-600">{t('note.cardCount', { count })}</span>
                    {note.tags.map((tag) => (
                      <span key={tag} className="rounded bg-stone-200 px-2 text-sm">
                        {tag}
                      </span>
                    ))}
                    <button
                      type="button"
                      onClick={() => setDeleting(note)}
                      aria-label={t('note.delete', { name: summary ?? note.type })}
                      className="rounded border border-red-700 px-2 text-red-800"
                    >
                      {t('note.deleteShort')}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}
      {deleting && (
        <div
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="note-delete-title"
          className="flex flex-col gap-2 rounded border border-red-700 bg-white p-3"
        >
          <h3 id="note-delete-title" className="font-semibold">
            {t('note.deleteTitle')}
          </h3>
          <p>{t('note.deleteBody')}</p>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => void confirmDelete()}
              className="rounded bg-red-700 px-3 py-1 text-white"
            >
              {t('note.deleteConfirm')}
            </button>
            <button
              type="button"
              onClick={() => setDeleting(null)}
              className="rounded border border-stone-400 px-3 py-1"
            >
              {t('common.cancel')}
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
