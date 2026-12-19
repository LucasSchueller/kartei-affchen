import { describe, expect, it } from 'vitest';
import { HlcClock, MAX_DRIFT_MS, formatHlc, hlcFromIso, parseHlc, HlcSchema } from './hlc.js';

const NODE = '0193f2c4-7a1b-7c3e-9d2a-5b6c7d8e9f01';

describe('ADR 0017 section 1: HLC', () => {
  it('formats and parses round trip, node lower-cased', () => {
    const h = formatHlc({ ms: 1766150400000, counter: 3, node: NODE.toUpperCase() });
    expect(h).toBe(`001766150400000-00003-${NODE}`);
    expect(HlcSchema.safeParse(h).success).toBe(true);
    expect(parseHlc(h)).toEqual({ ms: 1766150400000, counter: 3, node: NODE });
    expect(() => parseHlc('nope')).toThrow();
  });

  it('hlcFromIso uses counter 0', () => {
    expect(hlcFromIso('2025-01-01T00:00:00.000Z', NODE)).toBe(`001735689600000-00000-${NODE}`);
  });

  it('tick advances with time and bumps the counter when time stands still or goes back', () => {
    let t = 1000;
    const c = new HlcClock(NODE, () => t);
    const a = c.tick();
    const b = c.tick();
    t = 500;
    const d = c.tick();
    t = 2000;
    const e = c.tick();
    expect(parseHlc(a)).toMatchObject({ ms: 1000, counter: 0 });
    expect(parseHlc(b)).toMatchObject({ ms: 1000, counter: 1 });
    expect(parseHlc(d)).toMatchObject({ ms: 1000, counter: 2 });
    expect(parseHlc(e)).toMatchObject({ ms: 2000, counter: 0 });
    expect([a, b, d, e]).toEqual([a, b, d, e].slice().sort());
  });

  it('counter overflow moves to the next millisecond', () => {
    const c = new HlcClock(NODE, () => 10, formatHlc({ ms: 10, counter: 99999, node: NODE }));
    expect(parseHlc(c.tick())).toMatchObject({ ms: 11, counter: 0 });
  });

  it('receive moves the clock behind everything seen, keeps own node', () => {
    const c = new HlcClock(NODE, () => 1000);
    const other = 'ffffffff-7a1b-7c3e-9d2a-5b6c7d8e9f01';
    c.receive(formatHlc({ ms: 5000, counter: 7, node: other }));
    expect(parseHlc(c.last!)).toEqual({ ms: 5000, counter: 7, node: NODE });
    expect(parseHlc(c.tick())).toMatchObject({ ms: 5000, counter: 8 });
    c.receive(formatHlc({ ms: 4000, counter: 0, node: other }));
    expect(parseHlc(c.last!).ms).toBe(5000);
  });

  it('receive ignores a remote clock more than 24 h ahead', () => {
    const c = new HlcClock(NODE, () => 1000);
    c.receive(formatHlc({ ms: 1000 + MAX_DRIFT_MS + 1, counter: 0, node: NODE }));
    expect(c.last).toBeNull();
    c.receive(formatHlc({ ms: 1000 + MAX_DRIFT_MS, counter: 0, node: NODE }));
    expect(c.last).not.toBeNull();
  });
});
