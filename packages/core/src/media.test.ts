import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  ACCEPTED_IMAGE_TYPES,
  MAX_IMAGE_EDGE,
  MAX_IMAGE_INPUT_BYTES,
  MediaSchema,
  fitWithin,
  mediaIdFor,
  newId,
} from './index.js';

const hex = (c: string): string => c.repeat(64);

describe('mediaIdFor', () => {
  it('is deterministic, case-insensitive and differs per hash', () => {
    expect(mediaIdFor(hex('a'))).toBe(mediaIdFor(hex('a')));
    expect(mediaIdFor(hex('a'))).toBe(mediaIdFor(hex('A')));
    expect(mediaIdFor(hex('a'))).not.toBe(mediaIdFor(hex('b')));
    expect(mediaIdFor(hex('a'))).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-/);
  });

  it('rejects non-hex input and wrong length', () => {
    for (const bad of ['', 'abc', hex('g'), hex('a') + 'a', hex('a').slice(1), ` ${hex('a')}`]) {
      expect(() => mediaIdFor(bad)).toThrow();
    }
  });
});

describe('constants', () => {
  it('has the documented limits and never accepts svg', () => {
    expect(MAX_IMAGE_EDGE).toBe(2560);
    expect(MAX_IMAGE_INPUT_BYTES).toBe(30 * 1024 * 1024);
    expect(ACCEPTED_IMAGE_TYPES).toEqual(
      expect.arrayContaining([
        'image/png',
        'image/jpeg',
        'image/webp',
        'image/gif',
        'image/avif',
        'image/heic',
        'image/heif',
      ]),
    );
    expect(ACCEPTED_IMAGE_TYPES.some((t) => t.includes('svg'))).toBe(false);
  });
});

describe('fitWithin', () => {
  it('never upscales and keeps small images', () => {
    expect(fitWithin(100, 50, 2560)).toEqual({ width: 100, height: 50 });
    expect(fitWithin(5120, 2560, 2560)).toEqual({ width: 2560, height: 1280 });
    expect(fitWithin(1, 10000, 2560)).toEqual({ width: 1, height: 2560 });
  });

  it('rejects invalid sizes', () => {
    expect(() => fitWithin(0, 10, 100)).toThrow();
    expect(() => fitWithin(10, Number.NaN, 100)).toThrow();
    expect(() => fitWithin(10, 10, 0)).toThrow();
    expect(() => fitWithin(10.5, 10, 100)).toThrow();
    expect(() => fitWithin(10, 10, 99.5)).toThrow();
    expect(() => fitWithin(Infinity, 10, 100)).toThrow();
  });

  it('property: non-integer or non-positive inputs are rejected', () => {
    const bad = fc.oneof(
      fc.double({ min: 0.01, max: 1e5, noInteger: true }),
      fc.integer({ min: -1000, max: 0 }),
    );
    fc.assert(
      fc.property(bad, fc.integer({ min: 1, max: 5000 }), (x, ok) => {
        expect(() => fitWithin(x, ok, ok)).toThrow();
        expect(() => fitWithin(ok, x, ok)).toThrow();
        expect(() => fitWithin(ok, ok, x)).toThrow();
      }),
    );
  });

  it('property: never larger, longest edge within max, aspect ratio up to rounding', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 20000 }),
        fc.integer({ min: 1, max: 20000 }),
        fc.integer({ min: 1, max: 5000 }),
        (w, h, max) => {
          const r = fitWithin(w, h, max);
          expect(Number.isInteger(r.width) && Number.isInteger(r.height)).toBe(true);
          expect(r.width).toBeGreaterThanOrEqual(1);
          expect(r.height).toBeGreaterThanOrEqual(1);
          expect(r.width).toBeLessThanOrEqual(w);
          expect(r.height).toBeLessThanOrEqual(h);
          expect(Math.max(r.width, r.height)).toBeLessThanOrEqual(max);
          // each edge is the exact scaled edge, rounded (or clamped to 1)
          const scale = Math.min(1, max / Math.max(w, h));
          expect(Math.abs(r.width - w * scale)).toBeLessThanOrEqual(
            0.5 + 1e-9 + (r.width === 1 ? 1 : 0),
          );
          expect(Math.abs(r.height - h * scale)).toBeLessThanOrEqual(
            0.5 + 1e-9 + (r.height === 1 ? 1 : 0),
          );
        },
      ),
    );
  });
});

describe('schema additions are optional', () => {
  const ts = {
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    deletedAt: null,
  };

  it('parses media without and with the new fields', () => {
    const base = { id: newId(), mime: 'image/png', hash: 'abc', ...ts };
    expect(MediaSchema.safeParse(base).success).toBe(true);
    expect(MediaSchema.safeParse({ ...base, size: 12, originalName: 'x.png' }).success).toBe(true);
    expect(MediaSchema.safeParse({ ...base, size: -1 }).success).toBe(false);
    expect(MediaSchema.safeParse({ ...base, size: 1.5 }).success).toBe(false);
  });
});
