import { positionBetween } from './positions.js';
import type { Id } from './schema/common.js';
import type { Deck } from './schema/entities.js';
import type { DeckTreeNode } from './tree.js';

/** One visible row of the flattened (pre-order) deck tree. */
export interface FlatItem {
  id: Id;
  parentId: Id | null;
  depth: number;
  deck: Deck;
}

/** Target of a move: new parent and index among the new siblings WITHOUT the moved deck. */
export interface MovePlan {
  parentId: Id | null;
  index: number;
}

export type KeyboardMove = 'up' | 'down' | 'indent' | 'outdent';

export function flattenTree(roots: readonly DeckTreeNode[]): FlatItem[] {
  const out: FlatItem[] = [];
  const walk = (nodes: readonly DeckTreeNode[], parentId: Id | null, depth: number): void => {
    for (const node of nodes) {
      out.push({ id: node.deck.id, parentId, depth, deck: node.deck });
      walk(node.children, node.deck.id, depth + 1);
    }
  };
  walk(roots, null, 0);
  return out;
}

/** Removes the subtree below `activeId` (the active row stays); used while dragging. */
export function withoutDescendants(items: readonly FlatItem[], activeId: Id): FlatItem[] {
  const start = items.findIndex((i) => i.id === activeId);
  if (start < 0) return [...items];
  const depth = items[start]!.depth;
  let end = start + 1;
  while (end < items.length && items[end]!.depth > depth) end++;
  return [...items.slice(0, start + 1), ...items.slice(end)];
}

interface Location {
  parentId: Id | null;
  index: number;
  siblings: readonly DeckTreeNode[];
}

function locate(roots: readonly DeckTreeNode[]): Map<Id, Location> {
  const map = new Map<Id, Location>();
  const walk = (nodes: readonly DeckTreeNode[], parentId: Id | null): void => {
    nodes.forEach((node, index) => {
      map.set(node.deck.id, { parentId, index, siblings: nodes });
      walk(node.children, node.deck.id);
    });
  };
  walk(roots, null);
  return map;
}

function childrenOf(roots: readonly DeckTreeNode[], parentId: Id | null): readonly DeckTreeNode[] {
  if (parentId === null) return roots;
  const find = (nodes: readonly DeckTreeNode[]): readonly DeckTreeNode[] | undefined => {
    for (const n of nodes) {
      if (n.deck.id === parentId) return n.children;
      const hit = find(n.children);
      if (hit) return hit;
    }
    return undefined;
  };
  return find(roots) ?? [];
}

/** Plan for a button/keyboard move, or null if the move is not possible. */
export function planKeyboardMove(
  roots: readonly DeckTreeNode[],
  id: Id,
  action: KeyboardMove,
): MovePlan | null {
  const locations = locate(roots);
  const loc = locations.get(id);
  if (!loc) return null;
  switch (action) {
    case 'up':
      return loc.index > 0 ? { parentId: loc.parentId, index: loc.index - 1 } : null;
    case 'down':
      return loc.index < loc.siblings.length - 1
        ? { parentId: loc.parentId, index: loc.index + 1 }
        : null;
    case 'indent': {
      const prev = loc.siblings[loc.index - 1];
      return prev ? { parentId: prev.deck.id, index: prev.children.length } : null;
    }
    case 'outdent': {
      if (loc.parentId === null) return null;
      const parent = locations.get(loc.parentId);
      return parent ? { parentId: parent.parentId, index: parent.index + 1 } : null;
    }
  }
}

/** True if the plan would leave the deck where it is. */
export function isNoopMove(roots: readonly DeckTreeNode[], id: Id, plan: MovePlan): boolean {
  const loc = locate(roots).get(id);
  return !loc || (loc.parentId === plan.parentId && loc.index === plan.index);
}

/** Fractional position that realizes the plan; only the moved deck needs a new position. */
export function positionForPlan(roots: readonly DeckTreeNode[], id: Id, plan: MovePlan): string {
  const siblings = childrenOf(roots, plan.parentId).filter((n) => n.deck.id !== id);
  const index = Math.max(0, Math.min(plan.index, siblings.length));
  return positionBetween(
    siblings[index - 1]?.deck.position ?? null,
    siblings[index]?.deck.position ?? null,
  );
}

/**
 * Depth projection while dragging (dnd-kit tree pattern): `items` must not contain the
 * descendants of the active row. The horizontal offset chooses the depth within the limits
 * given by the neighbours at the drop position.
 */
export function projectDrag(
  items: readonly FlatItem[],
  activeId: Id,
  overId: Id,
  offsetX: number,
  indentWidth: number,
): (MovePlan & { depth: number }) | null {
  const activeIndex = items.findIndex((i) => i.id === activeId);
  const overIndex = items.findIndex((i) => i.id === overId);
  if (activeIndex < 0 || overIndex < 0) return null;
  const active = items[activeIndex]!;
  const moved = [...items];
  moved.splice(activeIndex, 1);
  moved.splice(overIndex, 0, active);
  const prev = moved[overIndex - 1];
  const next = moved[overIndex + 1];
  const maxDepth = prev ? prev.depth + 1 : 0;
  const minDepth = next ? next.depth : 0;
  const wanted = active.depth + Math.round(offsetX / indentWidth);
  const depth = Math.max(minDepth, Math.min(maxDepth, wanted));

  let parentId: Id | null = null;
  if (depth > 0 && prev) {
    if (depth === prev.depth) parentId = prev.parentId;
    else if (depth > prev.depth) parentId = prev.id;
    else {
      for (let i = overIndex - 1; i >= 0; i--) {
        if (moved[i]!.depth === depth) {
          parentId = moved[i]!.parentId;
          break;
        }
      }
    }
  }
  let index = 0;
  for (let i = 0; i < overIndex; i++) if (moved[i]!.parentId === parentId) index++;
  return { parentId, index, depth };
}
