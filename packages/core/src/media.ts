import { v5 as uuidv5 } from 'uuid';
import type { Id } from './schema/common.js';

/** Fixed namespace for media ids (never change): same file, same id on every device. */
export const MEDIA_NAMESPACE = '6e2f9a4c-1d83-5b70-8c15-a9f3d07e42b6';

/** Longest edge of a stored image in pixels (ADR 0010). */
export const MAX_IMAGE_EDGE = 2560;

/** Larger input files are rejected before decoding. */
export const MAX_IMAGE_INPUT_BYTES = 30 * 1024 * 1024;

/** Accepted raster input types; SVG is never accepted (script risk). */
export const ACCEPTED_IMAGE_TYPES: readonly string[] = [
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
  'image/avif',
  'image/heic',
  'image/heif',
];

/** Media id of a file: UUIDv5 of the SHA-256 (hex, 64 characters) of its original bytes. */
export function mediaIdFor(originalSha256Hex: string): Id {
  if (!/^[0-9a-fA-F]{64}$/.test(originalSha256Hex)) {
    throw new Error('mediaIdFor expects a SHA-256 as 64 hex characters');
  }
  return uuidv5(originalSha256Hex.toLowerCase(), MEDIA_NAMESPACE);
}

/** Scales down to fit `maxEdge` on the longest edge; never upscales; integers >= 1; inputs must be positive integers. */
export function fitWithin(
  width: number,
  height: number,
  maxEdge: number,
): { width: number; height: number } {
  if (![width, height, maxEdge].every((n) => Number.isInteger(n) && n > 0)) {
    throw new Error('fitWithin expects positive integers');
  }
  const scale = Math.min(1, maxEdge / Math.max(width, height));
  const fit = (n: number): number => Math.max(1, Math.min(Math.round(n * scale), Math.round(n)));
  return { width: fit(width), height: fit(height) };
}
