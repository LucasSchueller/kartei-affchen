import { fold, stem } from './fold.js';
import type { PackId } from './ref.js';

export const CATEGORY_IDS = [
  'medicine',
  'body',
  'people',
  'emotions',
  'nature',
  'food',
  'travel',
  'activities',
  'learning',
  'objects',
  'tech',
  'symbols',
] as const;
export type CategoryId = (typeof CATEGORY_IDS)[number];

/** Written by `scripts/generate.mjs`. Terms are stored once, icons point to them by number. */
export interface IconIndexData {
  terms: string[];
  icons: IconRow[];
}
/** pack, name, German label, categories, then terms by closeness: name, synonym, tag, topic. */
export type IconRow = [PackId, string, string, number[], number[], number[], number[], number[]];

export interface IconEntry {
  pack: PackId;
  name: string;
  label: string;
  categories: readonly CategoryId[];
}

export interface SearchOptions {
  pack?: PackId | undefined;
  category?: CategoryId | undefined;
}

export interface SearchResult {
  /** Fits the query directly, best first. */
  best: IconEntry[];
  /** Related topics, parts of words and typing errors, best first. */
  more: IconEntry[];
}

export interface IconIndex {
  readonly entries: readonly IconEntry[];
  /** Label and categories of one icon; undefined if the packs do not contain it. */
  get(pack: PackId, name: string): IconEntry | undefined;
  browse(options?: SearchOptions): IconEntry[];
  search(query: string, options?: SearchOptions): SearchResult;
}

const LEVEL_WEIGHT = [1, 0.85, 0.55, 0.52] as const;
const BEST_FROM = 50;
const FILLER = new Set(
  'der die das den dem des ein eine und oder mit von vom zu zum zur im in am an auf fuer bei the of and a'.split(
    ' ',
  ),
);

/** Edit distance (a swap of neighbours counts once), cut off above `max`. */
function distance(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let before: number[] = [];
  let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      const same = a[i - 1] === b[j - 1];
      let cost = Math.min(previous[j]! + 1, row[j - 1]! + 1, previous[j - 1]! + (same ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        cost = Math.min(cost, before[j - 2]! + 1);
      }
      row.push(cost);
    }
    before = previous;
    previous = row;
  }
  return previous[b.length]!;
}

interface Term {
  text: string;
  words: string[];
  stems: string[];
}

/** How well a query fits one term, 0 to 100. Deliberately generous. */
function scoreTerm(query: string, queryStem: string, term: Term): number {
  if (term.text === query) return 100;
  const { words, stems } = term;
  if (words.includes(query)) return 90;
  if (query.length < 3) return words.some((word) => word.startsWith(query)) ? 45 : 0;
  if (query.length >= 4 && stems.includes(queryStem)) return 82;
  if (term.text.startsWith(query)) return 80;
  if (words.some((word) => word.startsWith(query))) return 72;
  if (term.text.includes(query)) return 50;
  // Compounds: "Kindernotfall" finds "Notfall" and "Kinder"; the larger the shared part the better.
  let part = 0;
  words.forEach((word, i) => {
    const root = stems[i]!;
    if (word.length < 4 || root.length >= queryStem.length) return;
    const inside = root.length >= 5 && queryStem.includes(root);
    if (inside || queryStem.startsWith(root) || queryStem.endsWith(root)) {
      part = Math.max(part, 40 + (25 * root.length) / queryStem.length);
    }
  });
  if (part > 0) return part;
  // Typing errors. Short words are left out, they are all alike.
  if (query.length >= 5) {
    const max = query.length >= 8 ? 2 : 1;
    let nearest = max + 1;
    for (const word of words) {
      if (word.length >= 4) nearest = Math.min(nearest, distance(query, word, max));
    }
    if (nearest <= max) return query.length >= 6 && nearest === 1 ? 60 : 42;
  }
  return 0;
}

export function createIconIndex(data: IconIndexData): IconIndex {
  const entries = data.icons.map(([pack, name, label, categories]): IconEntry => ({
    pack,
    name,
    label,
    categories: categories.map((c) => CATEGORY_IDS[c]!),
  }));
  const terms = data.terms.map((text): Term => {
    const words = text.split(' ');
    return { text, words, stems: words.map(stem) };
  });
  const byRef = new Map(entries.map((entry) => [`${entry.pack}:${entry.name}`, entry]));
  const fits = (entry: IconEntry, { pack, category }: SearchOptions) =>
    (!pack || entry.pack === pack) && (!category || entry.categories.includes(category));

  /** Best score per icon for one word (or the whole phrase). */
  function scoreIcons(query: string): Float64Array {
    const queryStem = stem(query);
    const termScores = terms.map((term) => scoreTerm(query, queryStem, term));
    const scores = new Float64Array(entries.length);
    data.icons.forEach((row, i) => {
      let best = 0;
      LEVEL_WEIGHT.forEach((weight, level) => {
        for (const term of row[4 + level] as number[]) {
          best = Math.max(best, termScores[term]! * weight);
        }
      });
      scores[i] = best;
    });
    return scores;
  }

  return {
    entries,
    get: (pack, name) => byRef.get(`${pack}:${name}`),
    browse(options = {}) {
      const found = entries.filter((entry) => fits(entry, options));
      // Letters, arrows and shapes are rarely what a deck needs: they come last.
      const plainSymbol = (entry: IconEntry) => entry.categories.every((c) => c === 'symbols');
      return [...found.filter((e) => !plainSymbol(e)), ...found.filter(plainSymbol)];
    },
    search(query, options = {}) {
      const phrase = fold(query);
      if (phrase === '') return { best: [], more: [] };
      const all = phrase.split(' ');
      const meaningful = all.filter((word) => !FILLER.has(word));
      const words = meaningful.length > 0 ? meaningful : all;
      const whole = scoreIcons(phrase);
      const single = words.length > 1 ? words.map(scoreIcons) : [];
      const ranked: { entry: IconEntry; score: number }[] = [];
      entries.forEach((entry, i) => {
        if (!fits(entry, options)) return;
        let score = whole[i]!;
        if (single.length > 0) {
          const hits = single.map((scores) => scores[i]!);
          const sum = hits.reduce((a, b) => a + b, 0) / hits.length;
          // All words together beat one word alone, but one word is still shown further down.
          const part = hits.every((hit) => hit > 0) ? sum : Math.max(...hits) * 0.6;
          score = Math.max(score, part);
        }
        if (score > 0) ranked.push({ entry, score });
      });
      ranked.sort((a, b) => b.score - a.score || a.entry.label.length - b.entry.label.length);
      const best = ranked.filter((r) => r.score >= BEST_FROM).map((r) => r.entry);
      const more = ranked.filter((r) => r.score < BEST_FROM).map((r) => r.entry);
      return { best, more };
    },
  };
}
