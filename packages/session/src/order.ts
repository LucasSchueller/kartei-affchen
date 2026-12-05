import type { Id } from '@kartei/core';
import { createRng, shuffle } from './rng.js';
import type { Order } from './types.js';

export interface CardGroup {
  deckId: Id;
  cardIds: readonly Id[];
}

/**
 * Arranges the first pass from groups (decks in pre-order, cards pre-sorted by the planner)
 * following the table in ADR 0008 section 2. `due` + sequential expects the planner to have
 * sorted each group already; `due` + mixed sorts all cards by `dueKey` (lower first).
 */
export function arrangeCards(
  groups: readonly CardGroup[],
  order: Order,
  subdeckMode: 'sequential' | 'mixed',
  seed: number,
  dueKey?: Readonly<Record<Id, number>>,
): Id[] {
  const rng = createRng(seed);
  if (order === 'due' && subdeckMode === 'mixed') {
    // One common sort by urgency over all groups (no round-robin). The planner supplies the key
    // (lower = more urgent); ties and missing keys keep group order, then card order (stable).
    const all = groups.flatMap((g) => g.cardIds);
    return all
      .map((id, i) => ({ id, i, k: dueKey?.[id] ?? Number.POSITIVE_INFINITY }))
      .sort((a, b) => (a.k === b.k ? a.i - b.i : a.k < b.k ? -1 : 1))
      .map((x) => x.id);
  }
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
