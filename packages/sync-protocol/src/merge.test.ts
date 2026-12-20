import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { formatHlc } from './hlc.js';
import { fromPaths } from './fields.js';
import { fieldMapValues, mergeFields, type FieldMap, type FieldValue } from './merge.js';

const NODES = ['aaaaaaaa-0000-0000-0000-000000000000', 'bbbbbbbb-0000-0000-0000-000000000000'];
const fieldValue: fc.Arbitrary<FieldValue> = fc
  .record({
    ms: fc.integer({ min: 0, max: 5 }),
    counter: fc.integer({ min: 0, max: 2 }),
    node: fc.constantFrom(...NODES),
    del: fc.boolean(),
    v: fc.oneof(fc.constant(null), fc.string({ maxLength: 3 }), fc.integer({ min: 0, max: 3 })),
  })
  .map(({ ms, counter, node, del, v }) =>
    del
      ? { h: formatHlc({ ms, counter, node }), del: true as const }
      : { h: formatHlc({ ms, counter, node }), v },
  );
const fieldMap: fc.Arbitrary<FieldMap> = fc.dictionary(
  fc.constantFrom('a', 'b', 'fields/x', 'deletedAt', 'updatedAt'),
  fieldValue,
);
const m = (a: FieldMap, b: FieldMap) => mergeFields(a, b).merged;

describe('ADR 0017 section 8: mergeFields properties', () => {
  it('commutative', () => {
    fc.assert(
      fc.property(fieldMap, fieldMap, (a, b) => {
        expect(m(a, b)).toEqual(m(b, a));
      }),
    );
  });
  it('associative', () => {
    fc.assert(
      fc.property(fieldMap, fieldMap, fieldMap, (a, b, c) => {
        expect(m(m(a, b), c)).toEqual(m(a, m(b, c)));
      }),
    );
  });
  it('idempotent', () => {
    fc.assert(
      fc.property(fieldMap, (a) => {
        expect(m(a, a)).toEqual(a);
      }),
    );
  });
  it('changed is empty exactly when merged equals local', () => {
    fc.assert(
      fc.property(fieldMap, fieldMap, (a, b) => {
        const { merged, changed } = mergeFields(a, b);
        expect(changed.length === 0).toBe(
          JSON.stringify(sorted(merged)) === JSON.stringify(sorted(a)),
        );
      }),
    );
  });
});

function sorted(fm: FieldMap): unknown {
  return Object.keys(fm)
    .sort()
    .map((k) => [k, fm[k]]);
}

describe('ADR 0017 sections 4 and 8: merge semantics', () => {
  const h = (ms: number, node = NODES[0]!) => formatHlc({ ms, counter: 0, node });

  it('higher HLC wins per path, other paths are kept', () => {
    const { merged, changed } = mergeFields(
      { front: { h: h(1), v: 'old' }, tags: { h: h(5), v: ['x'] } },
      { front: { h: h(2), v: 'new' }, tags: { h: h(3), v: [] } },
    );
    expect(merged.front!.v).toBe('new');
    expect(merged.tags!.v).toEqual(['x']);
    expect(changed).toEqual(['front']);
  });

  it('deletedAt carries its own HLC: later edit of another field does not undelete, later restore does', () => {
    const del = { deletedAt: { h: h(2), v: '2026-01-01T00:00:00Z' }, front: { h: h(1), v: 'a' } };
    const edit = mergeFields(del, { front: { h: h(9), v: 'b' } }).merged;
    expect(edit.deletedAt!.v).toBe('2026-01-01T00:00:00Z');
    const restored = mergeFields(edit, { deletedAt: { h: h(10), v: null } }).merged;
    expect(restored.deletedAt!.v).toBeNull();
  });

  it('removed fields win only with a newer HLC', () => {
    const base = { 'fields/x': { h: h(5), v: '1' } };
    expect(
      mergeFields(base, { 'fields/x': { h: h(4), del: true } }).merged['fields/x']!.del,
    ).toBeUndefined();
    expect(mergeFields(base, { 'fields/x': { h: h(6), del: true } }).merged['fields/x']!.del).toBe(
      true,
    );
  });

  it('updatedAt is the maximum, not clock based', () => {
    const { merged } = mergeFields(
      { updatedAt: { h: h(9), v: '2026-01-01T00:00:00Z' } },
      { updatedAt: { h: h(1), v: '2026-06-01T00:00:00Z' } },
    );
    expect(merged.updatedAt!.v).toBe('2026-06-01T00:00:00Z');
  });

  it('equal HLC ties are deterministic: delete first, then canonical JSON', () => {
    const a = { x: { h: h(1), v: { b: 1, a: 2 } } };
    const b = { x: { h: h(1), v: { a: 2, b: 1 } } };
    expect(m(a, b)).toEqual(m(b, a));
    expect(m({ x: { h: h(1), v: 'z' } }, { x: { h: h(1), del: true } }).x!.del).toBe(true);
  });
});

describe('__proto__ and whole value next to sub-paths', () => {
  const hh = (ms: number) =>
    formatHlc({ ms, counter: 0, node: 'aaaaaaaa-0000-4000-8000-000000000001' });
  it('keeps a __proto__ path through mergeFields', () => {
    const remote = JSON.parse(`{"fields/__proto__":{"h":"${hh(1)}","v":"x"}}`) as FieldMap;
    const { merged, changed } = mergeFields(undefined, remote);
    expect(changed).toEqual(['fields/__proto__']);
    expect(Object.keys(merged)).toEqual(['fields/__proto__']);
    const top = JSON.parse(`{"__proto__":{"h":"${hh(1)}","v":1}}`) as FieldMap;
    const m2 = mergeFields({}, top).merged;
    expect(Object.keys(m2)).toEqual(['__proto__']);
    expect(Object.getPrototypeOf(m2)).toBe(Object.prototype);
    expect(fieldMapValues(m2)).toHaveProperty('__proto__');
    expect(Object.keys(fieldMapValues(m2))).toEqual(['__proto__']);
  });
  it('newest clock wins between a whole value and sub-paths', () => {
    const fm: FieldMap = {
      fields: { h: hh(10), v: { a: 'whole', b: 'whole' } },
      'fields/a': { h: hh(5), v: 'old-sub' },
      'fields/b': { h: hh(20), v: 'new-sub' },
    };
    expect(fieldMapValues(fm)).toEqual({
      fields: { a: 'whole', b: 'whole' },
      'fields/b': 'new-sub',
    });
    expect(fromPaths('notes', fieldMapValues(fm))).toEqual({
      fields: { a: 'whole', b: 'new-sub' },
    });
    const del: FieldMap = { ...fm, fields: { h: hh(30), del: true } };
    expect(fieldMapValues(del)).toEqual({ 'fields/a': 'old-sub', 'fields/b': 'new-sub' });
  });
});
