import { stripHighlights } from '@kartei/content';

/** Small pure helpers shared by several card types. */

/** One line of Markdown as plain text; a line that is only an image becomes empty. */
function plainLine(line: string): string {
  return line
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[\[[a-z]:[^\]|]*\|([^\]]*)\]\]/g, '$1')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/^\s*(?:#{1,6}\s+|>\s?|[-*+]\s+)/, '')
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/__(.+?)__/g, '$1')
    .replace(/(?<![\w*])\*([^\s*](?:[^*]*[^\s*])?)\*(?![\w*])/g, '$1')
    .replace(/(?<![\w_])_([^\s_](?:[^_]*[^\s_])?)_(?![\w_])/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .trim();
}

/** A line that is only a heading: `# …` or bold as a whole, and not a sentence or question. */
function isHeading(line: string): boolean {
  const text = line.trim();
  if (!/^#{1,6}\s/.test(text) && !/^\*\*(?:(?!\*\*).)+\*\*$/.test(text)) return false;
  return !/[?.!:…]$/.test(plainLine(text));
}

/**
 * Lines of a text for lists: plain, without empty ones and without headings at the start, which
 * often name the topic and not the card. `repeated` are more lines to leave out at the start. If
 * nothing else is left, the headings stay.
 */
export function titleLines(text: string, repeated?: ReadonlySet<string>): string[] {
  const lines = stripHighlights(text)
    .split(/\r?\n/)
    .map((raw) => ({ heading: isHeading(raw), text: plainLine(raw) }))
    .filter((line) => line.text !== '');
  const start = lines.findIndex((line) => !line.heading && !repeated?.has(line.text));
  return lines.slice(Math.max(0, start)).map((line) => line.text);
}

/** The first line with text, headings included: for texts that are themselves a heading. */
export function headline(text: string): string {
  return (
    stripHighlights(text)
      .split(/\r?\n/)
      .map(plainLine)
      .find((line) => line !== '') ?? ''
  );
}

/** The line that says what the card is about, see `titleLines`. */
export function firstLine(text: string, repeated?: ReadonlySet<string>): string {
  return titleLines(text, repeated)[0] ?? '';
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
