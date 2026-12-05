import {
  buildDeckTree,
  DEFAULT_SETTINGS,
  effectiveParents,
  type Deck,
  type PresetSettings,
} from '@kartei/core';
import { describe, expect, it } from 'vitest';
import { remainingLimits, mayTake } from './limits.js';

const ts = '2026-01-01T00:00:00.000Z';
function deck(id: string, parentId: string | null, position: string): Deck {
  return {
    id,
    parentId,
    archived: false,
    name: id,
    position,
    presetId: null,
    createdAt: ts,
    updatedAt: ts,
    deletedAt: null,
  };
}
const decks = [
  deck('P', null, 'a0'),
  deck('C1', 'P', 'a0'),
  deck('C2', 'P', 'a1'),
  deck('G', 'C1', 'a0'),
  deck('Other', null, 'a1'),
];
const tree = buildDeckTree(decks);
const parents = effectiveParents(new Map(decks.map((d) => [d.id, d])));
const parentOf = (id: string): string | null => parents.get(id) ?? null;
const s = (n: number, r: number): PresetSettings => ({
  ...DEFAULT_SETTINGS,
  newPerDay: n,
  reviewLimitPerDay: r,
});

/** Settings for every deck in the tree; defaults are generous. */
const full = (over: Record<string, PresetSettings>): Map<string, PresetSettings> =>
  new Map(decks.map((d) => [d.id, over[d.id] ?? s(1000, 1000)]));

describe('remainingLimits', () => {
  const settings = new Map<string, PresetSettings>([
    ['P', s(5, 100)],
    ['C1', s(10, 50)],
    ['C2', s(10, 50)],
    ['G', s(3, 20)],
    ['Other', s(1, 1)],
  ]);

  it('sums over subtrees', () => {
    const today = new Map([
      ['G', { new: 2, review: 5 }],
      ['C1', { new: 1, review: 0 }],
      ['C2', { new: 1, review: 10 }],
    ]);
    const r = remainingLimits(tree, settings, today);
    expect(r.get('G')).toEqual({ new: 1, review: 15 });
    expect(r.get('C1')).toEqual({ new: 7, review: 45 });
    expect(r.get('C2')).toEqual({ new: 9, review: 40 });
    expect(r.get('P')).toEqual({ new: 1, review: 85 });
    expect(r.get('Other')).toEqual({ new: 1, review: 1 });
  });

  it('floors at zero', () => {
    const r = remainingLimits(tree, full({ P: s(2, 2) }), new Map([['G', { new: 9, review: 9 }]]));
    expect(r.get('P')).toEqual({ new: 0, review: 0 });
  });

  it('throws when a deck in the tree has no settings', () => {
    expect(() => remainingLimits(tree, new Map([['P', s(2, 2)]]), new Map())).toThrow(
      /C1|G|C2|Other/,
    );
  });
});

describe('mayTake', () => {
  it('parent limit 5 and child limit 10 allow at most 5 new cards through the parent', () => {
    const settings = full({ P: s(5, 100), C1: s(10, 100) });
    let today = new Map<string, { new: number; review: number }>();
    let taken = 0;
    for (let i = 0; i < 20; i++) {
      const remaining = remainingLimits(tree, settings, today);
      if (!mayTake('C1', 'P', 'new', remaining, parentOf)) break;
      taken++;
      today = new Map([['C1', { new: taken, review: 0 }]]);
    }
    expect(taken).toBe(5);
  });

  it('studying the child directly is bound only by the chain from child to chosen root', () => {
    const settings = full({ P: s(0, 100), C1: s(10, 100) });
    const remaining = remainingLimits(tree, settings, new Map());
    expect(mayTake('C1', 'C1', 'new', remaining, parentOf)).toBe(true);
    expect(mayTake('C1', 'P', 'new', remaining, parentOf)).toBe(false);
  });

  it('checks every deck on the path and the kind separately', () => {
    const remaining = new Map([
      ['P', { new: 3, review: 0 }],
      ['C1', { new: 0, review: 3 }],
      ['G', { new: 1, review: 1 }],
    ]);
    expect(mayTake('G', 'P', 'new', remaining, parentOf)).toBe(false); // C1 exhausted
    expect(mayTake('G', 'P', 'review', remaining, parentOf)).toBe(false); // P exhausted
    expect(mayTake('G', 'C1', 'review', remaining, parentOf)).toBe(true);
  });

  it('rejects decks outside the root subtree', () => {
    expect(mayTake('Other', 'P', 'new', new Map(), parentOf)).toBe(false);
    expect(mayTake('P', 'P', 'new', new Map(), parentOf)).toBe(true);
  });
});
