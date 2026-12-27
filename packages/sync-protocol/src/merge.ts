import { canonicalJson } from './canonical.js';
import { HlcSchema, type Hlc } from './hlc.js';
import { setOwn, type Path } from './fields.js';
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
      setOwn(merged, path, rv);
      changed.push(path);
      continue;
    }
    const m = mergeOne(path, lv, rv);
    if (!sameValue(m, lv)) {
      setOwn(merged, path, m);
      changed.push(path);
    }
  }
  return { merged, changed: changed.sort() };
}

/**
 * True if `change` brings a purged record back (ADR 0017 section 7): the record was restored or
 * created again after its deletion (`deletedAt` empty with a newer clock) and the change carries
 * the whole record. Only whole records contain the path `id`, it never changes afterwards. Partial
 * changes would revive a record with missing fields.
 */
export function revivesPurged(tombstone: FieldMap, change: FieldMap): boolean {
  const del = change['deletedAt'];
  if (!del || (!del.del && del.v !== null && del.v !== undefined)) return false;
  if (!Object.hasOwn(change, 'id')) return false;
  const old = tombstone['deletedAt'];
  return !old || compareHlc(del.h, old.h) > 0;
}

/**
 * Record (path -> value) from a field map, skipping removed fields.
 *
 * Whole value and sub-paths side by side (`fields` and `fields/x`): the
 * newest clock wins. A whole value with an HLC at least as new as a sub-path
 * overrides that sub-path (that sub-path is dropped); sub-paths with a newer
 * HLC than the whole value stay and are applied on top of it by `fromPaths`.
 * A removed whole value (`del`) does not hide sub-paths.
 */
export function fieldMapValues(fm: FieldMap): Record<Path, unknown> {
  const out: Record<Path, unknown> = {};
  for (const [p, f] of Object.entries(fm)) {
    if (f.del || f.v === undefined) continue;
    const slash = p.indexOf('/');
    if (slash > 0) {
      const whole = Object.hasOwn(fm, p.slice(0, slash)) ? fm[p.slice(0, slash)] : undefined;
      if (whole && !whole.del && whole.v !== undefined && compareHlc(whole.h, f.h) >= 0) continue;
    }
    setOwn(out, p, f.v);
  }
  return out;
}

/** True if the merged record is soft-deleted. */
export function isDeleted(fields: FieldMap): boolean {
  const d = fields['deletedAt'];
  return !!d && !d.del && d.v !== null && d.v !== undefined;
}
