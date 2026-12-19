import { z } from 'zod';

/** Hybrid logical clock string, ADR 0017 section 1. */
export const HlcSchema = z.string().regex(/^\d{15}-\d{5}-[0-9a-f-]{36}$/);
export type Hlc = string;

/** Parsed HLC components. */
export interface HlcParts {
  ms: number;
  counter: number;
  node: string;
}

/** Maximum accepted clock drift into the future (24 h). */
export const MAX_DRIFT_MS = 24 * 60 * 60 * 1000;
const MAX_COUNTER = 99999;

/** Formats parts as a string that sorts like (ms, counter, node). */
export function formatHlc(p: HlcParts): Hlc {
  return `${String(p.ms).padStart(15, '0')}-${String(p.counter).padStart(5, '0')}-${p.node.toLowerCase()}`;
}

/** Parses an HLC string; throws on invalid format. */
export function parseHlc(h: Hlc): HlcParts {
  if (!HlcSchema.safeParse(h).success) throw new Error(`Invalid HLC: ${h}`);
  return { ms: Number(h.slice(0, 15)), counter: Number(h.slice(16, 21)), node: h.slice(22) };
}

/** HLC for legacy data: time from an ISO date, counter 0. */
export function hlcFromIso(iso: string, node: string): Hlc {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms) || ms < 0) throw new Error(`Invalid ISO date: ${iso}`);
  return formatHlc({ ms, counter: 0, node });
}

/** Monotonic hybrid logical clock of one device. */
export class HlcClock {
  private lastParts: { ms: number; counter: number } | null;

  /**
   * @param node device id
   * @param now physical time in ms (already offset corrected)
   * @param last last persisted HLC, if any
   */
  constructor(
    private readonly node: string,
    private readonly now: () => number,
    last?: Hlc | null,
  ) {
    if (last) {
      const p = parseHlc(last);
      this.lastParts = { ms: p.ms, counter: p.counter };
    } else this.lastParts = null;
  }

  /** Local event: returns a new HLC strictly greater than everything seen. */
  tick(): Hlc {
    const p = Math.floor(this.now());
    const l = this.lastParts;
    let next: { ms: number; counter: number };
    if (!l || p > l.ms) next = { ms: p, counter: 0 };
    else if (l.counter >= MAX_COUNTER) next = { ms: l.ms + 1, counter: 0 };
    else next = { ms: l.ms, counter: l.counter + 1 };
    this.lastParts = next;
    return formatHlc({ ...next, node: this.node });
  }

  /** Observes a remote HLC; ignored for the clock if too far in the future. */
  receive(remote: Hlc): void {
    const r = parseHlc(remote);
    if (r.ms - this.now() > MAX_DRIFT_MS) return;
    const l = this.lastParts;
    if (!l || r.ms > l.ms || (r.ms === l.ms && r.counter > l.counter)) {
      this.lastParts = { ms: r.ms, counter: r.counter };
    }
  }

  /** Last HLC issued or observed, or null. */
  get last(): Hlc | null {
    return this.lastParts ? formatHlc({ ...this.lastParts, node: this.node }) : null;
  }
}
