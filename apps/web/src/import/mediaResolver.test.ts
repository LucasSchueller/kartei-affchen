import { createMemoryStore } from '@kartei/core/testing';
import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import {
  createAnkiMediaResolver,
  type AnkiMediaSource,
  type MediaResolverDeps,
} from './mediaResolver';

// Plan M4 F9, ADR 0015 section 6. Only the signature matters: the encoder is injected.
const PNG_HEAD = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const png = (marker: number): Uint8Array => new Uint8Array([...PNG_HEAD, marker, 1, 2, 3]);
const text = (s: string): Uint8Array => new TextEncoder().encode(s);

function collection(files: Record<string, Uint8Array>): AnkiMediaSource & {
  get: ReturnType<typeof vi.fn>;
} {
  return { get: vi.fn((name: string) => files[name] ?? null) };
}

function fakeDeps() {
  const deps = {
    digest: vi.fn((bytes: ArrayBuffer) =>
      Promise.resolve(createHash('sha256').update(new Uint8Array(bytes)).digest('hex')),
    ),
    encode: vi.fn((input: Blob) =>
      Promise.resolve({
        blob: new Blob([`webp-of-${input.type}`], { type: 'image/webp' }),
        width: 2560,
        height: 1280,
        originalWidth: 4000,
        originalHeight: 2000,
      }),
    ),
    measure: vi.fn(() => Promise.resolve({ width: 640, height: 480 })),
  };
  return deps satisfies MediaResolverDeps;
}

describe('createAnkiMediaResolver', () => {
  it('stores the same image under two names once and encodes nothing on a second import', async () => {
    // ADR 0015 section 6: same file under two names → one id; a second import encodes nothing.
    const store = createMemoryStore();
    const media = collection({ 'zelle.png': png(1), 'zelle-kopie.png': png(1) });
    const deps = fakeDeps();

    const first = createAnkiMediaResolver(media, store, deps);
    const a = await first.resolve('zelle.png');
    const b = await first.resolve('zelle-kopie.png');
    expect(a).not.toBeNull();
    expect(b?.mediaId).toBe(a?.mediaId);
    expect(deps.encode).toHaveBeenCalledTimes(1);
    expect(first.stats()).toMatchObject({ added: 1, existing: 1 });
    expect(await store.media.list()).toHaveLength(1);

    const second = createAnkiMediaResolver(media, store, deps);
    expect(await second.resolve('zelle.png')).toEqual(a);
    expect(await second.resolve('zelle-kopie.png')).toEqual(a);
    expect(deps.encode).toHaveBeenCalledTimes(1);
    expect(deps.measure).not.toHaveBeenCalled();
    expect(second.stats()).toMatchObject({ added: 0, existing: 2 });
  });

  it('encodes two names with the same bytes once even when resolved concurrently', async () => {
    // The import worker resolves the media of a block of notes in parallel.
    const store = createMemoryStore();
    const deps = fakeDeps();
    const resolver = createAnkiMediaResolver(
      collection({ 'a.png': png(7), 'b.png': png(7) }),
      store,
      deps,
    );
    const [a, b] = await Promise.all([resolver.resolve('a.png'), resolver.resolve('b.png')]);
    expect(a?.mediaId).toBe(b?.mediaId);
    expect(deps.encode).toHaveBeenCalledTimes(1);
    expect(resolver.stats()).toMatchObject({ added: 1, existing: 1 });
  });

  it('returns stored and original size, which pixel occlusion coordinates need', async () => {
    // ADR 0015 section 5: pixel coordinates are divided by the original size.
    const store = createMemoryStore();
    const resolver = createAnkiMediaResolver(
      collection({ 'gross.png': png(2) }),
      store,
      fakeDeps(),
    );
    const resolved = await resolver.resolve('gross.png');
    expect(resolved).toMatchObject({
      mime: 'image/webp',
      width: 2560,
      height: 1280,
      originalWidth: 4000,
      originalHeight: 2000,
    });
    const stored = await store.media.get(resolved?.mediaId ?? '');
    expect(stored).toMatchObject({ originalWidth: 4000, originalHeight: 2000 });
  });

  it('measures an image stored before M4 without encoding it again', async () => {
    // Editor uploads from M3 have no original size; the importer still needs it.
    const store = createMemoryStore();
    const bytes = png(3);
    const sha = createHash('sha256').update(bytes).digest('hex');
    const deps = fakeDeps();
    const { mediaIdFor } = await import('@kartei/core');
    await store.media.put(
      { id: mediaIdFor(sha), mime: 'image/webp', hash: 'h', width: 640, height: 480 },
      new Blob(['old'], { type: 'image/webp' }),
    );
    const resolved = await createAnkiMediaResolver(
      collection({ 'x.png': bytes }),
      store,
      deps,
    ).resolve('x.png');
    expect(resolved).toMatchObject({ originalWidth: 640, originalHeight: 480 });
    expect(deps.encode).not.toHaveBeenCalled();
    expect(deps.measure).toHaveBeenCalledTimes(1);
  });

  it('counts an old image that no longer decodes as rejected instead of aborting', async () => {
    // A broken record from M3 must not stop the whole import.
    const store = createMemoryStore();
    const bytes = png(9);
    const { mediaIdFor } = await import('@kartei/core');
    await store.media.put(
      {
        id: mediaIdFor(createHash('sha256').update(bytes).digest('hex')),
        mime: 'image/webp',
        hash: 'h',
      },
      new Blob(['kaputt'], { type: 'image/webp' }),
    );
    const deps = fakeDeps();
    deps.measure.mockRejectedValueOnce(new Error('decode failed'));
    const resolver = createAnkiMediaResolver(collection({ 'alt.png': bytes }), store, deps);
    expect(await resolver.resolve('alt.png')).toBeNull();
    expect(resolver.stats()).toMatchObject({ rejected: 1 });
  });

  it('finds names written URL-encoded or in another Unicode normal form', async () => {
    // Fields reference `mitose%20bild.png`; macOS collections store umlauts decomposed (NFD).
    const store = createMemoryStore();
    const resolver = createAnkiMediaResolver(
      collection({ 'mitose bild.png': png(4), ['gefäß.png'.normalize('NFD')]: png(5) }),
      store,
      fakeDeps(),
    );
    expect(await resolver.resolve('mitose%20bild.png')).not.toBeNull();
    expect(await resolver.resolve('gefäß.png'.normalize('NFC'))).not.toBeNull();
    expect(resolver.stats()).toMatchObject({ added: 2, missing: 0 });
  });

  it('stores audio unchanged and keeps only the last path segment as original name', async () => {
    // ADR 0015 section 6: `[sound:]` files are kept as they are; names are never paths.
    const store = createMemoryStore();
    const deps = fakeDeps();
    const sound = text('ID3-fake-audio');
    const resolved = await createAnkiMediaResolver(
      collection({ '../aussprache.mp3': sound }),
      store,
      deps,
    ).resolve('../aussprache.mp3');
    expect(resolved?.mime).toBe('audio/mpeg');
    expect(deps.encode).not.toHaveBeenCalled();
    const meta = await store.media.get(resolved?.mediaId ?? '');
    expect(meta).toMatchObject({
      originalName: 'aussprache.mp3',
      size: sound.byteLength,
      hash: createHash('sha256').update(sound).digest('hex'),
    });
    const blob = await store.media.getBlob(resolved?.mediaId ?? '');
    expect(Array.from(new Uint8Array(await (blob as Blob).arrayBuffer()))).toEqual(
      Array.from(sound),
    );
  });

  it('refuses SVG by name and by content, and counts missing and unknown files', async () => {
    // ADR 0010: SVG is never stored; the report counts each case.
    const store = createMemoryStore();
    const deps = fakeDeps();
    const resolver = createAnkiMediaResolver(
      collection({
        'maske.svg': text('<svg/>'),
        'getarnt.png': text('<?xml version="1.0"?><svg/>'),
        'liste.pdf': text('%PDF-1.4'),
      }),
      store,
      deps,
    );
    for (const name of ['maske.svg', 'getarnt.png', 'liste.pdf', 'fehlt.png']) {
      expect(await resolver.resolve(name)).toBeNull();
    }
    expect(resolver.stats()).toEqual({ added: 0, existing: 0, missing: 1, svg: 2, rejected: 1 });
    expect(deps.encode).not.toHaveBeenCalled();
    expect(await store.media.list()).toEqual([]);
  });

  it('takes the type from the bytes when the name lies, and survives an undecodable image', async () => {
    // Anki keeps whatever name a paste got; a broken image must not stop the import.
    const store = createMemoryStore();
    const deps = fakeDeps();
    deps.encode.mockRejectedValueOnce(new Error('decode failed'));
    const warn = vi.fn();
    const resolver = createAnkiMediaResolver(
      collection({ 'kaputt.jpg': png(6), 'foto.jpg': png(8) }),
      store,
      deps,
      { log: { warn } },
    );
    expect(await resolver.resolve('kaputt.jpg')).toBeNull();
    expect(warn).toHaveBeenCalledWith('image decode failed', expect.anything());
    expect(await resolver.resolve('foto.jpg')).not.toBeNull();
    expect(deps.encode.mock.calls.map(([input]) => input.type)).toEqual(['image/png', 'image/png']);
    expect(resolver.stats()).toMatchObject({ added: 1, rejected: 1 });
  });
});
