import { describe, expect, it } from 'vitest';
import { matchesMagic } from './magic.js';

// ADR 0018 section 2, PATCH 4: magic byte check against the declared type.
const bytes = (...v: Array<number | string>): Uint8Array =>
  Uint8Array.from(
    v.flatMap((x) => (typeof x === 'string' ? [...x].map((c) => c.charCodeAt(0)) : [x])),
  );
const pad = (b: Uint8Array): Uint8Array =>
  Uint8Array.from([...b, ...new Array<number>(12).fill(0)]);

describe('matchesMagic', () => {
  it('accepts the signatures of the accepted raster types', () => {
    expect(matchesMagic(pad(bytes(0x89, 'PNG', 0x0d, 0x0a, 0x1a, 0x0a)), 'image/png')).toBe(true);
    expect(matchesMagic(pad(bytes(0xff, 0xd8, 0xff, 0xe0)), 'image/jpeg')).toBe(true);
    expect(matchesMagic(pad(bytes('GIF89a')), 'image/gif')).toBe(true);
    expect(matchesMagic(bytes('RIFF', 1, 2, 3, 4, 'WEBP'), 'image/webp')).toBe(true);
    expect(matchesMagic(bytes(0, 0, 0, 24, 'ftypavif'), 'image/avif')).toBe(true);
    expect(matchesMagic(bytes(0, 0, 0, 24, 'ftypheic'), 'image/heic')).toBe(true);
  });

  it('rejects a mismatch, other brands, truncated input and unknown or SVG types', () => {
    expect(matchesMagic(pad(bytes(0xff, 0xd8, 0xff)), 'image/png')).toBe(false);
    expect(matchesMagic(bytes(0, 0, 0, 24, 'ftypheic'), 'image/avif')).toBe(false);
    expect(matchesMagic(bytes(0x89, 'PNG'), 'image/png')).toBe(false);
    expect(matchesMagic(pad(bytes('<svg ')), 'image/svg+xml')).toBe(false);
  });
});
