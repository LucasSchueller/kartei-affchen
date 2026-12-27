import { compareByPosition } from './positions.js';
import type { Deck } from './schema/entities.js';
import type { Id } from './schema/common.js';

export interface DeckTreeNode {
  deck: Deck;
  children: DeckTreeNode[];
}

/** True if following parentId from the deck leads back to the deck itself. */
function inCycle(deck: Deck, byId: ReadonlyMap<Id, Deck>): boolean {
  let cur: Deck | undefined = deck;
  for (let steps = 0; steps <= byId.size; steps++) {
    const parentId: Id | null = cur.parentId;
    if (parentId === null) return false;
    if (parentId === deck.id) return true;
    cur = byId.get(parentId);
    if (!cur) return false;
  }
  return false;
}

/**
 * Parent as used for tree and inheritance: null for roots, orphans (missing parent)
 * and decks that are part of a parent cycle (after sync); such decks count as roots.
 */
export function effectiveParentId(deck: Deck, byId: ReadonlyMap<Id, Deck>): Id | null {
  if (deck.parentId === null || !byId.has(deck.parentId)) return null;
  return inCycle(deck, byId) ? null : deck.parentId;
}

/** Effective parent for every deck, computed once. */
export function effectiveParents(byId: ReadonlyMap<Id, Deck>): Map<Id, Id | null> {
  const result = new Map<Id, Id | null>();
  for (const deck of byId.values()) result.set(deck.id, effectiveParentId(deck, byId));
  return result;
}

/** Forest sorted by (position, id). Cycles and orphans become roots. Callers pass live decks. */
export function buildDeckTree(decks: readonly Deck[]): DeckTreeNode[] {
  const byId = new Map<Id, Deck>();
  for (const d of decks) byId.set(d.id, d);
  const nodes = new Map<Id, DeckTreeNode>();
  for (const d of byId.values()) nodes.set(d.id, { deck: d, children: [] });
  const roots: DeckTreeNode[] = [];
  for (const d of byId.values()) {
    const node = nodes.get(d.id)!;
    const parentId = effectiveParentId(d, byId);
    if (parentId === null) roots.push(node);
    else nodes.get(parentId)!.children.push(node);
  }
  const sort = (list: DeckTreeNode[]): void => {
    list.sort((a, b) => compareByPosition(a.deck, b.deck));
    for (const n of list) sort(n.children);
  };
  sort(roots);
  return roots;
}

/**
 * Decks whose cards the page of a deck shows: the deck itself, even if it is archived, and its
 * sub-decks without archived ones and everything below them.
 */
export function shownDeckIds(tree: readonly DeckTreeNode[], deckId: Id): Id[] {
  const visible = (nodes: readonly DeckTreeNode[]): DeckTreeNode[] =>
    nodes
      .filter((n) => n.deck.id === deckId || !n.deck.archived)
      .map((n) => ({ ...n, children: visible(n.children) }));
  const find = (nodes: readonly DeckTreeNode[]): DeckTreeNode | undefined => {
    for (const n of nodes) {
      const hit = n.deck.id === deckId ? n : find(n.children);
      if (hit) return hit;
    }
    return undefined;
  };
  const start = find(tree);
  return start ? descendantIds(visible([start]), deckId) : [];
}

/** Pre-order ids of the subtree including deckId; empty if the deck is not in the tree. */
export function descendantIds(tree: readonly DeckTreeNode[], deckId: Id): Id[] {
  const collect = (node: DeckTreeNode, out: Id[]): Id[] => {
    out.push(node.deck.id);
    for (const c of node.children) collect(c, out);
    return out;
  };
  const find = (list: readonly DeckTreeNode[]): DeckTreeNode | undefined => {
    for (const n of list) {
      if (n.deck.id === deckId) return n;
      const hit = find(n.children);
      if (hit) return hit;
    }
    return undefined;
  };
  const start = find(tree);
  return start ? collect(start, []) : [];
}

/** False if the deck or the new parent is unknown, or the parent lies in the deck's own subtree. */
export function canMoveDeck(decks: readonly Deck[], deckId: Id, newParentId: Id | null): boolean {
  const byId = new Map<Id, Deck>(decks.map((d) => [d.id, d]));
  if (!byId.has(deckId)) return false;
  if (newParentId === null) return true;
  if (!byId.has(newParentId)) return false;
  const seen = new Set<Id>();
  let cur: Id | null = newParentId;
  while (cur !== null && !seen.has(cur)) {
    if (cur === deckId) return false;
    seen.add(cur);
    cur = byId.get(cur)?.parentId ?? null;
  }
  return true;
}

/** Ids of all archived decks including every deck below an archived one (concept 4.1). */
export function archivedDeckIds(decks: readonly Deck[]): Set<Id> {
  const byId = new Map(decks.map((d) => [d.id, d]));
  const parents = effectiveParents(byId);
  const out = new Set<Id>();
  for (const deck of decks) {
    let cur: Id | null = deck.id;
    for (let n = 0; cur !== null && n <= decks.length; n++) {
      if (byId.get(cur)?.archived) {
        out.add(deck.id);
        break;
      }
      cur = parents.get(cur) ?? null;
    }
  }
  return out;
}
