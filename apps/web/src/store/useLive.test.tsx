import { render, screen, waitFor } from '@testing-library/react';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { openDexieStore, useIndexedDbGlobals } from '@kartei/storage-dexie';
import { expect, it } from 'vitest';
import { StoreProvider } from './StoreProvider';
import { useLive } from './useLive';

function Positions() {
  // Reads that follow an index read (notes by deck) must stay observed (Dexie zone).
  const live = useLive(async (s) => {
    const decks = await s.decks.list();
    const notes = await s.notes.listByDecks(decks.map((d) => d.id));
    return s.cards.listByNotes(notes.map((n) => n.id));
  });
  return (
    <p data-testid="out">
      {live.status === 'ready' ? live.value.map((c) => c.position).join() : '-'}
    </p>
  );
}

it('re-renders after a card update that follows an index read in the same query', async () => {
  const restore = useIndexedDbGlobals(new IDBFactory(), IDBKeyRange);
  const store = await openDexieStore();
  try {
    const deck = await store.decks.create({ parentId: null, name: 'x' });
    const { cards } = await store.notes.create(
      {
        deckId: deck.id,
        type: 'basic',
        typeVersion: 1,
        fields: {},
        tags: [],
        tier: 'kern',
        sources: [],
      },
      [{ ordinal: 1, key: 'f' }],
    );
    render(
      <StoreProvider store={store}>
        <Positions />
      </StoreProvider>,
    );
    await waitFor(() => expect(screen.getByTestId('out')).toHaveTextContent('a0'));
    await store.cards.update(cards[0]!.id, { position: 'a0Z' });
    await waitFor(() => expect(screen.getByTestId('out')).toHaveTextContent('a0Z'));
  } finally {
    store.close();
    restore();
  }
});
