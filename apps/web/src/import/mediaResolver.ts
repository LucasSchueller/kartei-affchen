import {
  ACCEPTED_IMAGE_TYPES,
  MAX_IMAGE_INPUT_BYTES,
  KarteiError,
  isKarteiError,
  mediaIdFor,
  type Id,
  type KarteiStore,
  type Media,
} from '@kartei/core';
import {
  browserIngestDeps,
  encodeAndStoreImage,
  looksLikeSvg,
  type IngestDeps,
  type IngestLogger,
} from '../media/ingest';

/*
 * Media of an Anki collection for the import worker (ADR 0015 section 6, plan M4 F9).
 * Worker-safe like `media/ingest.ts`: no `document`, no app singletons.
 */

/**
 * The part of `AnkiMedia` (`@kartei/anki`) the resolver reads. Kept structural so the web app
 * does not depend on the reader package for this module.
 */
export interface AnkiMediaSource {
  /** Loads one file by its name in the collection; null for unknown names. */
  get(name: string): Uint8Array | null;
}

/** Answer for one media name (ADR 0015 section 6). */
export interface ResolvedMedia {
  mediaId: Id;
  mime: string;
  /** Stored size; images only. */
  width?: number;
  height?: number;
  /** Size of the original before scaling down; images only (pixel occlusion coordinates). */
  originalWidth?: number;
  originalHeight?: number;
}

/** Counts per resolved name, for the import report (numbers only, no names). */
export interface MediaResolverStats {
  /** Stored by this resolver (encoded image or unchanged audio/video). */
  added: number;
  /** Already in the database or stored earlier under another name: nothing encoded. */
  existing: number;
  /** Name not in the collection. */
  missing: number;
  /** SVG by name or content; never stored (script risk). */
  svg: number;
  /** Unknown type, too large or not decodable. */
  rejected: number;
}

export type MediaOutcome = keyof MediaResolverStats;

export interface AnkiMediaResolver {
  /** Resolves a name from a note field; null if missing, SVG or rejected. Cached per name. */
  resolve(name: string): Promise<ResolvedMedia | null>;
  /** Counts so far, one entry per distinct name. */
  stats(): MediaResolverStats;
}

export interface MediaResolverDeps extends IngestDeps {
  /** Pixel size of an image (EXIF orientation applied); decodes but never encodes. */
  measure(input: Blob): Promise<{ width: number; height: number }>;
}

/** Browser and worker implementation: `crypto.subtle`, `createImageBitmap`, `OffscreenCanvas`. */
export function browserMediaResolverDeps(): MediaResolverDeps {
  return {
    ...browserIngestDeps(),
    async measure(input) {
      const bitmap = await createImageBitmap(input, { imageOrientation: 'from-image' });
      try {
        return { width: bitmap.width, height: bitmap.height };
      } finally {
        bitmap.close();
      }
    },
  };
}

/**
 * Audio and video are stored unchanged (ADR 0015 section 6), MIME from the file extension.
 * Anki plays these via `[sound:…]`; playback in the app follows later.
 */
const AV_TYPES: Readonly<Record<string, string>> = {
  mp3: 'audio/mpeg',
  ogg: 'audio/ogg',
  oga: 'audio/ogg',
  opus: 'audio/ogg',
  spx: 'audio/ogg',
  wav: 'audio/wav',
  m4a: 'audio/mp4',
  aac: 'audio/aac',
  flac: 'audio/flac',
  webm: 'video/webm',
  mp4: 'video/mp4',
  m4v: 'video/mp4',
  mov: 'video/quicktime',
};

/** Image extensions, used only when the content has no known signature (then decoding fails). */
const IMAGE_EXT_TYPES: Readonly<Record<string, string>> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  avif: 'image/avif',
  heic: 'image/heic',
  heif: 'image/heif',
};

const HEIF_BRANDS = new Set(['heic', 'heix', 'heim', 'heis', 'hevc', 'hevx', 'mif1', 'msf1']);

function ascii(bytes: Uint8Array, from: number, to: number): string {
  return String.fromCharCode(...bytes.subarray(from, to));
}

/** Image type from the file signature; null if none matches. Anki names can lie. */
export function sniffImageType(bytes: Uint8Array): string | null {
  const b = bytes;
  if (b[0] === 0x89 && ascii(b, 1, 4) === 'PNG') return 'image/png';
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (ascii(b, 0, 4) === 'GIF8') return 'image/gif';
  if (ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 12) === 'WEBP') return 'image/webp';
  if (ascii(b, 4, 8) === 'ftyp') {
    const brand = ascii(b, 8, 12);
    if (brand === 'avif' || brand === 'avis') return 'image/avif';
    if (HEIF_BRANDS.has(brand)) return 'image/heic';
  }
  return null;
}

function extensionOf(name: string): string {
  const base = lastSegment(name);
  const dot = base.lastIndexOf('.');
  return dot < 0 ? '' : base.slice(dot + 1).toLowerCase();
}

/** Media names are keys only, never paths (ADR 0011): keep the last path segment. */
function lastSegment(name: string): string {
  return name.split(/[\\/]/).pop() ?? '';
}

/**
 * Spellings under which a field reference may be stored in the collection: as written,
 * URL-decoded, and in both Unicode normal forms (macOS stores umlauts decomposed).
 */
export function nameCandidates(name: string): string[] {
  const out = [name, urlDecoded(name)];
  for (const n of [...out]) out.push(n.normalize('NFC'), n.normalize('NFD'));
  return [...new Set(out)];
}

/** URL-decoded name; the name as written if it is not valid percent-encoding. */
function urlDecoded(name: string): string {
  try {
    return decodeURIComponent(name);
  } catch {
    return name;
  }
}

function toResolved(m: Media): ResolvedMedia {
  return {
    mediaId: m.id,
    mime: m.mime,
    ...(m.width === undefined ? {} : { width: m.width }),
    ...(m.height === undefined ? {} : { height: m.height }),
    ...(m.originalWidth === undefined ? {} : { originalWidth: m.originalWidth }),
    ...(m.originalHeight === undefined ? {} : { originalHeight: m.originalHeight }),
  };
}

/** A fresh `ArrayBuffer` with exactly the file's bytes (Uint8Array views may share one). */
function ownBuffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.slice().buffer;
}

/**
 * Resolves Anki media names to stored media (ADR 0015 section 6): the SHA-256 of the original
 * bytes gives the id; an id that is already stored (earlier import, or the same file under
 * another name) is answered without encoding. New images are encoded (WebP, else JPEG/PNG,
 * at most 2560 px) one at a time, each `ImageBitmap` closed right away. Audio and video are
 * stored unchanged, SVG is refused. Storage errors propagate; content problems answer null
 * and are counted.
 */
export function createAnkiMediaResolver(
  media: AnkiMediaSource,
  store: Pick<KarteiStore, 'media'>,
  deps: MediaResolverDeps = browserMediaResolverDeps(),
  o: { log?: IngestLogger } = {},
): AnkiMediaResolver {
  const stats: MediaResolverStats = { added: 0, existing: 0, missing: 0, svg: 0, rejected: 0 };
  const byName = new Map<string, Promise<ResolvedMedia | null>>();
  const byId = new Map<Id, Promise<{ media: Media; added: boolean }>>();

  function load(name: string): { name: string; bytes: Uint8Array } | null {
    for (const candidate of nameCandidates(name)) {
      const bytes = media.get(candidate);
      if (bytes) return { name: candidate, bytes };
    }
    return null;
  }

  /** Stores once per id, also when two names with the same bytes resolve concurrently. */
  function storeOnce(
    id: Id,
    create: () => Promise<Media>,
  ): Promise<{ media: Media; added: boolean }> {
    let pending = byId.get(id);
    if (!pending) {
      pending = (async () => {
        const known = await store.media.get(id);
        return known ? { media: known, added: false } : { media: await create(), added: true };
      })();
      byId.set(id, pending);
      // A failed attempt must not poison later lookups of the same id.
      pending.catch(() => byId.delete(id));
      return pending;
    }
    return pending.then((r) => ({ media: r.media, added: false }));
  }

  async function withOriginalSize(m: Media, blob: Blob): Promise<Media> {
    if (!m.mime.startsWith('image/') || m.originalWidth !== undefined) return m;
    // Stored before M4 (editor upload): only decode the original to learn its size.
    let size: { width: number; height: number };
    try {
      size = await deps.measure(blob);
    } catch (e) {
      o.log?.warn('image decode failed', { err: e, type: blob.type });
      throw new KarteiError('validation', 'image rejected: decode', {
        details: { reason: 'decode' },
        cause: e,
      });
    }
    return { ...m, originalWidth: size.width, originalHeight: size.height };
  }

  async function resolveUncached(
    name: string,
  ): Promise<{ outcome: MediaOutcome; result: ResolvedMedia | null }> {
    const file = load(name);
    if (!file) return { outcome: 'missing', result: null };
    const { bytes } = file;
    const ext = extensionOf(file.name);
    const original = ownBuffer(bytes);
    if (ext === 'svg' || looksLikeSvg(original)) return { outcome: 'svg', result: null };
    if (bytes.byteLength > MAX_IMAGE_INPUT_BYTES) {
      o.log?.warn('anki media rejected', { reason: 'size', size: bytes.byteLength });
      return { outcome: 'rejected', result: null };
    }

    const sniffed = sniffImageType(bytes);
    const mime = sniffed ?? IMAGE_EXT_TYPES[ext] ?? AV_TYPES[ext];
    const isImage = mime?.startsWith('image/') === true;
    if (!mime || (isImage && !ACCEPTED_IMAGE_TYPES.includes(mime))) {
      o.log?.warn('anki media rejected', { reason: 'type' });
      return { outcome: 'rejected', result: null };
    }

    const sha = await deps.digest(original);
    const id = mediaIdFor(sha);
    const originalName = lastSegment(file.name);
    const blob = new Blob([original], { type: mime });

    try {
      const { media: stored, added } = await storeOnce(id, () =>
        isImage
          ? encodeAndStoreImage(store, Object.assign(blob, { name: originalName }), id, deps, o)
          : store.media.put({ id, mime, hash: sha, size: bytes.byteLength, originalName }, blob),
      );
      const complete = isImage ? await withOriginalSize(stored, blob) : stored;
      return { outcome: added ? 'added' : 'existing', result: toResolved(complete) };
    } catch (e) {
      if (isKarteiError(e) && e.code === 'validation') {
        // Decode failures are logged where they happen; anything else is logged here.
        if (e.details?.['reason'] !== 'decode') {
          o.log?.warn('anki media rejected', { err: e, reason: 'store' });
        }
        return { outcome: 'rejected', result: null };
      }
      throw e;
    }
  }

  return {
    resolve(name) {
      let pending = byName.get(name);
      if (!pending) {
        pending = resolveUncached(name).then(({ outcome, result }) => {
          stats[outcome] += 1;
          return result;
        });
        byName.set(name, pending);
        pending.catch(() => byName.delete(name));
      }
      return pending;
    },
    stats: () => ({ ...stats }),
  };
}
