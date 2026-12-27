import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type de from '../i18n/de.json';

export type SayingPool = keyof (typeof de)['sayings'];

export const SAYINGS_STORAGE_KEY = 'kartei.sayings';

/** Per pool: what is still to come, in random order, and what was said last. */
type Bags = Record<string, { next: number[]; last: number }>;

let bags: Bags | undefined;

function load(): Bags {
  try {
    const value: unknown = JSON.parse(window.localStorage.getItem(SAYINGS_STORAGE_KEY) ?? '{}');
    return value && typeof value === 'object' ? (value as Bags) : {};
  } catch {
    return {};
  }
}

/** Returns false if storage is unavailable; the order then lasts for this session only. */
function save(value: Bags): boolean {
  try {
    window.localStorage.setItem(SAYINGS_STORAGE_KEY, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

function shuffled(count: number): number[] {
  const out = Array.from({ length: count }, (_, i) => i);
  for (let i = count - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

/**
 * Index of the next saying. Every one of a pool comes up once before any repeats, also after the
 * app was closed, and never the same one twice in a row.
 */
export function nextSaying(pool: string, count: number): number {
  bags ??= load();
  const bag = bags[pool];
  let next = Array.isArray(bag?.next)
    ? bag.next.filter((i) => Number.isInteger(i) && i >= 0 && i < count)
    : [];
  if (next.length === 0) {
    next = shuffled(count);
    if (count > 1 && next[0] === bag?.last) next.push(next.shift()!);
  }
  const index = next.shift() ?? 0;
  bags[pool] = { next, last: index };
  save(bags);
  return index;
}

/** For tests: forget what was said. */
export function resetSayings(): void {
  bags = undefined;
}

/** Draws a saying on demand, e.g. for a tap. */
export function useSay(): (pool: SayingPool) => string {
  const { t } = useTranslation();
  return (pool) => {
    const texts = t(`sayings.${pool}`, { returnObjects: true }) as unknown as string[];
    return texts[nextSaying(pool, texts.length)] ?? '';
  };
}

/** One saying that stays the same as long as the component is shown. */
export function useSaying(pool: SayingPool): string {
  const say = useSay();
  const [text] = useState(() => say(pool));
  return text;
}
