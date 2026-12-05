import type { Id } from '@kartei/core';
import { createRng, shuffle } from './rng.js';
import type { Order } from './types.js';

export interface CardGroup {
  deckId: Id;
  cardIds: readonly Id[];
}

/**
 * Arranges the first pass from groups (decks in pre-order, cards pre-sorted by the planner)
 * following the table in ADR 0008 section 2. `due` expects the planner to have sorted the
 * cards already; it behaves like `fixed` here (mixed round-robins over the groups).
 */
export function arrangeCards(
  groups: readonly CardGroup[],
  order: Order,
  subdeckMode: 'sequential' | 'mixed',
  seed: number,
): Id[] {
  const rng = createRng(seed);
  const mixed = order === 'interleaved' || subdeckMode === 'mixed';
  if (order === 'random') {
    if (mixed)
      return shuffle(
        groups.flatMap((g) => g.cardIds),
        rng,
      );
    return groups.flatMap((g) => shuffle(g.cardIds, rng));
  }
  if (!mixed) return groups.flatMap((g) => g.cardIds);
  const out: Id[] = [];
  const longest = Math.max(0, ...groups.map((g) => g.cardIds.length));
  for (let i = 0; i < longest; i++) {
    for (const g of groups) {
      const id = g.cardIds[i];
      if (id !== undefined) out.push(id);
    }
  }
  return out;
}
