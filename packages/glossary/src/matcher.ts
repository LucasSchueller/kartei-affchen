/**
 * Pure glossary logic (ADR 0019, section 2): auto-link matcher and reference
 * resolution. No DOM, no framework; the web app feeds it text nodes.
 */
import type { GlossaryEntry } from '@kartei/core';

/** The fields of a glossary entry the matcher needs. */
export type MatchEntry = Pick<
  GlossaryEntry,
  'id' | 'glossaryId' | 'term' | 'synonyms' | 'latin' | 'createdAt'
>;

/** `first`: link an entry only at its first occurrence (per `seen`); `all`: every occurrence. */
export type MatchMode = 'first' | 'all';

/** One hit. Offsets are UTF-16 indexes into the NFC-normalized text (see {@link normalizeText}). */
export interface GlossaryMatch {
  entryId: string;
  start: number;
  end: number;
  text: string;
}

interface Candidate {
  entryId: string;
  /** NFC form as written. */
  raw: string;
  /** Case-folded form. */
  folded: string;
  /** All letters upper case (abbreviation): compared exactly. */
  exact: boolean;
  /** The last character is a word character, so a word boundary is required behind it. */
  needsEnd: boolean;
  /** Lower is better (glossary order, then older entry, then id). */
  rank: number;
}

/** Opaque matcher built by {@link buildMatcher}; build once per session and reuse. */
export interface GlossaryMatcher {
  readonly size: number;
  readonly buckets: ReadonlyMap<string, readonly Candidate[]>;
  /** Distinct key token counts, ascending. */
  readonly counts: readonly number[];
}

const MIN_LENGTH = 3;
const WORD_CHAR = /[\p{L}\p{N}\p{M}]/u;
const TOKEN_RE = /[\p{L}\p{N}\p{M}]+(?:-+[\p{L}\p{N}\p{M}]+)*/gu;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** NFC. `findMatches` reports offsets in this form, so callers set the text node to it first. */
export function normalizeText(text: string): string {
  return text.normalize('NFC');
}

/** Lower-casing that never changes the length (keeps offsets valid, e.g. for U+0130). */
function fold(text: string): string {
  const lower = text.toLowerCase();
  if (lower.length === text.length) return lower;
  let out = '';
  for (const ch of text) {
    const l = ch.toLowerCase();
    out += l.length === ch.length ? l : ch;
  }
  return out;
}

function isAbbreviation(s: string): boolean {
  return s !== s.toLowerCase() && s === s.toUpperCase();
}

const FIRST_RE = /[\p{L}\p{N}\p{M}]+(?:-+[\p{L}\p{N}\p{M}]+)*/uy;
const NEXT_RE = /[^\p{L}\p{N}\p{M}]{1,4}[\p{L}\p{N}\p{M}]+(?:-+[\p{L}\p{N}\p{M}]+)*/uy;
/** Candidates are keyed by at most this many leading tokens. */
const MAX_KEY_TOKENS = 6;

function sticky(re: RegExp, s: string, at: number): string | undefined {
  re.lastIndex = at;
  return re.exec(s)?.[0];
}

/** End offsets of the first 1..MAX_KEY_TOKENS tokens of `s` at `at` (separators of 1 to 4 characters). */
function tokenEnds(s: string, at: number, limit = MAX_KEY_TOKENS): number[] {
  const first = sticky(FIRST_RE, s, at);
  if (first === undefined) return [];
  const ends = [at + first.length];
  while (ends.length < limit) {
    const next = sticky(NEXT_RE, s, ends[ends.length - 1] as number);
    if (next === undefined) break;
    ends.push((ends[ends.length - 1] as number) + next.length);
  }
  return ends;
}

function clean(s: string): string {
  return normalizeText(s).trim().replace(/\s+/g, ' ');
}

function priorityOrder(entries: readonly MatchEntry[], glossaryOrder: readonly string[]) {
  const index = new Map<string, number>();
  glossaryOrder.forEach((id, i) => {
    if (!index.has(id)) index.set(id, i);
  });
  const sorted = [...entries].sort(
    (a, b) =>
      (index.get(a.glossaryId) ?? Number.MAX_SAFE_INTEGER) -
        (index.get(b.glossaryId) ?? Number.MAX_SAFE_INTEGER) ||
      (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0) ||
      (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );
  const rank = new Map<string, number>();
  sorted.forEach((e, i) => rank.set(e.id, i));
  return { sorted, rank };
}

/**
 * Builds the matcher from the entries of the active glossaries. Candidates are term,
 * synonyms and Latin form with at least 3 characters. `glossaryOrder` is the preset's
 * `glossaryIds`: on identical text the entry of the earlier glossary wins, then the older
 * entry. Glossaries missing from the order rank last (an empty order ranks by age only).
 */
export function buildMatcher(
  entries: readonly MatchEntry[],
  glossaryOrder: readonly string[] = [],
): GlossaryMatcher {
  const { sorted, rank } = priorityOrder(entries, glossaryOrder);
  const buckets = new Map<string, Candidate[]>();
  const counts = new Set<number>();
  let size = 0;
  for (const e of sorted) {
    const seen = new Set<string>();
    for (const word of [e.term, ...e.synonyms, ...(e.latin ? [e.latin] : [])]) {
      const raw = clean(word);
      if ([...raw].length < MIN_LENGTH || seen.has(raw)) continue;
      seen.add(raw);
      const ends = tokenEnds(raw, 0);
      if (ends.length === 0) continue;
      counts.add(ends.length);
      const last = [...raw].at(-1) as string;
      const cand: Candidate = {
        entryId: e.id,
        raw,
        folded: fold(raw),
        exact: isAbbreviation(raw),
        needsEnd: WORD_CHAR.test(last),
        rank: rank.get(e.id) as number,
      };
      const key = fold(raw.slice(0, ends[ends.length - 1]));
      const list = buckets.get(key);
      if (list) list.push(cand);
      else buckets.set(key, [cand]);
      size++;
    }
  }
  for (const list of buckets.values()) {
    list.sort((a, b) => b.raw.length - a.raw.length || a.rank - b.rank);
  }
  return { size, buckets, counts: [...counts].sort((x, y) => x - y) };
}

function endsAtBoundary(text: string, end: number): boolean {
  const next = text.charAt(end);
  if (next === '') return true;
  if (WORD_CHAR.test(next)) return false;
  return !(next === '-' && WORD_CHAR.test(text.charAt(end + 1)));
}

/**
 * Finds auto-link hits in one text. Rules: word boundaries (Unicode letters and digits,
 * an inner hyphen belongs to the word), case-insensitive except all-caps abbreviations,
 * longest hit first, no overlaps, ties by rank. Text is NFC-normalized first, so offsets
 * refer to `normalizeText(text)`.
 *
 * `first` skips entries already in `seen` and adds every linked entry to it, so the caller
 * keeps one set per card side. `all` ignores and never touches `seen`.
 */
export function findMatches(
  text: string,
  matcher: GlossaryMatcher,
  mode: MatchMode,
  seen: Set<string> = new Set(),
): GlossaryMatch[] {
  if (matcher.size === 0) return [];
  const norm = normalizeText(text);
  const lower = fold(norm);
  const hits: { start: number; end: number; len: number; rank: number; entryId: string }[] = [];
  for (const tok of norm.matchAll(TOKEN_RE)) {
    const start = tok.index;
    const ends = tokenEnds(lower, start, matcher.counts.at(-1));
    for (const k of matcher.counts) {
      const keyEnd = ends[k - 1];
      if (keyEnd === undefined) break;
      for (const c of matcher.buckets.get(lower.slice(start, keyEnd)) ?? []) {
        const end = start + c.raw.length;
        if (end > norm.length) continue;
        const ok = c.exact ? norm.startsWith(c.raw, start) : lower.startsWith(c.folded, start);
        if (!ok || (c.needsEnd && !endsAtBoundary(norm, end))) continue;
        hits.push({ start, end, len: c.raw.length, rank: c.rank, entryId: c.entryId });
      }
    }
  }
  if (hits.length === 0) return [];
  hits.sort((a, b) => b.len - a.len || a.rank - b.rank || a.start - b.start);
  const taken: typeof hits = [];
  for (const h of hits) {
    if (!taken.some((t) => h.start < t.end && t.start < h.end)) taken.push(h);
  }
  taken.sort((a, b) => a.start - b.start);
  const out: GlossaryMatch[] = [];
  for (const h of taken) {
    if (mode === 'first') {
      if (seen.has(h.entryId)) continue;
      seen.add(h.entryId);
    }
    out.push({ entryId: h.entryId, start: h.start, end: h.end, text: norm.slice(h.start, h.end) });
  }
  return out;
}

/**
 * Resolves the reference of `[[g:…]]`: a UUID is looked up by id, anything else matches
 * term, synonym or Latin form (NFC, case-insensitive, no minimum length). Several entries
 * with the same text resolve like the matcher (glossary order, older entry first).
 * Returns `undefined` when nothing matches; callers then show plain text.
 */
export function resolveRef<E extends MatchEntry>(
  ref: string,
  entries: readonly E[],
  glossaryOrder: readonly string[] = [],
): E | undefined {
  const wanted = clean(ref);
  if (wanted === '') return undefined;
  if (UUID_RE.test(wanted)) {
    const id = wanted.toLowerCase();
    return entries.find((e) => e.id.toLowerCase() === id);
  }
  const key = fold(wanted);
  const { sorted } = priorityOrder(entries, glossaryOrder);
  return sorted.find((e) =>
    [e.term, ...e.synonyms, ...(e.latin ? [e.latin] : [])].some((w) => fold(clean(w)) === key),
  ) as E | undefined;
}
