import type { Deck, Id } from '@kartei/core';

/** Deck names with their parents ("Eltern / Kind"), sorted, for a select. */
export function deckPathOptions(decks: readonly Deck[]): { id: Id; label: string }[] {
  const byId = new Map(decks.map((d) => [d.id, d]));
  const path = (d: Deck): string => {
    const parent = d.parentId ? byId.get(d.parentId) : undefined;
    return parent ? `${path(parent)} / ${d.name}` : d.name;
  };
  return decks
    .map((d) => ({ id: d.id, label: path(d) }))
    .sort((a, b) => a.label.localeCompare(b.label, 'de'));
}
