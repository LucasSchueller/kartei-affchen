import { buildDeckTree } from './tree.js';
import type { Deck } from './schema/entities.js';
import { describe, expect, it } from 'vitest';
import {
  flattenTree,
  isNoopMove,
  planKeyboardMove,
  positionForPlan,
  projectDrag,
  withoutDescendants,
} from './treeMoves.js';

function deck(id: string, parentId: string | null, position: string): Deck {
  return {
    id,
    parentId,
    archived: false,
    name: id,
    position,
    presetId: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    deletedAt: null,
  };
}

// a (a1, a2), b, c
const decks = [
  deck('a', null, 'a0'),
  deck('a1', 'a', 'a0'),
  deck('a2', 'a', 'a1'),
  deck('b', null, 'a1'),
  deck('c', null, 'a2'),
];
const roots = buildDeckTree(decks);

describe('flattenTree', () => {
  it('lists the tree in pre-order with depth and parent', () => {
    expect(flattenTree(roots).map((i) => [i.id, i.depth, i.parentId])).toEqual([
      ['a', 0, null],
      ['a1', 1, 'a'],
      ['a2', 1, 'a'],
      ['b', 0, null],
      ['c', 0, null],
    ]);
  });

  it('drops the subtree of the active row', () => {
    expect(withoutDescendants(flattenTree(roots), 'a').map((i) => i.id)).toEqual(['a', 'b', 'c']);
  });
});

describe('planKeyboardMove', () => {
  it('moves within the siblings and refuses at the ends', () => {
    expect(planKeyboardMove(roots, 'b', 'up')).toEqual({ parentId: null, index: 0 });
    expect(planKeyboardMove(roots, 'a', 'up')).toBeNull();
    expect(planKeyboardMove(roots, 'c', 'down')).toBeNull();
    expect(planKeyboardMove(roots, 'a1', 'down')).toEqual({ parentId: 'a', index: 1 });
  });

  it('indents below the previous sibling and outdents behind the parent', () => {
    expect(planKeyboardMove(roots, 'b', 'indent')).toEqual({ parentId: 'a', index: 2 });
    expect(planKeyboardMove(roots, 'a', 'indent')).toBeNull();
    expect(planKeyboardMove(roots, 'a1', 'outdent')).toEqual({ parentId: null, index: 1 });
    expect(planKeyboardMove(roots, 'b', 'outdent')).toBeNull();
  });

  it('writes exactly one position between the new neighbours', () => {
    const plan = planKeyboardMove(roots, 'c', 'up')!;
    const position = positionForPlan(roots, 'c', plan);
    expect(position > 'a0' && position < 'a1').toBe(true);
  });

  it('recognizes moves that change nothing', () => {
    expect(isNoopMove(roots, 'b', { parentId: null, index: 1 })).toBe(true);
    expect(isNoopMove(roots, 'b', { parentId: null, index: 0 })).toBe(false);
  });
});

describe('projectDrag', () => {
  const flat = flattenTree(roots);

  it('keeps the depth without horizontal movement', () => {
    const items = withoutDescendants(flat, 'b');
    expect(projectDrag(items, 'b', 'c', 0, 24)).toMatchObject({
      parentId: null,
      index: 2,
      depth: 0,
    });
  });

  it('nests into the row above when dragged to the right', () => {
    const items = withoutDescendants(flat, 'c');
    // c stays below b, moved one indent to the right: becomes child of b
    expect(projectDrag(items, 'c', 'c', 24, 24)).toMatchObject({
      parentId: 'b',
      index: 0,
      depth: 1,
    });
  });

  it('never nests deeper than one below the previous row', () => {
    const items = withoutDescendants(flat, 'c');
    expect(projectDrag(items, 'c', 'c', 240, 24)?.depth).toBe(1);
  });

  it('never offers a parent inside the own subtree', () => {
    const items = withoutDescendants(flat, 'a');
    for (const over of items.map((i) => i.id)) {
      const plan = projectDrag(items, 'a', over, 240, 24);
      expect(plan?.parentId === 'a1' || plan?.parentId === 'a2').toBe(false);
    }
  });
});
