import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { changedPaths, escapeSegment, fromPaths, toPaths, unescapeSegment } from './fields.js';

describe('ADR 0017 section 4: paths', () => {
  it('escaping round trips for arbitrary keys', () => {
    fc.assert(
      fc.property(fc.string(), (s) => {
        const e = escapeSegment(s);
        expect(e).not.toContain('/');
        expect(unescapeSegment(e)).toBe(s);
      }),
    );
  });

  it('nested maps split per key, keys with / and ~ survive', () => {
    const note = { id: 'n', tags: ['a'], fields: { 'A/B': 'x', 'c~d': 'y' }, updatedAt: 'u' };
    const paths = toPaths('notes', note);
    expect(Object.keys(paths).sort()).toEqual([
      'fields/A~1B',
      'fields/c~0d',
      'id',
      'tags',
      'updatedAt',
    ]);
    expect(fromPaths('notes', paths)).toEqual(note);
  });

  it('empty or non-object map values stay one path', () => {
    expect(toPaths('notes', { fields: {} })).toEqual({ fields: {} });
    expect(fromPaths('notes', { fields: {} })).toEqual({ fields: {} });
  });

  it('a record with very many sub-paths is rebuilt in linear time', () => {
    const paths: Record<string, unknown> = {};
    for (let i = 0; i < 20_000; i++) paths[`fields/f${i}`] = i;
    const started = Date.now();
    const { fields } = fromPaths('notes', paths) as { fields: object };
    expect(Object.keys(fields)).toHaveLength(20_000);
    expect(Date.now() - started).toBeLessThan(2_000);
  });

  it('local-only schedule is not transferred', () => {
    expect(toPaths('cards', { id: 'c', schedule: { due: 1 } })).toEqual({ id: 'c' });
  });

  it('changedPaths: per-key change, removal, no updatedAt, no schedule', () => {
    const before = { id: 'n', tags: [], fields: { a: '1', b: '2' }, updatedAt: '1' };
    const after = { id: 'n', tags: [], fields: { a: '1', b: '3', c: '4' }, updatedAt: '2' };
    expect(changedPaths('notes', before, after)).toEqual(['fields/b', 'fields/c']);
    expect(changedPaths('notes', after, { id: 'n', tags: [], fields: { a: '1' } })).toEqual([
      'fields/b',
      'fields/c',
    ]);
    expect(changedPaths('cards', { id: 'c', schedule: 1 }, { id: 'c', schedule: 2 })).toEqual([]);
    expect(changedPaths('notes', undefined, { id: 'n', tags: [] })).toEqual(['id', 'tags']);
  });
});

describe('__proto__ keys and whole value next to sub-paths', () => {
  it('a field named __proto__ round-trips through toPaths/fromPaths', () => {
    const fields = JSON.parse('{"__proto__":"x","Front":"a"}') as Record<string, unknown>;
    const paths = toPaths('notes', { id: 'n', fields });
    expect(Object.keys(paths).sort()).toEqual(['fields/Front', 'fields/__proto__', 'id']);
    const back = fromPaths('notes', paths) as { fields: Record<string, unknown> };
    expect(Object.keys(back.fields).sort()).toEqual(['Front', '__proto__']);
    expect(Object.getPrototypeOf(back.fields)).toBe(Object.prototype);
    expect(Object.getOwnPropertyDescriptor(back.fields, '__proto__')?.value).toBe('x');
  });
});
