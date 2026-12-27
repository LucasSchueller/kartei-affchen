import { describe, expect, it } from 'vitest';
import { v5 as uuidv5 } from 'uuid';
import { buildDeckTree, canMoveDeck, descendantIds, shownDeckIds } from './tree.js';
import { positionBetween, reorder, compareByPosition } from './positions.js';
import type { Deck } from './schema/entities.js';

const NS = '6ba7b810-9dad-11d1-80b4-00c04fd430c8';
const id = (n: string): string => uuidv5(n, NS);

function deck(name: string, parent: string | null, position = 'a0'): Deck {
  return {
    id: id(name),
    parentId: parent === null ? null : id(parent),
    archived: false,
    name,
    position,
    presetId: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    deletedAt: null,
  };
}

describe('buildDeckTree', () => {
  it('nests children and sorts by (position, id)', () => {
    const tree = buildDeckTree([
      deck('c', 'a', 'a2'),
      deck('b', 'a', 'a1'),
      deck('a', null, 'a0'),
      deck('z', null, 'Zz'),
    ]);
    expect(tree.map((n) => n.deck.name)).toEqual(['z', 'a']);
    expect(tree[1]!.children.map((n) => n.deck.name)).toEqual(['b', 'c']);
  });

  it('breaks ties by id', () => {
    const tree = buildDeckTree([deck('x', null), deck('y', null)]);
    const expected = [id('x'), id('y')].sort();
    expect(tree.map((n) => n.deck.id)).toEqual(expected);
  });

  it('turns a cycle A->B->A into two roots without looping', () => {
    const tree = buildDeckTree([deck('a', 'b'), deck('b', 'a'), deck('c', 'a')]);
    expect(tree).toHaveLength(2);
    const a = tree.find((n) => n.deck.name === 'a')!;
    expect(a.children.map((n) => n.deck.name)).toEqual(['c']);
  });

  it('treats a self-parent and orphans as roots', () => {
    const tree = buildDeckTree([deck('s', 's'), deck('o', 'missing')]);
    expect(tree).toHaveLength(2);
  });
});

describe('descendantIds', () => {
  const tree = buildDeckTree([
    deck('a', null),
    deck('b', 'a', 'a0'),
    deck('c', 'b'),
    deck('d', 'a', 'a1'),
    deck('e', null, 'a1'),
  ]);
  it('includes the deck and its whole subtree', () => {
    expect(descendantIds(tree, id('a'))).toEqual([id('a'), id('b'), id('c'), id('d')]);
    expect(descendantIds(tree, id('c'))).toEqual([id('c')]);
  });
  it('returns an empty list for unknown decks', () => {
    expect(descendantIds(tree, id('nope'))).toEqual([]);
  });
});

describe('shownDeckIds', () => {
  const tree = buildDeckTree([
    deck('a', null),
    { ...deck('b', 'a'), archived: true },
    deck('c', 'b'),
    deck('d', 'a'),
  ]);
  it('leaves out archived sub-decks and everything below them', () => {
    expect(shownDeckIds(tree, id('a'))).toEqual([id('a'), id('d')]);
  });
  it('keeps the deck itself when it is archived', () => {
    expect(shownDeckIds(tree, id('b'))).toEqual([id('b'), id('c')]);
    expect(shownDeckIds(tree, id('nope'))).toEqual([]);
  });
});

describe('canMoveDeck', () => {
  const decks = [deck('a', null), deck('b', 'a'), deck('c', 'b'), deck('x', null)];
  it('forbids moving into the own subtree or itself', () => {
    expect(canMoveDeck(decks, id('a'), id('c'))).toBe(false);
    expect(canMoveDeck(decks, id('a'), id('b'))).toBe(false);
    expect(canMoveDeck(decks, id('a'), id('a'))).toBe(false);
  });
  it('allows other moves and moving to the root', () => {
    expect(canMoveDeck(decks, id('c'), id('x'))).toBe(true);
    expect(canMoveDeck(decks, id('c'), null)).toBe(true);
    expect(canMoveDeck(decks, id('b'), id('x'))).toBe(true);
  });
  it('rejects unknown decks and parents', () => {
    expect(canMoveDeck(decks, id('nope'), null)).toBe(false);
    expect(canMoveDeck(decks, id('a'), id('nope'))).toBe(false);
  });
});

describe('positionBetween', () => {
  it('handles open ends', () => {
    const first = positionBetween(null, null);
    expect(positionBetween(first, null) > first).toBe(true);
    expect(positionBetween(null, first) < first).toBe(true);
  });
  it('keeps 200 insertions at the same spot sorted', () => {
    const first = positionBetween(null, null);
    const last = positionBetween(first, null);
    const keys = [first, last];
    for (let i = 0; i < 200; i++) {
      keys.splice(1, 0, positionBetween(keys[0]!, keys[1]!));
    }
    // each new key sits right after the first
    for (let i = 1; i < keys.length; i++) expect(keys[i - 1]! < keys[i]!).toBe(true);
    expect(new Set(keys).size).toBe(keys.length);
  });
  it('keeps 200 insertions at the end of a gap sorted', () => {
    const lo = positionBetween(null, null);
    const hi = positionBetween(lo, null);
    const keys = [lo];
    const upper = hi;
    for (let i = 0; i < 200; i++) {
      const k = positionBetween(keys[keys.length - 1]!, upper);
      keys.push(k);
    }
    for (let i = 1; i < keys.length; i++) expect(keys[i - 1]! < keys[i]!).toBe(true);
    expect(keys.every((k) => k < upper)).toBe(true);
  });
  it('does not throw for invalid foreign keys', () => {
    for (const bad of ['', '!', 'zz zz', 'a', '0']) {
      expect(() => positionBetween(bad, null)).not.toThrow();
      expect(() => positionBetween(null, bad)).not.toThrow();
      expect(() => positionBetween(bad, 'a1')).not.toThrow();
    }
    expect(positionBetween('!', null)).toBe(positionBetween(null, null));
    const changes = reorder(
      [
        { id: id('a'), position: '!' },
        { id: id('b'), position: 'a1' },
      ],
      id('b'),
      0,
    );
    expect(changes.length).toBeGreaterThan(0);
  });
  it('does not throw for tied or reversed keys', () => {
    expect(positionBetween('a1', 'a1') > 'a1').toBe(true);
    expect(positionBetween('a2', 'a1') > 'a2').toBe(true);
  });
});

describe('reorder', () => {
  const sib = (n: string, position: string) => ({ id: id(n), position });

  it('changes only the moved item when keys are distinct', () => {
    const siblings = [sib('a', 'a0'), sib('b', 'a1'), sib('c', 'a2')];
    const changes = reorder(siblings, id('a'), 2);
    expect(changes).toHaveLength(1);
    expect(changes[0]!.id).toBe(id('a'));
    expect(changes[0]!.position > 'a2').toBe(true);
  });

  it('moves to the front and into the middle', () => {
    const siblings = [sib('a', 'a0'), sib('b', 'a1'), sib('c', 'a2')];
    const front = reorder(siblings, id('c'), 0);
    expect(front).toHaveLength(1);
    expect(front[0]!.position < 'a0').toBe(true);
    const mid = reorder(siblings, id('c'), 1);
    expect(mid[0]!.position > 'a0' && mid[0]!.position < 'a1').toBe(true);
  });

  it('returns nothing when the item is already at the target', () => {
    const siblings = [sib('a', 'a0'), sib('b', 'a1')];
    expect(reorder(siblings, id('b'), 1)).toEqual([]);
    expect(reorder(siblings, id('b'), 99)).toEqual([]);
  });

  it('returns nothing for unknown ids', () => {
    expect(reorder([sib('a', 'a0')], id('zzz'), 0)).toEqual([]);
  });

  it('resolves equal keys and yields a strictly sorted result in the requested order', () => {
    const siblings = [sib('a', 'a0'), sib('b', 'a0'), sib('c', 'a0'), sib('d', 'a0')];
    const sortedIds = [...siblings].sort(compareByPosition).map((s) => s.id);
    const moved = sortedIds[0]!;
    const changes = reorder(siblings, moved, 2);
    const merged = siblings.map((s) => changes.find((c) => c.id === s.id) ?? s);
    const result = [...merged].sort(compareByPosition);
    for (let i = 1; i < result.length; i++) {
      expect(result[i - 1]!.position < result[i]!.position).toBe(true);
    }
    const expected = sortedIds.filter((x) => x !== moved);
    expected.splice(2, 0, moved);
    expect(result.map((s) => s.id)).toEqual(expected);
  });

  it('resolves ties among the neighbours of the target slot', () => {
    const siblings = [sib('a', 'a0'), sib('b', 'a1'), sib('c', 'a1'), sib('d', 'a5')];
    const changes = reorder(siblings, id('d'), 2);
    const merged = siblings.map((s) => changes.find((c) => c.id === s.id) ?? s);
    const result = [...merged].sort(compareByPosition);
    for (let i = 1; i < result.length; i++) {
      expect(result[i - 1]!.position < result[i]!.position).toBe(true);
    }
    expect(result[2]!.id).toBe(id('d'));
  });
});
