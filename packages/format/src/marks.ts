/**
 * A record without what the app noted for updating it: `packages` of a deck, `package`, `deck` and
 * `base` in `import` (ADR 0036). They describe one collection and mean nothing in another.
 */
export function withoutMarks<T extends object>(record: T): T {
  const { packages, import: meta, ...rest } = record as T & Record<string, unknown>;
  if (packages === undefined && meta === undefined) return record;
  if (typeof meta !== 'object' || meta === null) return rest as unknown as T;
  const { package: _key, deck: _deck, base: _base, ...others } = meta as Record<string, unknown>;
  void _key;
  void _deck;
  void _base;
  return (Object.keys(others).length > 0 ? { ...rest, import: others } : rest) as unknown as T;
}

/** A deck of the file laid onto a local one; `markDeck` remembers which it was. */
export const standsFor = <T extends { id: string }>(deck: T, id: string): T =>
  deck.id === id ? deck : { ...deck, id, import: { deck: deck.id } };
