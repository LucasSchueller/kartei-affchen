import { describe, expect, it } from 'vitest';
import {
  encBytes,
  encString,
  encUint,
  encVarint,
  parseMessage,
  pbString,
  ProtobufError,
} from './protobuf.js';

const u8 = (...n: number[]) => Uint8Array.from(n);

describe('protobuf', () => {
  it('parses an empty message', () => {
    expect(parseMessage(new Uint8Array(0))).toEqual([]);
  });

  it('round-trips varints, strings and nested bytes', () => {
    const inner = Uint8Array.from(encString(1, 'zelle.png'));
    const msg = Uint8Array.from([
      ...encUint(1, 300),
      ...encString(2, 'Grüße'),
      ...encBytes(3, inner),
      ...encUint(255, 2 ** 40),
    ]);
    const fields = parseMessage(msg);
    expect(fields.map((f) => f.field)).toEqual([1, 2, 3, 255]);
    expect(fields[0]?.num).toBe(300);
    expect(pbString(fields[1] as never)).toBe('Grüße');
    const nested = parseMessage(fields[2]?.bytes ?? new Uint8Array(0));
    expect(pbString(nested[0] as never)).toBe('zelle.png');
    expect(fields[3]?.num).toBe(2 ** 40);
  });

  it('encodes multi-byte varints', () => {
    expect(encVarint(0)).toEqual([0]);
    expect(encVarint(127)).toEqual([127]);
    expect(encVarint(128)).toEqual([0x80, 1]);
    expect(encVarint(300)).toEqual([0xac, 0x02]);
  });

  it('reads fixed32 and fixed64 fields', () => {
    const fields = parseMessage(u8(0x0d, 1, 0, 0, 0, 0x11, 2, 0, 0, 0, 0, 0, 0, 0));
    expect(fields.map((f) => f.num)).toEqual([1, 2]);
  });

  it('rejects a truncated varint', () => {
    expect(() => parseMessage(u8(0x08, 0x80))).toThrow(ProtobufError);
  });

  it('rejects a truncated length-delimited field', () => {
    expect(() => parseMessage(u8(0x0a, 0x09, 0x41))).toThrow(ProtobufError);
  });

  it('rejects a truncated fixed field', () => {
    expect(() => parseMessage(u8(0x0d, 1, 0))).toThrow(ProtobufError);
  });

  it('rejects an unsupported wire type', () => {
    expect(() => parseMessage(u8(0x0f))).toThrow(ProtobufError);
    expect(() => parseMessage(u8(0x0b))).toThrow(/wire type 3/);
  });

  it('rejects an over-long varint', () => {
    expect(() => parseMessage(u8(0x08, ...new Array<number>(12).fill(0xff), 1))).toThrow(
      ProtobufError,
    );
  });

  it('rejects invalid UTF-8 in strings', () => {
    const [f] = parseMessage(u8(0x0a, 2, 0xff, 0xfe));
    expect(() => pbString(f as never)).toThrow(ProtobufError);
  });
});
