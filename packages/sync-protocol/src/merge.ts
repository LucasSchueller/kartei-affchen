import { canonicalJson } from './canonical.js';
import { HlcSchema, type Hlc } from './hlc.js';
import { type Path } from './fields.js';
import { z } from 'zod';

/** Value of one field with its clock; `del` marks a removed field. */
export const FieldValueSchema = z.object({
  h: HlcSchema,
  v: z.unknown().optional(),
  del: z.literal(true).optional(),
});
export type FieldValue = z.infer<typeof FieldValueSchema>;
export type FieldMap = Record<Path, FieldValue>;

/** Compares two HLC strings. */
export function compareHlc(a: Hlc, b: Hlc): -1 | 0 | 1 {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** Winner of two field values: larger HLC; ties: delete first, then canonical JSON. */
export function mergeFieldValue(a: FieldValue, b: FieldValue): FieldValue {
  const c = compareHlc(a.h, b.h);
  if (c !== 0) return c > 0 ? a : b;
  if (Boolean(a.del) !== Boolean(b.del)) return a.del ? a : b;
  return canonicalJson(a.v) >= canonicalJson(b.v) ? a : b;
}

function sameValue(a: FieldValue, b: FieldValue): boolean {
  return (
    a.h === b.h && Boolean(a.del) === Boolean(b.del) && canonicalJson(a.v) === canonicalJson(b.v)
  );
}

function mergeOne(path: Path, a: FieldValue, b: FieldValue): FieldValue {
  if (path !== 'updatedAt') return mergeFieldValue(a, b);
  // updatedAt is the maximum (ISO strings), not clock based (ADR 0017 section 4).
  // Non-string values (corrupt data) fall back to the normal rule.
  const as = typeof a.v === 'string' && !a.del;
  const bs = typeof b.v === 'string' && !b.del;
  if (!as && !bs) return mergeFieldValue(a, b);
  const winner = as && bs ? ((a.v as string) >= (b.v as string) ? a : b) : as ? a : b;
  const h = a.h >= b.h ? a.h : b.h;
  return winner.h === h ? winner : { ...winner, h };
}

/**
 * Merges remote field values into local ones. Commutative, associative and
 * idempotent. `changed` lists paths where the result differs from `local`.
 */
export function mergeFields(
  local: FieldMap | undefined,
  remote: FieldMap,
): { merged: FieldMap; changed: Path[] } {
  const merged: FieldMap = { ...(local ?? {}) };
  const changed: Path[] = [];
  for (const [path, rv] of Object.entries(remote)) {
    const lv = merged[path];
    if (!lv) {
      merged[path] = rv;
      changed.push(path);
      continue;
    }
    const m = mergeOne(path, lv, rv);
    if (!sameValue(m, lv)) {
      merged[path] = m;
      changed.push(path);
    }
  }
  return { merged, changed: changed.sort() };
}

/** Record (path -> value) from a field map, skipping removed fields. */
export function fieldMapValues(fm: FieldMap): Record<Path, unknown> {
  const out: Record<Path, unknown> = {};
  for (const [p, f] of Object.entries(fm)) if (!f.del && f.v !== undefined) out[p] = f.v;
  return out;
}
