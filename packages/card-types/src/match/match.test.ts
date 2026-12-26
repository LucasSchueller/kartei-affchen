import { describe, expect, it } from 'vitest';
import {
  builtinCardTypes,
  createRegistry,
  matchType,
  orderRights,
  type MatchFields,
} from '../index.js';

const REF = { key: 'q', ordinal: 1 };
const make = (rights = ['miau', 'wuff', 'muh'], over: Partial<MatchFields> = {}): MatchFields => ({
  prompt: 'Wer macht was?',
  pairs: rights.map((right, i) => ({ id: `p${i}`, left: `Tier ${i}`, right })),
  ...over,
});
const grade = (f: MatchFields, pairs: unknown) => matchType.grade!(f, REF, { pairs });

describe('match type', () => {
  it('is registered with one card q and a default for the pairs', () => {
    expect(createRegistry(builtinCardTypes()).get('match')).toBe(matchType);
    expect(matchType.generateCards(make())).toEqual([REF]);
    expect(matchType.fieldsSchema.parse({ prompt: 'p' })).toMatchObject({ pairs: [] });
  });

  it('never offers the right side aligned with the left', () => {
    expect(orderRights(make(['a', 'b']), () => 0.999).map((p) => p.right)).toEqual(['b', 'a']);
  });

  it('recommends pass only for a complete, right assignment', () => {
    expect(grade(make(), { p0: 'p0', p1: 'p1', p2: 'p2' }).suggested).toBe('pass');
    expect(grade(make(), { p0: 'p1', p1: 'p0', p2: 'p2' })).toMatchObject({
      suggested: 'fail',
      detail: { wrong: ['p0', 'p1'] },
    });
    expect(grade(make(), { p0: 'p0' })).toMatchObject({ detail: { wrong: ['p1', 'p2'] } });
  });

  it('treats equal right texts as interchangeable', () => {
    expect(grade(make(['ja', 'nein', 'ja ']), { p0: 'p2', p1: 'p1', p2: 'p0' }).suggested).toBe(
      'pass',
    );
  });

  it('rejects unknown ids, a right side used twice and other shapes', () => {
    for (const bad of [undefined, null, [], { p0: 'zz' }, { p0: 'p1', p1: 'p1' }, { p0: 1 }]) {
      expect(grade(make(), bad)).toMatchObject({ suggested: 'fail', detail: { invalid: true } });
    }
  });

  it('faces list the right side sorted in front and the pairs behind', () => {
    const faces = matchType.faces(make(['b', 'a']), REF);
    expect(faces.front).toBe('Wer macht was?\n\n- Tier 0\n- Tier 1\n\na · b');
    expect(faces.back).toBe('- Tier 0 → b\n- Tier 1 → a');
  });

  it('validates prompt, pair count and both sides', () => {
    expect(matchType.validate(make())).toEqual([]);
    expect(matchType.validate(make(['x'], { prompt: '' })).map((i) => i.path)).toEqual([
      'prompt',
      'pairs',
    ]);
    const pairs = [
      { id: 'a', left: '', right: '' },
      { id: 'b', left: 'l', right: 'r' },
    ];
    expect(matchType.validate(make([], { pairs })).map((i) => i.path)).toEqual([
      'pairs.0.left',
      'pairs.0.right',
    ]);
  });
});
