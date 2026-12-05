import { describe, expect, it, vi } from 'vitest';
import { createMediaUrlCache } from './urls';
import { insertAtCursor, mediaMarkdown, replaceMissingMedia } from './insert';

function setup(capacity: number, blobs: Record<string, Blob> = {}) {
  let n = 0;
  const revoke = vi.fn();
  const getBlob = vi.fn((id: string) => Promise.resolve(blobs[id]));
  const cache = createMediaUrlCache({
    capacity,
    getBlob,
    create: () => `blob:test/${(n += 1)}`,
    revoke,
  });
  return { cache, revoke, getBlob };
}

const blob = (): Blob => new Blob(['x']);

describe('createMediaUrlCache', () => {
  it('loads once and serves later requests from the cache', async () => {
    const { cache, getBlob } = setup(3, { a: blob() });
    expect(cache.peek('a')).toBeUndefined();
    const [u1, u2] = await Promise.all([cache.get('a'), cache.get('a')]);
    expect(u1).toBe(u2);
    expect(cache.peek('a')).toBe(u1);
    expect(getBlob).toHaveBeenCalledTimes(1);
  });

  it('returns undefined for an unknown id and creates no URL', async () => {
    const { cache, revoke } = setup(3);
    expect(await cache.get('nope')).toBeUndefined();
    expect(cache.peek('nope')).toBeUndefined();
    expect(revoke).not.toHaveBeenCalled();
  });

  it('evicts the least recently used entry beyond capacity and revokes its URL', async () => {
    const { cache, revoke } = setup(2, { a: blob(), b: blob(), c: blob() });
    const a = await cache.get('a');
    await cache.get('b');
    cache.peek('a'); // a is now more recent than b
    await cache.get('c');
    expect(revoke).toHaveBeenCalledTimes(1);
    expect(cache.peek('b')).toBeUndefined();
    expect(cache.peek('a')).toBe(a);
  });

  it('revokes every URL on clear and drops results of loads that were in flight', async () => {
    const { cache, revoke } = setup(5, { a: blob(), b: blob() });
    const urlA = await cache.get('a');
    const inFlight = cache.get('b');
    cache.clear();
    expect(revoke).toHaveBeenCalledWith(urlA);
    expect(await inFlight).toBeUndefined();
    expect(cache.peek('a')).toBeUndefined();
    expect(cache.peek('b')).toBeUndefined();
    expect(revoke).toHaveBeenCalledTimes(1);
  });
});

describe('markdown helpers', () => {
  it('inserts at the cursor and replaces a selection', () => {
    expect(insertAtCursor('abcdef', { start: 3, end: 3 }, 'X')).toEqual({
      value: 'abcXdef',
      caret: 4,
    });
    expect(insertAtCursor('abcdef', { start: 1, end: 4 }, 'XY')).toEqual({
      value: 'aXYef',
      caret: 3,
    });
    expect(insertAtCursor('ab', { start: 99, end: 99 }, 'X').value).toBe('abX');
    expect(mediaMarkdown('id-1')).toBe('![](media:id-1)');
  });

  it('replaces only missing images', () => {
    const src = 'a ![x](media:one) b ![](media:two) c';
    expect(replaceMissingMedia(src, new Set(['two']), '_fehlt_')).toBe(
      'a ![x](media:one) b _fehlt_ c',
    );
    expect(replaceMissingMedia(src, new Set(), '_fehlt_')).toBe(src);
  });
});
