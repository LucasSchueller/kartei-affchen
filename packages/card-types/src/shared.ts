import { stripHighlights } from '@kartei/content';

/** Small pure helpers shared by several card types. */

/** First line for lists, without highlight syntax (it would be noise in plain text). */
export function firstLine(text: string): string {
  return stripHighlights(text).trim().split(/\r?\n/, 1)[0] ?? '';
}

/** Markdown list item; further lines stay inside the item. */
export function listItem(text: string, marker = '-'): string {
  return `${marker} ${text.replace(/\r?\n/g, `\n${' '.repeat(marker.length + 1)}`)}`;
}

/**
 * Fisher-Yates that never returns the given order, as long as at least two texts differ.
 * `textOf` decides what counts as the same (equal texts are interchangeable).
 */
export function shuffleUnsorted<T>(
  items: readonly T[],
  textOf: (item: T) => string,
  rng: () => number,
): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.min(i, Math.floor(rng() * (i + 1)));
    [out[i], out[j]] = [out[j] as T, out[i] as T];
  }
  if (out.every((item, i) => textOf(item) === textOf(items[i] as T))) {
    const first = out[0];
    const other = out.findIndex((item) => first !== undefined && textOf(item) !== textOf(first));
    if (other > 0) [out[0], out[other]] = [out[other] as T, out[0] as T];
  }
  return out;
}
