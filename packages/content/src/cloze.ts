/**
 * Cloze deletions `{{cN::answer}}` and `{{cN::answer::hint}}` (ADR 0010, section 3).
 *
 * Detection happens on source level, before Markdown parsing, in one linear
 * pass. Code (fenced blocks and inline code spans) is never scanned, so clozes
 * in code stay literal. Nested clozes are not supported: the outer one wins,
 * the inner one stays text. An unclosed `{{cN::` stays literal. Cloze numbers
 * are 1 to 999, anything else stays literal.
 */

/** Which clozes are active (hidden or highlighted); `'all'` means every number. */
export type ClozeActive = readonly number[] | 'all';

/** Matches every reserved private-use character; stripped from input before tokenizing. */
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

type Range = readonly [number, number];

/** Finds fenced code blocks and inline code spans (start inclusive, end exclusive), sorted. */
export function codeRanges(src: string): Range[] {
  const ranges: Range[] = [];
  const inlineAreas: Range[] = [];
  let offset = 0;
  let fence: { close: RegExp; start: number } | undefined;
  let areaStart = 0;
  while (offset <= src.length) {
    let lineEnd = src.indexOf('\n', offset);
    if (lineEnd === -1) lineEnd = src.length;
    const line = src.slice(offset, lineEnd);
    if (fence) {
      if (fence.close.test(line)) {
        ranges.push([fence.start, lineEnd]);
        fence = undefined;
        areaStart = lineEnd + 1;
      }
    } else {
      const m = /^ {0,3}(`{3,}|~{3,})/.exec(line);
      if (m?.[1]) {
        inlineAreas.push([areaStart, offset]);
        const ch = m[1].charAt(0) === '`' ? '`' : '~';
        fence = { close: new RegExp(`^ {0,3}${ch}{${m[1].length},}\\s*$`), start: offset };
      }
    }
    offset = lineEnd + 1;
  }
  if (fence) ranges.push([fence.start, src.length]);
  else inlineAreas.push([areaStart, src.length]);

  for (const [a, b] of inlineAreas) {
    // Inline code never spans paragraphs.
    const area = src.slice(a, b);
    const paraRe = /\n[ \t]*\n/g;
    let paraStart = a;
    for (let m = paraRe.exec(area); m; m = paraRe.exec(area)) {
      scanInline(src, paraStart, a + m.index, ranges);
      paraStart = a + m.index;
    }
    scanInline(src, paraStart, b, ranges);
  }
  return ranges.sort((x, y) => x[0] - y[0]);
}

/** Pairs backtick runs of equal length (CommonMark code spans) in O(n log n). */
function scanInline(src: string, from: number, to: number, out: Range[]): void {
  const runs: Array<[number, number]> = [];
  const byLen = new Map<number, number[]>();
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
    while (i + n < to && src[i + n] === '`') n++;
    const list = byLen.get(n) ?? [];
    list.push(runs.length);
    byLen.set(n, list);
    runs.push([i, n]);
    i += n;
  }
  let r = 0;
  while (r < runs.length) {
    const [pos, len] = runs[r] as [number, number];
    const list = byLen.get(len) as number[];
    // First run index in `list` greater than r.
    let lo = 0;
    let hi = list.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if ((list[mid] as number) > r) hi = mid;
      else lo = mid + 1;
    }
    const q = list[lo];
    if (q === undefined) {
      r++;
    } else {
      const [qpos] = runs[q] as [number, number];
      out.push([pos, qpos + len]);
      r = q + 1;
    }
  }
}

/** Removes reserved private-use characters from input. */
export function stripReserved(source: string): string {
  return source.replace(RESERVED_RE, '');
}

interface Closed {
  start: number;
  bodyStart: number;
  hintPos: number;
  end: number;
  num: number;
}

interface Frame {
  start: number;
  bodyStart: number;
  hintPos: number;
  num: number;
  cands: Closed[];
}

/** Parses `{{cN::` at `i`; returns the number and length of the opener, or undefined. */
function openAt(src: string, i: number): { num: number; len: number } | undefined {
  if (src.charCodeAt(i + 2) !== 99 /* c */ || src[i] !== '{' || src[i + 1] !== '{')
    return undefined;
  let j = i + 3;
  while (j < i + 7 && src.charCodeAt(j) >= 48 && src.charCodeAt(j) <= 57) j++;
  const digits = j - (i + 3);
  if (digits < 1 || digits > 3 || src[j] !== ':' || src[j + 1] !== ':') return undefined;
  const num = Number(src.slice(i + 3, j));
  if (num < 1 || num > 999) return undefined;
  return { num, len: j + 2 - i };
}

/**
 * Splits source into plain text and cloze items in one linear pass. Reserved
 * characters are removed first.
 */
export function scanClozes(input: string): ClozeSegment[] {
  const src = stripReserved(input);
  const ranges = codeRanges(src);
  const top: Closed[] = [];
  const stack: Frame[] = [];
  let rp = 0;
  let i = 0;

  const abandon = (): void => {
    // Unclosed openers stay literal; clozes closed inside them become top level.
    for (const f of stack) for (const c of f.cands) top.push(c);
    stack.length = 0;
  };

  while (i < src.length) {
    while (rp < ranges.length && (ranges[rp] as Range)[1] <= i) rp++;
    const range = ranges[rp];
    if (range && range[0] <= i) {
      i = range[1];
      continue;
    }
    const ch = src[i];
    if (ch === '{') {
      const open = openAt(src, i);
      if (open) {
        stack.push({
          start: i,
          bodyStart: i + open.len,
          hintPos: -1,
          num: open.num,
          cands: [],
        });
        i += open.len;
        continue;
      }
    } else if (ch === '}' && src[i + 1] === '}' && stack.length > 0) {
      const f = stack.pop() as Frame;
      const closed: Closed = {
        start: f.start,
        bodyStart: f.bodyStart,
        hintPos: f.hintPos,
        end: i,
        num: f.num,
      };
      const parent = stack[stack.length - 1];
      if (parent) parent.cands.push(closed);
      else top.push(closed);
      i += 2;
      continue;
    } else if (ch === ':' && src[i + 1] === ':' && stack.length > 0) {
      const f = stack[stack.length - 1] as Frame;
      if (f.hintPos < 0) f.hintPos = i;
      i += 2;
      continue;
    } else if (ch === '\n' && stack.length > 0) {
      let j = i + 1;
      while (src[j] === ' ' || src[j] === '\t') j++;
      if (src[j] === '\n') abandon();
    }
    i++;
  }
  abandon();

  const out: ClozeSegment[] = [];
  let pos = 0;
  for (const c of top) {
    if (c.start > pos) out.push(src.slice(pos, c.start));
    const hint = c.hintPos < 0 ? undefined : src.slice(c.hintPos + 2, c.end);
    out.push({
      kind: 'cloze',
      num: c.num,
      answer: src.slice(c.bodyStart, c.hintPos < 0 ? c.end : c.hintPos),
      hint,
      openRaw: src.slice(c.start, c.bodyStart),
      closeRaw: hint === undefined ? '}}' : `::${hint}}}`,
    });
    pos = c.end + 2;
  }
  if (pos < src.length) out.push(src.slice(pos));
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

/** Hints of all clozes in source order. */
export function clozeHints(source: string): string[] {
  return scanClozes(source).flatMap((s) =>
    typeof s !== 'string' && s.hint !== undefined && s.hint.trim() !== '' ? [s.hint.trim()] : [],
  );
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
    else if (!isActive(s.num, active)) {
      // `a:{{c1:::rot[b]}}` without its cloze would be `a::rot[b]`, which is no highlight.
      if (/^:[a-z]+\[/.test(s.answer) && /(?<!\\):$/.test(text)) text = `${text.slice(0, -1)}&#58;`;
      text += s.answer;
    } else {
      const idx = items.length;
      items.push(s);
      text += `${START}${idx}${TERM}${s.answer}${END}${idx}${TERM}`;
    }
  }
  return { text, items };
}

export const MARKER_RE = /([\uE000\uE002])(\d+)\uE001/g;
export const MARKER_START = START;
