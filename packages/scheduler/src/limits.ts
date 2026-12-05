import type { DeckTreeNode, Id, PresetSettings } from '@kartei/core';
import type { DayCount } from './day.js';

/**
 * Remaining daily allowance per deck. A deck's limit applies to its whole subtree, so
 * remaining = limit minus everything taken today in the subtree, floored at 0.
 * Throws if a deck in the tree has no settings (callers pass resolveAllSettings for all decks).
 */
export function remainingLimits(
  tree: DeckTreeNode[],
  settings: Map<Id, PresetSettings>,
  today: Map<Id, DayCount>,
): Map<Id, DayCount> {
  const out = new Map<Id, DayCount>();
  const visit = (node: DeckTreeNode): DayCount => {
    const own = today.get(node.deck.id);
    const sum: DayCount = { new: own?.new ?? 0, review: own?.review ?? 0 };
    for (const child of node.children) {
      const c = visit(child);
      sum.new += c.new;
      sum.review += c.review;
    }
    const s = settings.get(node.deck.id);
    if (!s) throw new Error(`Missing settings for deck ${node.deck.id}`);
    out.set(node.deck.id, {
      new: Math.max(0, s.newPerDay - sum.new),
      review: Math.max(0, s.reviewLimitPerDay - sum.review),
    });
    return sum;
  };
  for (const root of tree) visit(root);
  return out;
}

/**
 * Whether a card from deckId may be taken when studying rootId: every deck from deckId up to
 * rootId must have allowance left. False if deckId is not inside rootId's subtree.
 */
export function mayTake(
  deckId: Id,
  rootId: Id,
  kind: 'new' | 'review',
  remaining: Map<Id, DayCount>,
  parentOf: (id: Id) => Id | null,
): boolean {
  const seen = new Set<Id>();
  let cur: Id | null = deckId;
  while (cur !== null && !seen.has(cur)) {
    seen.add(cur);
    const r = remaining.get(cur);
    if (r && r[kind] <= 0) return false;
    if (cur === rootId) return true;
    cur = parentOf(cur);
  }
  return false;
}
