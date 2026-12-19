import { MAX_IMAGE_EDGE, isKarteiError, type KarteiStore } from '@kartei/core';
import { createMemoryStore } from '@kartei/core/testing';
import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { encodeWithFallback, ingestImage, type IngestDeps } from './ingest';

function fakeDeps(
  mime = 'image/webp',
): IngestDeps & { encode: ReturnType<typeof vi.fn>; digest: ReturnType<typeof vi.fn> } {
  return {
    digest: vi.fn((bytes: ArrayBuffer) =>
      Promise.resolve(createHash('sha256').update(new Uint8Array(bytes)).digest('hex')),
    ),
    encode: vi.fn(() =>
      Promise.resolve({
        blob: new Blob(['encoded-bytes'], { type: mime }),
        width: 40,
        height: 20,
        originalWidth: 80,
        originalHeight: 40,
      }),
    ),
  };
}

function file(content: string, type = 'image/png', name = 'bild.png'): Blob & { name: string } {
  return Object.assign(new Blob([content], { type }), { name });
}

async function reasonOf(p: Promise<unknown>): Promise<unknown> {
  try {
    await p;
  } catch (e) {
    return isKarteiError(e) && e.code === 'validation' ? e.details?.['reason'] : e;
  }
  return 'resolved';
}

describe('ingestImage', () => {
  it('stores the same file twice under one id and encodes only once', async () => {
    const store: KarteiStore = createMemoryStore();
    const deps = fakeDeps();
    const a = await ingestImage(store, file('same'), deps);
    const b = await ingestImage(store, file('same'), deps);
    expect(b.id).toBe(a.id);
    expect(deps.encode).toHaveBeenCalledTimes(1);
    expect(await store.media.list()).toHaveLength(1);
  });

  it('derives the id from the original and the hash from the stored bytes', async () => {
    const store = createMemoryStore();
    const deps = fakeDeps();
    const media = await ingestImage(store, file('original'), deps);
    const sha = (s: string): string => createHash('sha256').update(s).digest('hex');
    expect(media.hash).toBe(sha('encoded-bytes'));
    expect(media).toMatchObject({
      mime: 'image/webp',
      width: 40,
      height: 20,
      size: 13,
      originalName: 'bild.png',
    });
    expect(deps.encode).toHaveBeenCalledWith(expect.anything(), {
      maxEdge: MAX_IMAGE_EDGE,
      quality: 0.85,
    });
    const other = await ingestImage(store, file('different'), deps);
    expect(other.id).not.toBe(media.id);
  });

  it('rejects SVG and unknown types before reading the file', async () => {
    const store = createMemoryStore();
    const deps = fakeDeps();
    expect(await reasonOf(ingestImage(store, file('<svg/>', 'image/svg+xml'), deps))).toBe('type');
    expect(await reasonOf(ingestImage(store, file('x', 'application/pdf'), deps))).toBe('type');
    expect(await reasonOf(ingestImage(store, file('x', ''), deps))).toBe('type');
    expect(deps.digest).not.toHaveBeenCalled();
  });

  it('rejects SVG content that claims an image MIME type', async () => {
    const store = createMemoryStore();
    const deps = fakeDeps();
    for (const text of [
      '<svg xmlns="x"/>',
      '  \n<?xml version="1.0"?><svg/>',
      '<!DOCTYPE svg><svg/>',
    ]) {
      expect(await reasonOf(ingestImage(store, file(text, 'image/png'), deps))).toBe('type');
    }
    expect(deps.encode).not.toHaveBeenCalled();
  });

  it('rejects files over 30 MB', async () => {
    const store = createMemoryStore();
    const deps = fakeDeps();
    const big = { type: 'image/jpeg', size: 30 * 1024 * 1024 + 1 } as Blob;
    expect(await reasonOf(ingestImage(store, big, deps))).toBe('size');
    expect(deps.digest).not.toHaveBeenCalled();
  });

  it('reports undecodable images as decode and stores nothing', async () => {
    const store = createMemoryStore();
    const deps = fakeDeps();
    deps.encode.mockRejectedValueOnce(new Error('boom'));
    expect(await reasonOf(ingestImage(store, file('broken'), deps))).toBe('decode');
    expect(await store.media.list()).toHaveLength(0);
  });

  it('stores the mime of the fallback encoder result', async () => {
    const store = createMemoryStore();
    const media = await ingestImage(store, file('png-source'), fakeDeps('image/png'));
    expect(media.mime).toBe('image/png');
  });
});

describe('encodeWithFallback', () => {
  const blobOf = (type: string): Blob => new Blob(['x'], { type });

  it('keeps WebP when the browser can encode it', async () => {
    const toBlob = vi.fn((type: string) => Promise.resolve(blobOf(type)));
    const out = await encodeWithFallback(toBlob, { quality: 0.85, transparent: false });
    expect(out.type).toBe('image/webp');
    expect(toBlob).toHaveBeenCalledTimes(1);
  });

  it('falls back to JPEG when the result type is not WebP', async () => {
    const toBlob = vi.fn((type: string) =>
      Promise.resolve(blobOf(type === 'image/jpeg' ? 'image/jpeg' : 'image/png')),
    );
    const out = await encodeWithFallback(toBlob, { quality: 0.85, transparent: false });
    expect(out.type).toBe('image/jpeg');
    expect(toBlob).toHaveBeenLastCalledWith('image/jpeg', 0.85);
  });

  it('uses the PNG answer directly for transparent sources', async () => {
    const toBlob = vi.fn(() => Promise.resolve(blobOf('image/png')));
    const out = await encodeWithFallback(toBlob, { quality: 0.85, transparent: true });
    expect(out.type).toBe('image/png');
    expect(toBlob).toHaveBeenCalledTimes(1);
  });

  it('fails if no wanted type comes back', async () => {
    const toBlob = vi.fn(() => Promise.resolve(blobOf('')));
    await expect(
      encodeWithFallback(toBlob, { quality: 0.85, transparent: false }),
    ).rejects.toThrow();
  });
});
