import { generateKeyBetween, generateNKeysBetween } from 'fractional-indexing';
import type { Id } from './schema/common.js';

export interface Positioned {
  id: Id;
  position: string;
}

/** Code-unit comparison (never localeCompare), ties broken by id. */
export function compareByPosition(a: Positioned, b: Positioned): number {
  if (a.position < b.position) return -1;
  if (a.position > b.position) return 1;
  if (a.id < b.id) return -1;
  if (a.id > b.id) return 1;
  return 0;
}

/**
 * Fractional index strictly between two keys (null = open end).
 * If the keys are not strictly ascending (tie after sync), the key is placed after `before`.
 * Invalid keys never throw; they are treated like a missing neighbour.
 */
export function positionBetween(before: string | null, after: string | null): string {
  const lo = validKey(before);
  const hi = validKey(after);
  if (lo !== null && hi !== null && lo >= hi) return generateKeyBetween(lo, null);
  return generateKeyBetween(lo, hi);
}

/** Foreign keys (e.g. from sync) may not be valid fractional indexes: treat them as absent. */
function validKey(key: string | null): string | null {
  if (key === null) return null;
  try {
    generateKeyBetween(key, null);
    generateKeyBetween(null, key);
    return key;
  } catch {
    return null;
  }
}

/**
 * Moves `movedId` so that it ends up at `toIndex` (index in the resulting list, clamped).
 * Returns only the changed positions: normally exactly one (the moved item). If other
 * siblings share a key, all siblings are renumbered (ties resolved), returning those that changed.
 */
export function reorder(
  siblings: readonly Positioned[],
  movedId: Id,
  toIndex: number,
): Positioned[] {
  const sorted = [...siblings].sort(compareByPosition);
  const moved = sorted.find((s) => s.id === movedId);
  if (!moved) return [];
  const others = sorted.filter((s) => s.id !== movedId);
  const index = Math.max(0, Math.min(Math.trunc(toIndex), others.length));
  const prev = others[index - 1];
  const next = others[index];

  const othersStrict = others.every((s, i) => i === 0 || others[i - 1]!.position < s.position);
  if (othersStrict) {
    const inPlace =
      (prev === undefined || prev.position < moved.position) &&
      (next === undefined || moved.position < next.position);
    if (inPlace) return [];
    return [
      { id: movedId, position: positionBetween(prev?.position ?? null, next?.position ?? null) },
    ];
  }

  const order = [...others.slice(0, index), moved, ...others.slice(index)];
  const keys = generateNKeysBetween(null, null, order.length);
  const result: Positioned[] = [];
  order.forEach((s, i) => {
    if (s.position !== keys[i]) result.push({ id: s.id, position: keys[i]! });
  });
  return result;
}
