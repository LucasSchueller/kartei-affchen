import {
  ACCEPTED_IMAGE_TYPES,
  KarteiError,
  MAX_IMAGE_EDGE,
  MAX_IMAGE_INPUT_BYTES,
  fitWithin,
  mediaIdFor,
  type KarteiStore,
  type Media,
} from '@kartei/core';
import type { Logger } from '@kartei/log';

/*
 * Worker-safe: this module touches no `document` when `OffscreenCanvas` exists and imports no
 * app singletons (the logger is passed in), so the import worker can use it with its own
 * Dexie connection (ADR 0015 section 6).
 */

export interface EncodedImage {
  blob: Blob;
  /** Size of the stored image. */
  width: number;
  height: number;
  /** Size of the decoded original (EXIF orientation applied), before scaling down. */
  originalWidth: number;
  originalHeight: number;
}

export interface IngestDeps {
  /** SHA-256 as lowercase hex. */
  digest: (bytes: ArrayBuffer) => Promise<string>;
  encode: (input: Blob, o: { maxEdge: number; quality: number }) => Promise<EncodedImage>;
}

/** The part of the logger that ingesting needs; the caller injects it (worker or main thread). */
export type IngestLogger = Pick<Logger, 'warn'>;

/** Quality for WebP and JPEG output (ADR 0010 section 8). */
export const IMAGE_QUALITY = 0.85;

/** Input types that may carry transparency: their fallback is PNG instead of JPEG. */
const TRANSPARENT_TYPES = new Set(['image/png', 'image/gif', 'image/webp', 'image/avif']);

export type IngestFailure = 'type' | 'size' | 'decode';

function reject(reason: IngestFailure, cause?: unknown): KarteiError {
  return new KarteiError('validation', `image rejected: ${reason}`, {
    details: { reason },
    ...(cause === undefined ? {} : { cause }),
  });
}

/**
 * Encodes via `toBlob`: WebP first; if the browser answers with another type (Safari has no
 * WebP encoder), JPEG, or PNG for sources that may be transparent. Checks the result `type`.
 */
export async function encodeWithFallback(
  toBlob: (type: string, quality: number) => Promise<Blob>,
  o: { quality: number; transparent: boolean },
): Promise<Blob> {
  const first = await toBlob('image/webp', o.quality);
  if (first.type === 'image/webp') return first;
  const wanted = o.transparent ? 'image/png' : 'image/jpeg';
  if (first.type === wanted) return first;
  const second = await toBlob(wanted, o.quality);
  if (second.type !== wanted) {
    throw new Error(`encoder returned ${second.type || 'no type'}, expected ${wanted}`);
  }
  return second;
}

/** SHA-256 of `bytes` as lowercase hex (Web Crypto, also in workers). */
export async function sha256Hex(bytes: ArrayBuffer): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return Array.from(digest, (b) => b.toString(16).padStart(2, '0')).join('');
}

interface Surface {
  context: OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D;
  toBlob(type: string, quality: number): Promise<Blob>;
}

/**
 * OffscreenCanvas (the only option in a worker), otherwise a canvas element on the main thread
 * of browsers without a 2d OffscreenCanvas.
 */
function createSurface(width: number, height: number): Surface {
  if (typeof OffscreenCanvas !== 'undefined') {
    const canvas = new OffscreenCanvas(width, height);
    const context = canvas.getContext('2d');
    if (context) {
      return { context, toBlob: (type, quality) => canvas.convertToBlob({ type, quality }) };
    }
  }
  if (typeof document === 'undefined') throw new Error('no 2d OffscreenCanvas in this worker');
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('no 2d canvas available');
  return {
    context,
    toBlob: (type, quality) =>
      new Promise<Blob>((resolve, rej) => {
        canvas.toBlob(
          (blob) => (blob ? resolve(blob) : rej(new Error('canvas.toBlob returned null'))),
          type,
          quality,
        );
      }),
  };
}

/** Browser implementation: decode (EXIF orientation applied), scale down, re-encode (strips EXIF). */
export function browserIngestDeps(): IngestDeps {
  return {
    digest: sha256Hex,
    async encode(input, { maxEdge, quality }) {
      const bitmap = await createImageBitmap(input, { imageOrientation: 'from-image' });
      try {
        const { width, height } = fitWithin(bitmap.width, bitmap.height, maxEdge);
        const surface = createSurface(width, height);
        surface.context.imageSmoothingQuality = 'high';
        surface.context.drawImage(bitmap, 0, 0, width, height);
        const blob = await encodeWithFallback((type, q) => surface.toBlob(type, q), {
          quality,
          transparent: TRANSPARENT_TYPES.has(input.type.toLowerCase()),
        });
        return {
          blob,
          width,
          height,
          originalWidth: bitmap.width,
          originalHeight: bitmap.height,
        };
      } finally {
        bitmap.close();
      }
    },
  };
}

/** True if the first bytes look like SVG or XML (a script risk even with an image MIME type). */
export function looksLikeSvg(bytes: ArrayBuffer): boolean {
  const head = new TextDecoder()
    .decode(bytes.slice(0, 512))
    .replace(/^\uFEFF/, '')
    .trimStart()
    .toLowerCase();
  return head.startsWith('<svg') || head.startsWith('<?xml') || /^<!doctype\s+svg/.test(head);
}

/**
 * First half of {@link ingestImage}: checks type and size and derives the media id from the
 * original bytes, without decoding or storing anything. Rejects like `ingestImage`.
 */
export async function checkImage(
  file: Blob,
  digest: IngestDeps['digest'] = sha256Hex,
): Promise<Media['id']> {
  if (!ACCEPTED_IMAGE_TYPES.includes(file.type.toLowerCase())) throw reject('type');
  if (file.size > MAX_IMAGE_INPUT_BYTES) throw reject('size');

  const original = await file.arrayBuffer();
  if (looksLikeSvg(original)) throw reject('type'); // wrong MIME type, SVG content
  return mediaIdFor(await digest(original));
}

/**
 * Stores an image as media (ADR 0010 section 8): checks type and size, hashes the original
 * bytes to the media id, returns early if it exists, otherwise re-encodes (WebP, at most
 * 2560 px, no EXIF) and stores it with its original pixel size. Rejections are
 * `KarteiError('validation')` with `details.reason` of `type`, `size` or `decode`; decode
 * failures are also logged through `o.log`. Runs in a worker (see top of file).
 */
export async function ingestImage(
  store: Pick<KarteiStore, 'media'>,
  file: Blob & { name?: string },
  deps: IngestDeps = browserIngestDeps(),
  o: { log?: IngestLogger } = {},
): Promise<Media> {
  const id = await checkImage(file, deps.digest);
  const existing = await store.media.get(id);
  if (existing) return existing;
  return encodeAndStoreImage(store, file, id, deps, o);
}

/**
 * Second half of {@link ingestImage} for callers that already checked the file and derived
 * the id from the original bytes (the Anki media resolver): re-encodes and stores, without
 * hashing the original again. `file.type` must be an accepted image type.
 */
export async function encodeAndStoreImage(
  store: Pick<KarteiStore, 'media'>,
  file: Blob & { name?: string },
  id: Media['id'],
  deps: IngestDeps,
  o: { log?: IngestLogger } = {},
): Promise<Media> {
  let encoded: EncodedImage;
  try {
    encoded = await deps.encode(file, { maxEdge: MAX_IMAGE_EDGE, quality: IMAGE_QUALITY });
  } catch (e) {
    o.log?.warn('image decode failed', { err: e, type: file.type });
    throw reject('decode', e);
  }
  const hash = await deps.digest(await encoded.blob.arrayBuffer());
  return store.media.put(
    {
      id,
      mime: encoded.blob.type,
      hash,
      width: encoded.width,
      height: encoded.height,
      originalWidth: encoded.originalWidth,
      originalHeight: encoded.originalHeight,
      size: encoded.blob.size,
      ...(file.name ? { originalName: file.name } : {}),
    },
    encoded.blob,
  );
}
