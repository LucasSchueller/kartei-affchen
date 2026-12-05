import { useState } from 'react';
import { Link, useParams } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { buildDeckTree, compareByPosition, descendantIds, reorder, type Note } from '@kartei/core';
import { parseFields } from '@kartei/card-types';
import { cardTypeRegistry } from '../card-types/registry';
import { NoteList, type NoteItem } from './NoteList';
import { useStore } from '../store/StoreProvider';
import { useLive } from '../store/useLive';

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
  // Dexie's live query does not re-run for updates that keep an indexed value (cards by noteId),
  // so a position write bumps this counter to reload the list.
  const [reloads, setReloads] = useState(0);

  const live = useLive(
    async (s) => {
      void reloads; // dependency: re-run after position writes
      const decks = await s.decks.list();
      const deck = decks.find((d) => d.id === deckId);
      if (!deck) return { deck: undefined, names: new Map<string, string>(), notes: [], cards: [] };
      const ids = withChildren ? descendantIds(buildDeckTree(decks), deckId) : [deckId];
      const notes = await s.notes.listByDecks(ids);
      const cards = await s.cards.listByNotes(notes.map((n) => n.id));
      return { deck, names: new Map(decks.map((d) => [d.id, d.name])), notes, cards };
    },
    [deckId, withChildren, reloads],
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
  const items: NoteItem[] = (data?.notes ?? [])
    .map((note) => {
      const cards = (data?.cards ?? []).filter((c) => c.noteId === note.id);
      const first = [...cards].sort((x, y) => x.ordinal - y.ordinal)[0];
      return {
        note,
        summary: summaryOf(note),
        cardCount: cards.length,
        firstCardId: first?.id,
        position: first?.position ?? '',
      };
    })
    .sort((x, y) =>
      compareByPosition(
        { id: x.note.id, position: x.position },
        { id: y.note.id, position: y.position },
      ),
    );

  /** Moves a note to `index`: writes the position of its first card (one field, ADR 0005). */
  async function moveNote(id: string, index: number) {
    const changes = reorder(
      items.map((i) => ({ id: i.note.id, position: i.position })),
      id,
      index,
    );
    try {
      setError(false);
      for (const change of changes) {
        const cardId = items.find((i) => i.note.id === change.id)?.firstCardId;
        if (cardId) await store.cards.update(cardId, { position: change.position });
      }
    } catch {
      setError(true);
    }
    setReloads((n) => n + 1);
  }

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
          {items.length === 0 && <p>{t('note.empty')}</p>}
          {items.length > 0 && (
            <NoteList
              items={items}
              deckId={deckId}
              names={data.names}
              onMove={(id, index) => void moveNote(id, index)}
              onDelete={setDeleting}
            />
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
