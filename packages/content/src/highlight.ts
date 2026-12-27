import { codeRanges } from './cloze.js';

/**
 * Coloured highlights `:rot[text]` (ADR 0026). The names are part of the stored text and of the
 * package format: never rename one, only add.
 */
export const HIGHLIGHT_COLORS = ['gelb', 'orange', 'rot', 'rosa', 'lila', 'blau', 'gruen'] as const;
export type HighlightColor = (typeof HIGHLIGHT_COLORS)[number];

export function isHighlightColor(name: string): name is HighlightColor {
  return (HIGHLIGHT_COLORS as readonly string[]).includes(name);
}

interface Mark {
  start: number;
  /** First character of the content. */
  open: number;
  /** Position of the closing bracket. */
  close: number;
}

const OPENER_RE = new RegExp(`:(?:${HIGHLIGHT_COLORS.join('|')})$`);
const CLOZE_OPENER_RE = /\{\{c\d{1,3}::$/;

/** All closed highlights in one linear pass, sorted by start. Code is never scanned. */
function findMarks(src: string): Mark[] {
  if (!src.includes('[')) return [];
  const out: Mark[] = [];
  const stack: (Pick<Mark, 'start' | 'open'> | null)[] = [];
  const ranges = codeRanges(src);
  let r = 0;
  for (let i = 0; i < src.length; i++) {
    while (r < ranges.length && (ranges[r]?.[1] ?? 0) <= i) r++;
    const range = ranges[r];
    if (range && range[0] <= i) {
      i = range[1] - 1;
      continue;
    }
    const ch = src[i];
    if (ch === '\\') i++;
    else if (ch === '[') {
      const m = OPENER_RE.exec(src.slice(Math.max(0, i - 10), i));
      const start = m ? i - m[0].length : -1;
      const literal =
        start < 0 ||
        src[start - 1] === '\\' ||
        (src[start - 1] === ':' && !CLOZE_OPENER_RE.test(src.slice(Math.max(0, start - 8), start)));
      stack.push(literal ? null : { start, open: i + 1 });
    } else if (ch === ']') {
      const top = stack.pop();
      if (top) out.push({ ...top, close: i });
    }
  }
  return out.sort((a, b) => a.start - b.start);
}

type Cut = readonly [from: number, to: number];

function cutsOf(marks: readonly Mark[]): Cut[] {
  return marks
    .flatMap((m): Cut[] => [
      [m.start, m.open],
      [m.close, m.close + 1],
    ])
    .sort((a, b) => a[0] - b[0]);
}

function cutOut(src: string, cuts: readonly Cut[]): string {
  let out = '';
  let pos = 0;
  for (const [from, to] of cuts) {
    out += src.slice(pos, from);
    pos = to;
  }
  return out + src.slice(pos);
}

/** The text without highlight syntax; everything else stays as it is. */
export function stripHighlights(source: string): string {
  return cutOut(source, cutsOf(findMarks(source)));
}

/** Only block markers so far on this line, so block syntax would still count here. */
const LINE_START_RE = /^[ \t]*(?:(?:[-+*>]|#{1,6}|\d{1,9}[.)])[ \t]+)*$/;
const BLOCK_RE = /^(?:>|[-+*](?:\s|$)|#{1,6}(?:\s|$)|\d{1,9}[.)](?:\s|$)|[-=]+[ \t]*(?:\n|$))/;

/** True if the text at `pos` starts a list, heading, quote or underline there. */
function startsBlock(text: string, pos: number): boolean {
  const line = text.slice(text.lastIndexOf('\n', pos - 1) + 1, pos);
  return LINE_START_RE.test(line) && BLOCK_RE.test(text.slice(pos, pos + 200));
}

/**
 * True if `local` is `incoming` without its highlights. The converter writes three things
 * differently around a highlight, and only those may differ: `\>` or `1\.` at the start of a line
 * needs no escape inside one (but must be there in `local`, or the user made it a list), `]` and a following `{` need one, `:` before one is `&#58;`. Any
 * other difference, also in escapes, is an edit of the user.
 */
function sameText(local: string, incoming: string): boolean {
  const cuts = cutsOf(findMarks(incoming));
  let next = 0;
  let l = 0;
  let i = 0;
  /** Right behind a removed bracket, at most a list number in between. */
  let fresh = false;
  while (i < incoming.length || l < local.length) {
    const cut = cuts[next];
    if (cut && cut[0] === i) {
      i = cut[1];
      next++;
      fresh = true;
      if (startsBlock(local, l)) return false;
      continue;
    }
    const a = local[l];
    const b = incoming[i];
    if (a === b && a !== undefined) {
      if (!/\d/.test(a)) fresh = false;
      l++;
      i++;
    } else if (fresh && a === '\\' && b !== undefined && local[l + 1] === b) l++;
    else if (b === '\\' && incoming[i + 1] === a && (a === ']' || (fresh && a === '{'))) i++;
    else if (a === ':' && incoming.startsWith('&#58;', i)) {
      l++;
      i += 5;
    } else return false;
  }
  return true;
}

/**
 * `incoming` with its highlights if `local` is the same text and has none itself; otherwise
 * `local` unchanged. Lets a later import add colours without touching edited texts.
 */
export function adoptHighlights(local: string, incoming: string): string {
  if (local === incoming || stripHighlights(incoming) === incoming) return local;
  if (stripHighlights(local) !== local) return local;
  return sameText(local, incoming) ? incoming : local;
}

/** Escapes brackets without a partner, so they cannot end or swallow the highlight. */
function balance(text: string): string {
  const open: number[] = [];
  const lone = new Set<number>();
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '\\') i++;
    else if (text[i] === '[') open.push(i);
    else if (text[i] === ']' && open.pop() === undefined) lone.add(i);
  }
  for (const i of open) lone.add(i);
  return text.replace(/[[\]]/g, (c, i: number) => (lone.has(i) ? `\\${c}` : c));
}

/** Lines that are pure structure; a highlight inside them would break the block. */
const STRUCTURE_RE = /^\s*(?:\||:::|```|~~~|(?:-{3,}|\*{3,}|_{3,})\s*$)/;
const LINE_RE = /^(\s*(?:(?:[-*+]|\d{1,9}[.)]|#{1,6}|>)[ \t]+)*)/;

/** Wraps every line on its own: a highlight cannot reach across paragraphs or list items. */
function wrap(text: string, color: HighlightColor): string {
  const one = (body: string): string => `:${color}[${balance(body)}]`;
  if (!text.includes('\n')) return one(text);
  return text
    .split('\n')
    .map((line) => {
      const start = LINE_RE.exec(line)?.[0].length ?? 0;
      let end = line.length;
      while (end > start && /[ \t\\]/.test(line[end - 1] ?? '')) end--;
      if (end === start || STRUCTURE_RE.test(line)) return line;
      return line.slice(0, start) + one(line.slice(start, end)) + line.slice(end);
    })
    .join('\n');
}

export interface TextEdit {
  text: string;
  selStart: number;
  selEnd: number;
}

/**
 * Editor helper: highlights the selection in `color`, or removes highlights with `null`.
 * Highlights inside the selection are replaced. Without a selection it changes the highlight
 * around the cursor, otherwise inserts an empty one to type into.
 */
export function applyHighlight(
  source: string,
  selStart: number,
  selEnd: number,
  color: HighlightColor | null,
): TextEdit {
  let a = Math.max(0, Math.min(selStart, selEnd, source.length));
  let b = Math.min(source.length, Math.max(selStart, selEnd));
  while (a < b && /\s/.test(source[a] ?? '')) a++;
  while (b > a && /\s/.test(source[b - 1] ?? '')) b--;

  const marks = findMarks(source);
  if (a === b) {
    const around = marks.filter((m) => m.start < a && a <= m.close).at(-1);
    if (around) [a, b] = [around.open, around.close];
    else if (color === null) return { text: source, selStart, selEnd };
  }
  const gone = marks.filter((m) => {
    if (m.close < a || m.start >= b) return m.open === a && m.close === b;
    const encloses = m.open <= a && b <= m.close && !(m.open === a && m.close === b);
    return color === null || !encloses;
  });
  const cuts = cutsOf(gone);
  const shift = (pos: number): number =>
    pos - cuts.reduce((n, [from, to]) => n + Math.max(0, Math.min(pos, to) - from), 0);
  const text = cutOut(source, cuts);
  [a, b] = [shift(a), shift(b)];
  if (color === null) return { text, selStart: a, selEnd: b };

  let before = text.slice(0, a);
  const after = text.slice(b);
  // "Cave:" directly before would turn the syntax into `::rot[`, which is something else.
  if (before.endsWith(':') && !CLOZE_OPENER_RE.test(before)) before += ' ';
  const marked = wrap(text.slice(a, b), color);
  // `{…}` behind the bracket would be read as attributes and disappear.
  const guard = /^\{(?!\{c\d)/.test(after) ? '\\' : '';
  const single = !marked.includes('\n');
  return {
    text: before + marked + guard + after,
    selStart: before.length + (single ? color.length + 2 : 0),
    selEnd: before.length + marked.length - (single ? 1 : 0),
  };
}

const NAMED: Record<string, HighlightColor | 'none'> = {
  yellow: 'gelb', gold: 'gelb', khaki: 'gelb', lightyellow: 'gelb', orange: 'orange', darkorange: 'orange',
  red: 'rot', darkred: 'rot', crimson: 'rot', maroon: 'rot', salmon: 'rot', tomato: 'rot',
  pink: 'rosa', hotpink: 'rosa', lightpink: 'rosa', deeppink: 'rosa', magenta: 'rosa', fuchsia: 'rosa',
  purple: 'lila', violet: 'lila', indigo: 'lila', plum: 'lila', lavender: 'lila',
  blue: 'blau', navy: 'blau', lightblue: 'blau', skyblue: 'blau', cyan: 'blau', aqua: 'blau',
  turquoise: 'blau', teal: 'blau',
  green: 'gruen', lime: 'gruen', lightgreen: 'gruen', darkgreen: 'gruen', limegreen: 'gruen', olive: 'gelb',
  black: 'none', white: 'none', gray: 'none', grey: 'none', silver: 'none', lightgray: 'none',
  lightgrey: 'none', transparent: 'none', inherit: 'none', initial: 'none', unset: 'none',
  none: 'none', currentcolor: 'none',
}; // prettier-ignore

function parseRgb(css: string): [r: number, g: number, b: number, alpha: number] | null {
  const hex = /^#([0-9a-f]{3,8})$/.exec(css)?.[1];
  if (hex && hex.length !== 5 && hex.length !== 7) {
    const full = hex.length < 6 ? [...hex].map((c) => c + c).join('') : hex;
    const n = (i: number): number => Number.parseInt(full.slice(i, i + 2), 16);
    return [n(0), n(2), n(4), full.length === 8 ? n(6) / 255 : 1];
  }
  const m = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:[\s,/]+([\d.]+)(%?))?\s*\)$/.exec(
    css,
  );
  if (!m) return null;
  const alpha = m[4] === undefined ? 1 : Number(m[4]) / (m[5] ? 100 : 1);
  return [Number(m[1]), Number(m[2]), Number(m[3]), alpha];
}

/**
 * Nearest palette colour of a CSS colour by hue. `'none'` for black, white, grey and transparent
 * (leftovers of copied pages, no highlight), `null` if the value cannot be read.
 */
export function nearestHighlight(value: string): HighlightColor | 'none' | null {
  let css = value.trim().toLowerCase();
  if (css.endsWith('!important')) css = css.slice(0, -'!important'.length).trimEnd();
  const named = Object.hasOwn(NAMED, css) ? NAMED[css] : undefined;
  if (named) return named;
  const rgb = parseRgb(css);
  if (!rgb) return null;
  const [r, g, b] = rgb.slice(0, 3).map((x) => Math.min(255, x) / 255) as [number, number, number];
  const max = Math.max(r, g, b);
  const chroma = max - Math.min(r, g, b);
  if (rgb[3] < 0.05 || chroma < 0.1) return 'none';
  const sector =
    max === r
      ? ((g - b) / chroma + 6) % 6
      : max === g
        ? (b - r) / chroma + 2
        : (r - g) / chroma + 4;
  const hue = sector * 60;
  if (hue < 15 || hue >= 352) return 'rot';
  if (hue < 42) return 'orange';
  if (hue < 72) return 'gelb';
  if (hue < 170) return 'gruen';
  if (hue < 245) return 'blau';
  if (hue < 295) return 'lila';
  return 'rosa';
}
