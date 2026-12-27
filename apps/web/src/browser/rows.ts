import { buildDeckTree, type Deck, type Id, type Note } from '@kartei/core';

/** Summaries and search texts are expensive for thousands of notes: computed once, on demand. */
export function cached(
  map: WeakMap<Note, string>,
  note: Note,
  make: (note: Note) => string,
): string {
  let value = map.get(note);
  if (value === undefined) {
    value = make(note);
    map.set(note, value);
  }
  return value;
}
export const texts = new WeakMap<Note, string>();
export const summaries = new WeakMap<Note, string>();

export function deckPaths(decks: readonly Deck[]): Array<{ id: Id; path: string }> {
  const out: Array<{ id: Id; path: string }> = [];
  const walk = (nodes: ReturnType<typeof buildDeckTree>, prefix: string) => {
    for (const node of nodes) {
      const path = `${prefix}${node.deck.name}`;
      out.push({ id: node.deck.id, path });
      walk(node.children, `${path} / `);
    }
  };
  walk(buildDeckTree(decks), '');
  return out;
}
