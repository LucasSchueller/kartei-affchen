import type { Deck } from '@kartei/core';
import type { DeckEditorValue } from './DeckEditor';

/** What the deck editor changes; a cleared color or icon is written over the stored one. */
export function deckPatch(deck: Deck | undefined, value: DeckEditorValue) {
  return {
    name: value.name,
    ...(value.color || deck?.color ? { color: value.color } : {}),
    ...(value.icon || deck?.icon ? { icon: value.icon } : {}),
  };
}
