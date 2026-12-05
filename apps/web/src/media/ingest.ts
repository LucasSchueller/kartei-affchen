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
import { logger } from '../errors/logger';

export interface EncodedImage {
  blob: Blob;
  width: number;
  height: number;
}

export interface IngestDeps {
  /** SHA-256 as lowercase hex. */
  digest: (bytes: ArrayBuffer) => Promise<string>;
  encode: (input: Blob, o: { maxEdge: number; quality: number }) => Promise<EncodedImage>;
}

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

async function sha256Hex(bytes: ArrayBuffer): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return Array.from(digest, (b) => b.toString(16).padStart(2, '0')).join('');
}

interface Surface {
  context: OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D;
  toBlob(type: string, quality: number): Promise<Blob>;
}

/** OffscreenCanvas (encoding runs off the main thread), otherwise a canvas element. */
function createSurface(width: number, height: number): Surface {
  if (typeof OffscreenCanvas !== 'undefined') {
    const canvas = new OffscreenCanvas(width, height);
    const context = canvas.getContext('2d');
    if (context) {
      return { context, toBlob: (type, quality) => canvas.convertToBlob({ type, quality }) };
    }
  }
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
        return { blob, width, height };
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
 * Stores an image as media (ADR 0010 section 8): checks type and size, hashes the original
 * bytes to the media id, returns early if it exists, otherwise re-encodes (WebP, at most
 * 2560 px, no EXIF) and stores it. Rejections are `KarteiError('validation')` with
 * `details.reason` of `type`, `size` or `decode`.
 */
export async function ingestImage(
  store: KarteiStore,
  file: Blob & { name?: string },
  deps: IngestDeps = browserIngestDeps(),
): Promise<Media> {
  if (!ACCEPTED_IMAGE_TYPES.includes(file.type.toLowerCase())) throw reject('type');
  if (file.size > MAX_IMAGE_INPUT_BYTES) throw reject('size');

  const original = await file.arrayBuffer();
  if (looksLikeSvg(original)) throw reject('type'); // wrong MIME type, SVG content
  const id = mediaIdFor(await deps.digest(original));
  const existing = await store.media.get(id);
  if (existing) return existing;

  let encoded: EncodedImage;
  try {
    encoded = await deps.encode(file, { maxEdge: MAX_IMAGE_EDGE, quality: IMAGE_QUALITY });
  } catch (e) {
    logger.warn('image decode failed', { err: e, type: file.type });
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
      size: encoded.blob.size,
      ...(file.name ? { originalName: file.name } : {}),
    },
    encoded.blob,
  );
}
