import { effectiveParents, type Deck, type Id } from '@kartei/core';

export const PATH_SEPARATOR = ' / ';

/** Full name of every deck, e.g. `Biology / Cells`. Cycles and orphans count as roots. */
export function deckPaths(decks: readonly Deck[]): Map<Id, string> {
  const byId = new Map(decks.map((d) => [d.id, d]));
  const parents = effectiveParents(byId);
  const out = new Map<Id, string>();
  const pathOf = (id: Id): string => {
    const known = out.get(id);
    if (known !== undefined) return known;
    const name = byId.get(id)?.name ?? '';
    const parent = parents.get(id) ?? null;
    const path = parent === null ? name : `${pathOf(parent)}${PATH_SEPARATOR}${name}`;
    out.set(id, path);
    return path;
  };
  for (const d of decks) pathOf(d.id);
  return out;
}

/** The deck and everything below it. */
export function subtreeIds(decks: readonly Deck[], rootId: Id): Set<Id> {
  const parents = effectiveParents(new Map(decks.map((d) => [d.id, d])));
  const children = new Map<Id, Id[]>();
  for (const [id, parent] of parents) {
    if (parent !== null) children.set(parent, [...(children.get(parent) ?? []), id]);
  }
  const out = new Set<Id>();
  const open = parents.has(rootId) ? [rootId] : [];
  for (let id = open.pop(); id !== undefined; id = open.pop()) {
    out.add(id);
    open.push(...(children.get(id) ?? []));
  }
  return out;
}
