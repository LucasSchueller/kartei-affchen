import { z } from 'zod';
import { canonicalJson, isPlainObject } from './canonical.js';

/** Tables that take part in sync (ADR 0017 section 3). */
export const SYNCED_TABLES = [
  'decks',
  'presets',
  'notes',
  'cards',
  'sources',
  'links',
  'glossaries',
  'glossaryEntries',
  'exams',
  'dayPlans',
  'media',
  'settings',
] as const;
export const SyncedTableSchema = z.enum(SYNCED_TABLES);
export type SyncedTable = z.infer<typeof SyncedTableSchema>;

/** Field path, e.g. `tags` or `fields/Vorderseite` (JSON-pointer escaped keys). */
export type Path = string;

/** Maps merged one level deeper, per key. */
export const NESTED_MAP_FIELDS = {
  notes: ['fields'],
  decks: ['overrides'],
  presets: ['settings'],
  cards: ['subItems'],
} as const;
/** Fields never transferred. */
export const LOCAL_ONLY_FIELDS = { cards: ['schedule'] } as const;
/** Fixed id of the settings record. */
export const SETTINGS_RECORD_ID = '00000000-0000-0000-0000-000000000000';

/** Escapes a path segment (`~` -> `~0`, `/` -> `~1`). */
export function escapeSegment(s: string): string {
  return s.replace(/~/g, '~0').replace(/\//g, '~1');
}
/** Inverse of {@link escapeSegment}. */
export function unescapeSegment(s: string): string {
  return s.replace(/~1/g, '/').replace(/~0/g, '~');
}

/**
 * Own-property assignment that also works for the key `__proto__` (a plain
 * `obj['__proto__'] = v` would call the prototype setter and lose the key).
 */
export function setOwn<T extends object>(obj: T, key: string, value: unknown): void {
  Object.defineProperty(obj, key, { value, writable: true, enumerable: true, configurable: true });
}

function listFor(map: Record<string, readonly string[]>, t: string): readonly string[] {
  return map[t] ?? [];
}

/** Flattens a record into path -> value (without local-only fields). */
export function toPaths(t: SyncedTable, record: Record<string, unknown>): Record<Path, unknown> {
  const nested = listFor(NESTED_MAP_FIELDS, t);
  const local = listFor(LOCAL_ONLY_FIELDS, t);
  const out: Record<Path, unknown> = {};
  for (const [key, value] of Object.entries(record)) {
    if (value === undefined || local.includes(key)) continue;
    if (nested.includes(key) && isPlainObject(value) && Object.keys(value).length > 0) {
      for (const [k, v] of Object.entries(value)) {
        if (v !== undefined) setOwn(out, `${escapeSegment(key)}/${escapeSegment(k)}`, v);
      }
    } else setOwn(out, escapeSegment(key), value);
  }
  return out;
}

/**
 * Rebuilds a record from path -> value. Inverse of {@link toPaths}.
 * If a whole value (`fields`) and sub-paths (`fields/x`) are both present,
 * the sub-paths are applied on top of the whole value. Which of them are
 * still current is decided by their clocks in `fieldMapValues` (ADR 0017
 * section 4); this function only sees values.
 */
export function fromPaths(_t: SyncedTable, paths: Record<Path, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  const subs: [string, string, unknown][] = [];
  for (const [path, value] of Object.entries(paths)) {
    const parts = path.split('/');
    if (parts.length === 1) setOwn(out, unescapeSegment(path), value);
    else if (parts.length === 2)
      subs.push([unescapeSegment(parts[0]!), unescapeSegment(parts[1]!), value]);
  }
  // Copied once per top-level key: a copy per sub-path would cost quadratic time on big records.
  const copies = new Map<string, Record<string, unknown>>();
  for (const [top, key, value] of subs) {
    let obj = copies.get(top);
    if (!obj) {
      const base = Object.hasOwn(out, top) ? out[top] : undefined;
      obj = isPlainObject(base) ? { ...base } : {};
      copies.set(top, obj);
      setOwn(out, top, obj);
    }
    setOwn(obj, key, value);
  }
  return out;
}

/**
 * Paths whose value differs between `before` and `after` (including paths
 * removed in `after`). Excludes local-only fields and `updatedAt`. Sorted.
 */
export function changedPaths(
  t: SyncedTable,
  before: Record<string, unknown> | undefined,
  after: Record<string, unknown>,
): Path[] {
  const a = before ? toPaths(t, before) : {};
  const b = toPaths(t, after);
  const out: Path[] = [];
  for (const p of new Set([...Object.keys(a), ...Object.keys(b)])) {
    if (p === 'updatedAt') continue;
    if (!(p in a) || !(p in b) || canonicalJson(a[p]) !== canonicalJson(b[p])) out.push(p);
  }
  return out.sort();
}
