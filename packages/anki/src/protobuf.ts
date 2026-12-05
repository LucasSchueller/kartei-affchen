/**
 * Minimal protobuf wire-format helpers. Anki only uses a handful of tiny
 * messages (media list, notetype config, package meta), so a full protobuf
 * runtime would be dead weight in the worker bundle (ADR 0011).
 */

/** Thrown for malformed protobuf input (truncated data, bad wire type, invalid UTF-8). */
export class ProtobufError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = 'ProtobufError';
  }
}

export interface PbField {
  field: number;
  wire: number;
  /** Varint value (wire 0) or fixed value (wire 1/5). Undefined for length-delimited. */
  num?: number;
  /** Payload of length-delimited fields (wire 2). */
  bytes?: Uint8Array;
}

function readVarint(buf: Uint8Array, start: number): { value: number; next: number } {
  let result = 0;
  let mul = 1;
  let pos = start;
  for (;;) {
    const b = buf[pos++];
    if (b === undefined) throw new ProtobufError('truncated varint');
    result += (b & 0x7f) * mul;
    if ((b & 0x80) === 0) break;
    mul *= 128;
    if (mul > 2 ** 70) throw new ProtobufError('varint too long');
  }
  return { value: result, next: pos };
}

/** Parses all top-level fields of a message. Throws on malformed input. */
export function parseMessage(buf: Uint8Array): PbField[] {
  const out: PbField[] = [];
  let pos = 0;
  while (pos < buf.length) {
    const tag = readVarint(buf, pos);
    pos = tag.next;
    const field = Math.floor(tag.value / 8);
    const wire = tag.value % 8;
    if (wire === 0) {
      const v = readVarint(buf, pos);
      pos = v.next;
      out.push({ field, wire, num: v.value });
    } else if (wire === 2) {
      const len = readVarint(buf, pos);
      pos = len.next;
      if (pos + len.value > buf.length) throw new ProtobufError('truncated field');
      out.push({ field, wire, bytes: buf.subarray(pos, pos + len.value) });
      pos += len.value;
    } else if (wire === 1 || wire === 5) {
      const size = wire === 1 ? 8 : 4;
      if (pos + size > buf.length) throw new ProtobufError('truncated fixed field');
      let n = 0;
      for (let i = size - 1; i >= 0; i--) n = n * 256 + (buf[pos + i] ?? 0);
      pos += size;
      out.push({ field, wire, num: n });
    } else {
      throw new ProtobufError(`unsupported wire type ${wire}`);
    }
  }
  return out;
}

const utf8 = new TextDecoder('utf-8', { fatal: true });
const utf8enc = new TextEncoder();

export function pbString(f: PbField): string {
  if (!f.bytes) return '';
  try {
    return utf8.decode(f.bytes);
  } catch (cause) {
    throw new ProtobufError('invalid UTF-8 in string field', { cause });
  }
}

// --- encoding (used by the fixture generator) ---

export function encVarint(value: number): number[] {
  const out: number[] = [];
  let v = value;
  while (v >= 128) {
    out.push((v % 128) | 0x80);
    v = Math.floor(v / 128);
  }
  out.push(v);
  return out;
}

export function encUint(field: number, value: number): number[] {
  return [...encVarint(field * 8), ...encVarint(value)];
}

export function encBytes(field: number, bytes: Uint8Array): number[] {
  return [...encVarint(field * 8 + 2), ...encVarint(bytes.length), ...bytes];
}

export function encString(field: number, value: string): number[] {
  return encBytes(field, utf8enc.encode(value));
}
