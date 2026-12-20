import { inflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { makePng } from './png.js';

/** Independent decode: walks the chunks, checks every CRC and returns the raw scanlines. */
function decode(png: Uint8Array) {
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
  expect(Array.from(png.subarray(0, 8))).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  let pos = 8;
  let width = 0;
  let height = 0;
  const idat: Uint8Array[] = [];
  const types: string[] = [];
  while (pos < png.length) {
    const len = view.getUint32(pos);
    const type = String.fromCharCode(...png.subarray(pos + 4, pos + 8));
    types.push(type);
    if (type === 'IHDR') {
      width = view.getUint32(pos + 8);
      height = view.getUint32(pos + 12);
    }
    if (type === 'IDAT') idat.push(png.subarray(pos + 8, pos + 8 + len));
    // CRC check with a bitwise reference implementation
    let c = 0xffffffff;
    for (const b of png.subarray(pos + 4, pos + 8 + len)) {
      c ^= b;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    expect(view.getUint32(pos + 8 + len)).toBe((c ^ 0xffffffff) >>> 0);
    pos += 12 + len;
  }
  const raw = inflateSync(Buffer.concat(idat));
  return { width, height, types, raw };
}

describe('makePng', () => {
  it('produces a decodable image of the requested size', () => {
    const { width, height, types, raw } = decode(makePng(8, 6));
    expect([width, height]).toEqual([8, 6]);
    expect(types).toEqual(['IHDR', 'IDAT', 'IEND']);
    expect(raw.length).toBe(6 * (1 + 8 * 3));
    for (let y = 0; y < 6; y++) expect(raw[y * 25]).toBe(0);
  });

  it('is deterministic and varies with the tint', () => {
    expect(makePng(4, 4)).toEqual(makePng(4, 4));
    expect(makePng(4, 4, [1, 2, 3])).not.toEqual(makePng(4, 4));
  });

  it('rejects invalid sizes', () => {
    expect(() => makePng(0, 4)).toThrow(RangeError);
    expect(() => makePng(2.5, 4)).toThrow(RangeError);
  });
});
