import { stripHighlights } from '@kartei/content';
import {
  isLeech,
  isMarked,
  REVIEW_NEEDED_FLAG,
  type Card,
  type Id,
  type IsoDateTime,
  type Note,
} from '@kartei/core';
import { studyDay, type DayOptions } from '@kartei/scheduler';
import { normalizeText, type CardStateFilter, type Query, type Term } from './parse.js';

export interface SearchItem {
  card: Card;
  note: Note;
  /** Result of {@link searchText} of the note; computed once per note by the caller. */
  text: string;
}

export interface SearchContext {
  now: IsoDateTime;
  day: DayOptions;
  /** Decks by id, for `stapel:`. */
  decks: ReadonlyMap<Id, { name: string; parentId: Id | null }>;
  /** Sources by id, for `quelle:`. */
  sources: ReadonlyMap<Id, { short: string }>;
}

const MEDIA_OR_ID = /(?:media:)?[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;

function collect(value: unknown, out: string[]): void {
  if (typeof value === 'string') out.push(value);
  else if (Array.isArray(value)) for (const v of value) collect(v, out);
  else if (value !== null && typeof value === 'object') {
    for (const v of Object.values(value)) collect(v, out);
  }
}

/** One text as a reader sees it: on one line, without marks, media and ids. */
function readable(text: string): string {
  return stripHighlights(text)
    .replace(MEDIA_OR_ID, ' ')
    .replace(/!\[([^\]]*)\]\(\s*\)/g, '$1')
    .replace(/^[ \t]*(?:[-*+]|#{1,6}|>)[ \t]+/gm, '')
    .replace(/\*\*/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * The searched texts of a note: its fields, extra and annotation. `fieldTexts` are the texts a
 * card type names itself (`searchTexts`); without them every string in the fields counts.
 */
function noteTexts(note: Note, fieldTexts?: readonly string[]): string[] {
  const out: string[] = [];
  collect(fieldTexts ?? note.fields, out);
  collect([note.extra, note.annotation], out);
  return out;
}

/** All text of a note that free text searches: its fields (any card type), extra, note, tags. */
export function searchText(note: Note, fieldTexts?: readonly string[]): string {
  return normalizeText([...noteTexts(note, fieldTexts), ...note.tags].map(readable).join('\n'));
}

/** The place of a note that a search found, for the list of hits. */
export interface Snippet {
  before: string;
  match: string;
  after: string;
}

const BEFORE = 24;
const AFTER = 80;

/** Cuts at a space near the wanted place, so that no word is torn apart. */
function start(text: string, at: number): string {
  if (at <= BEFORE) return text.slice(0, at);
  const space = text.lastIndexOf(' ', at - BEFORE);
  return `…${text.slice(space + 1, at)}`;
}

function end(text: string, from: number): string {
  if (text.length - from <= AFTER) return text.slice(from);
  const space = text.lastIndexOf(' ', from + AFTER);
  return `${text.slice(from, space > from ? space : from + AFTER)}…`;
}

/**
 * Why a note was found: the place of the first searched word that `title` does not show already.
 * Undefined when the title says it all, or when only tags or filters matched.
 */
export function findSnippet(
  query: Query,
  note: Note,
  title: string,
  fieldTexts?: readonly string[],
): Snippet | undefined {
  const shown = normalizeText(title);
  const texts = noteTexts(note, fieldTexts).map((text) => readable(text).normalize('NFC'));
  for (const term of query.terms) {
    if (term.kind !== 'text' || term.negated || shown.includes(term.value)) continue;
    for (const text of texts) {
      const lower = normalizeText(text);
      const at = lower.indexOf(term.value);
      if (at < 0) continue;
      // a few letters change their length in lower case; then the place cannot be marked exactly
      if (lower.length !== text.length) return { before: end(text, 0), match: '', after: '' };
      const to = at + term.value.length;
      return { before: start(text, at), match: text.slice(at, to), after: end(text, to) };
    }
  }
  return undefined;
}

export function isBuriedAt(card: Card, now: IsoDateTime): boolean {
  return card.buriedUntil !== undefined && Date.parse(card.buriedUntil) > Date.parse(now);
}

/** Due in the current study day (or overdue). New, suspended and buried cards are not due. */
export function isDueToday(card: Card, now: IsoDateTime, day: DayOptions): boolean {
  const s = card.schedule;
  if (s.status === 'new' || s.state === 0) return false;
  if (card.suspended || isBuriedAt(card, now)) return false;
  return studyDay(s.due, day) <= studyDay(now, day);
}

export function hasState(card: Card, state: CardStateFilter, now: IsoDateTime): boolean {
  const s = card.schedule.state;
  switch (state) {
    case 'new':
      return s === 0;
    case 'learning':
      return s === 1 || s === 3;
    case 'review':
      return s === 2;
    case 'suspended':
      return card.suspended;
    case 'buried':
      return isBuriedAt(card, now);
    case 'leech':
      return isLeech(card);
    case 'flagged':
      return card.flags?.includes(REVIEW_NEEDED_FLAG) ?? false;
    case 'marked':
      return isMarked(card);
  }
}

/** Whether the deck or one of its ancestors has the name (or the full `A::B` path). */
function inDeck(deckId: Id, value: string, decks: SearchContext['decks']): boolean {
  const names: string[] = [];
  const seen = new Set<Id>();
  let id: Id | null = deckId;
  while (id !== null && !seen.has(id)) {
    seen.add(id);
    const deck = decks.get(id);
    if (!deck) break;
    names.unshift(normalizeText(deck.name));
    id = deck.parentId;
  }
  return names.some((name, i) => name === value || names.slice(0, i + 1).join('::') === value);
}

function matchTerm(term: Term, item: SearchItem, ctx: SearchContext): boolean {
  const { card, note } = item;
  switch (term.kind) {
    case 'text':
      return item.text.includes(term.value);
    case 'tag':
      return note.tags.some((t) => {
        const tag = normalizeText(t);
        return tag === term.value || tag.startsWith(`${term.value}::`);
      });
    case 'tier':
      return note.tier === term.value;
    case 'type':
      return normalizeText(note.type) === term.value;
    case 'deck':
      return inDeck(note.deckId, term.value, ctx.decks);
    case 'source':
      return note.sources.some((ref) => {
        const source = ctx.sources.get(ref.sourceId);
        return source !== undefined && normalizeText(source.short) === term.value;
      });
    case 'due':
      return isDueToday(card, ctx.now, ctx.day);
    case 'state':
      return hasState(card, term.value, ctx.now);
  }
}

/** All terms must hold; a negated term must not. */
export function matchCard(query: Query, item: SearchItem, ctx: SearchContext): boolean {
  return query.terms.every((term) => matchTerm(term, item, ctx) !== term.negated);
}
