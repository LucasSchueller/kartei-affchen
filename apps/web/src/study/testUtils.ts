import type { Card, Deck, KarteiStore, Note } from '@kartei/core';

/** Creates a basic note (and its cards) directly through the store. */
export async function addBasicNote(
  store: KarteiStore,
  deck: Deck,
  front: string,
  back: string,
  reverse = false,
): Promise<{ note: Note; cards: Card[] }> {
  return store.notes.create(
    {
      deckId: deck.id,
      type: 'basic',
      typeVersion: 1,
      fields: { front, back, reverse },
      tags: [],
      tier: 'kern',
      sources: [],
    },
    reverse
      ? [
          { ordinal: 1, key: 'fwd' },
          { ordinal: 2, key: 'rev' },
        ]
      : [{ ordinal: 1, key: 'fwd' }],
  );
}
