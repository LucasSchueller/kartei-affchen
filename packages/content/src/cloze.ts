/**
 * Cloze deletions `{{cN::answer}}` and `{{cN::answer::hint}}` (ADR 0010, section 3).
 *
 * Detection happens on source level, before Markdown parsing. Code (fenced
 * blocks and inline code spans) is never scanned, so clozes in code stay
 * literal. Nested clozes are not supported: the outer one wins, the inner one
 * stays text. An unclosed `{{cN::` stays literal.
 */

/** Which clozes are active (hidden or highlighted); `'all'` means every number. */
export type ClozeActive = readonly number[] | 'all';

/** First and last private-use characters we reserve for internal markers. */
export const MARKER_FIRST = '';
export const MARKER_LAST = '';
/** Matches every reserved character; stripped from input before tokenizing. */
export const RESERVED_RE = /[-]/g;

const START = '';
const END = '';
const TERM = '';

export interface ClozeItem {
  kind: 'cloze';
  num: number;
  /** Raw Markdown of the answer (may contain formatting and inner literal clozes). */
  answer: string;
  hint: string | undefined;
  /** Original source text of the opening `{{cN::` and the closing `}}` / `::hint}}`. */
  openRaw: string;
  closeRaw: string;
}

export type ClozeSegment = string | ClozeItem;

const OPEN_RE = /^\{\{c(\d+)::/;

type Range = readonly [number, number];

/** Finds fenced code blocks and inline code spans (start inclusive, end exclusive). */
function codeRanges(src: string): Range[] {
  const ranges: Range[] = [];
  const lines = src.split('\n');
  let offset = 0;
  let fence: { ch: string; len: number; start: number } | undefined;
  const inlineAreas: Range[] = [];
  let areaStart = 0;
  for (const line of lines) {
    const lineEnd = offset + line.length;
    if (fence) {
      const close = new RegExp(`^ {0,3}${fence.ch === '`' ? '`' : '~'}{${fence.len},}\\s*$`);
      if (close.test(line)) {
        ranges.push([fence.start, lineEnd]);
        fence = undefined;
        areaStart = lineEnd + 1;
      }
    } else {
      const m = /^ {0,3}(`{3,}|~{3,})/.exec(line);
      if (m?.[1]) {
        inlineAreas.push([areaStart, offset]);
        fence = { ch: m[1].charAt(0), len: m[1].length, start: offset };
      }
    }
    offset = lineEnd + 1;
  }
  if (fence) ranges.push([fence.start, src.length]);
  else inlineAreas.push([areaStart, src.length]);

  for (const [a, b] of inlineAreas) {
    // Inline code never spans paragraphs.
    const paraRe = /\n[ \t]*\n/g;
    let paraStart = a;
    const area = src.slice(a, b);
    const bounds: number[] = [];
    for (let m = paraRe.exec(area); m; m = paraRe.exec(area)) bounds.push(a + m.index);
    bounds.push(b);
    for (const paraEnd of bounds) {
      scanInline(src, paraStart, paraEnd, ranges);
      paraStart = paraEnd;
    }
  }
  return ranges.sort((x, y) => x[0] - y[0]);
}

function scanInline(src: string, from: number, to: number, out: Range[]): void {
  let i = from;
  while (i < to) {
    if (src[i] === '\\') {
      i += 2;
      continue;
    }
    if (src[i] !== '`') {
      i++;
      continue;
    }
    let n = 0;
    while (src[i + n] === '`' && i + n < to) n++;
    let j = i + n;
    let found = -1;
    while (j < to) {
      if (src[j] !== '`') {
        j++;
        continue;
      }
      let k = 0;
      while (src[j + k] === '`' && j + k < to) k++;
      if (k === n) {
        found = j + k;
        break;
      }
      j += k;
    }
    if (found === -1) {
      i += n;
    } else {
      out.push([i, found]);
      i = found;
    }
  }
}

/** Splits `{{cN::` content into answer and optional hint (first `::` at depth 0, outside code). */
function splitHint(
  inner: string,
  innerOffset: number,
  ranges: readonly Range[],
): { answer: string; hint: string | undefined } {
  let depth = 0;
  for (let i = 0; i < inner.length; i++) {
    const abs = innerOffset + i;
    const r = ranges.find(([a, b]) => abs >= a && abs < b);
    if (r) {
      i = r[1] - innerOffset - 1;
      continue;
    }
    if (OPEN_RE.test(inner.slice(i))) {
      depth++;
      i += 2;
    } else if (inner.startsWith('}}', i) && depth > 0) {
      depth--;
      i++;
    } else if (depth === 0 && inner.startsWith('::', i)) {
      return { answer: inner.slice(0, i), hint: inner.slice(i + 2) };
    }
  }
  return { answer: inner, hint: undefined };
}

/** Finds the closing `}}` of the cloze opened at `from` (after `{{cN::`), or -1. */
function findEnd(src: string, from: number, ranges: readonly Range[]): number {
  let depth = 1;
  let i = from;
  while (i < src.length) {
    const r = ranges.find(([a, b]) => i >= a && i < b);
    if (r) {
      i = r[1];
      continue;
    }
    if (src.startsWith('\n', i) && /^\n[ \t]*\n/.test(src.slice(i))) return -1;
    if (OPEN_RE.test(src.slice(i, i + 24))) {
      depth++;
      i += 2;
      continue;
    }
    if (src.startsWith('}}', i)) {
      depth--;
      if (depth === 0) return i;
      i += 2;
      continue;
    }
    i++;
  }
  return -1;
}

/** Removes reserved private-use characters from input. */
export function stripReserved(source: string): string {
  return source.replace(RESERVED_RE, '');
}

/** Splits source into plain text and cloze items. Reserved characters are removed first. */
export function scanClozes(input: string): ClozeSegment[] {
  const src = stripReserved(input);
  const ranges = codeRanges(src);
  const out: ClozeSegment[] = [];
  let plainStart = 0;
  let i = 0;
  while (i < src.length) {
    const r = ranges.find(([a, b]) => i >= a && i < b);
    if (r) {
      i = r[1];
      continue;
    }
    const m = src[i] === '{' ? OPEN_RE.exec(src.slice(i, i + 24)) : null;
    if (m?.[1]) {
      const bodyStart = i + m[0].length;
      const end = findEnd(src, bodyStart, ranges);
      if (end !== -1) {
        const inner = src.slice(bodyStart, end);
        const { answer, hint } = splitHint(inner, bodyStart, ranges);
        if (i > plainStart) out.push(src.slice(plainStart, i));
        out.push({
          kind: 'cloze',
          num: Number(m[1]),
          answer,
          hint,
          openRaw: m[0],
          closeRaw: hint === undefined ? '}}' : `::${hint}}}`,
        });
        i = end + 2;
        plainStart = i;
        continue;
      }
    }
    i++;
  }
  if (plainStart < src.length) out.push(src.slice(plainStart));
  return out;
}

function isActive(num: number, active: ClozeActive): boolean {
  return active === 'all' || active.includes(num);
}

/** Cloze numbers used in the source, sorted and unique. Code and nested clozes are ignored. */
export function clozeNumbers(source: string): number[] {
  const set = new Set<number>();
  for (const s of scanClozes(source)) if (typeof s !== 'string') set.add(s.num);
  return [...set].sort((a, b) => a - b);
}

/**
 * Plain-text form for summaries and export: hidden clozes become `[hint]` or
 * `[…]`, everything else keeps its text (Markdown is not interpreted).
 * Defaults: `active: 'all'`, `reveal: false`.
 */
export function clozeToPlain(
  source: string,
  o: { active?: ClozeActive; reveal?: boolean } = {},
): string {
  const active = o.active ?? 'all';
  const reveal = o.reveal ?? false;
  return scanClozes(source)
    .map((s) => {
      if (typeof s === 'string') return s;
      if (reveal || !isActive(s.num, active)) return s.answer;
      const hint = s.hint?.trim();
      return `[${hint ? hint : '…'}]`;
    })
    .join('');
}

/**
 * Editor helper: wraps the selection in a cloze, or inserts an empty one at the
 * cursor. `same: true` reuses the highest existing number (1 if there is none),
 * otherwise the next free one. The returned selection covers the answer.
 */
export function insertCloze(
  source: string,
  selStart: number,
  selEnd: number,
  o: { same: boolean },
): { text: string; selStart: number; selEnd: number } {
  const nums = clozeNumbers(source);
  const max = nums.length > 0 ? (nums[nums.length - 1] ?? 0) : 0;
  const n = o.same ? Math.max(max, 1) : max + 1;
  const a = Math.max(0, Math.min(selStart, selEnd, source.length));
  const b = Math.min(source.length, Math.max(selStart, selEnd));
  const open = `{{c${n}::`;
  const text = `${source.slice(0, a)}${open}${source.slice(a, b)}}}${source.slice(b)}`;
  return { text, selStart: a + open.length, selEnd: a + open.length + (b - a) };
}

/** Result of {@link markClozes}: source with markers for active clozes, plus their data. */
export interface MarkedSource {
  text: string;
  items: ClozeItem[];
}

/**
 * Prepares source for Markdown parsing. Active clozes are wrapped in private-use
 * markers (`START idx TERM` ... `END idx TERM`), inactive ones become plain answer
 * text. Markers carry only an index, hints stay out of the Markdown.
 */
export function markClozes(source: string, active: ClozeActive): MarkedSource {
  const items: ClozeItem[] = [];
  let text = '';
  for (const s of scanClozes(source)) {
    if (typeof s === 'string') text += s;
    else if (!isActive(s.num, active)) text += s.answer;
    else {
      const idx = items.length;
      items.push(s);
      text += `${START}${idx}${TERM}${s.answer}${END}${idx}${TERM}`;
    }
  }
  return { text, items };
}

export const MARKER_RE = /([])(\d+)/g;
export const MARKER_START = START;
