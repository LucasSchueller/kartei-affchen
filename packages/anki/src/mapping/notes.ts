import {
  basicType,
  clozeType,
  generateCardsChecked,
  parseFields,
  type CardSpec,
} from '@kartei/card-types';
import { cardIdFor, type Id } from '@kartei/core';
import { htmlToMarkdown, type HtmlDropped } from '@kartei/content';
import type { BundleCard, BundleLog, BundleNote } from '@kartei/format';
import type { AnkiCard, AnkiNote, AnkiNotetype, AnkiRevlogEntry } from '../types.js';
import { conditionOnlyFields, type NotetypeClass } from './classify.js';
import { noteExternalId, noteIdFor, splitOriginOf, templateExternalId } from './ids.js';
import { mapRevlog, type RevlogStats } from './revlog.js';
import { renderTemplate, templateRefs } from './template.js';
import { ioFallback } from './io-common.js';
import { mapNativeOcclusion, nativeFieldIndexes } from './io-native.js';
import type { AnkiMappingStats, MediaResolver, ResolvedMedia } from './types.js';

/** Tag of notes that went the fallback way; an ordinary user tag (ADR 0015 section 4). */
/** Typical values of switch fields like "add reverse". */
const SWITCH_RE = /^[\p{L}\p{N}]{0,3}$/u;

export const REVIEW_TAG = 'Anki-Import::Prüfen';

/**
 * Raise when the same field HTML gives better Markdown than before, so importing the same file
 * again updates notes that were not edited (ADR 0024). 2: coloured highlights.
 */
export const CONVERTER_VERSION = 2;

const FLAGS = [
  'anki:red',
  'anki:orange',
  'anki:green',
  'anki:blue',
  'anki:pink',
  'anki:turquoise',
  'anki:purple',
];

/** Thrown by the media resolver: storage problems stop the import instead of degrading notes. */
export class MediaResolveError extends Error {
  constructor(cause: unknown) {
    super('Media resolver failed', { cause });
    this.name = 'MediaResolveError';
  }
}

/** Converts field HTML to Markdown and resolves media once per name for the whole collection. */
export class FieldConverter {
  private readonly cache = new Map<string, Promise<ResolvedMedia | null>>();
  /** Every media name a converted field referred to. */
  readonly referenced = new Set<string>();
  private readonly missing = new Set<string>();
  private readonly svg = new Set<string>();
  readonly dropped: HtmlDropped = {
    color: 0,
    font: 0,
    underline: 0,
    script: 0,
    unknownTag: 0,
    svg: 0,
  };

  constructor(private readonly resolver: MediaResolver) {}

  private resolve(name: string): Promise<ResolvedMedia | null> {
    let p = this.cache.get(name);
    if (!p) {
      // Also a synchronous throw of the resolver stops the run instead of degrading a note.
      p = Promise.resolve()
        .then(() => this.resolver.resolve(name))
        .catch((e: unknown) => {
          throw new MediaResolveError(e);
        });
      this.cache.set(name, p);
    }
    return p;
  }

  async convert(
    html: string,
  ): Promise<{ markdown: string; media: Id[]; resolved: ResolvedMedia[] }> {
    const ids = new Map<string, ResolvedMedia>();
    if (/<img|\[sound:/i.test(html)) {
      // First pass only collects the names the converter asks for (decoded, then raw).
      const asked = new Set<string>();
      htmlToMarkdown(html, {
        resolveMedia: (n) => {
          asked.add(n);
          return null;
        },
      });
      for (const name of asked) {
        const r = await this.resolve(name);
        if (r) ids.set(name, r);
      }
    }
    const used = new Set<string>();
    const resolved: ResolvedMedia[] = [];
    const res = htmlToMarkdown(html, {
      resolveMedia: (n) => {
        const r = ids.get(n);
        if (r === undefined) return null;
        this.referenced.add(n);
        if (!used.has(r.mediaId)) resolved.push(r);
        used.add(r.mediaId);
        return r.mediaId;
      },
    });
    for (const k of Object.keys(this.dropped) as (keyof HtmlDropped)[])
      this.dropped[k] += res.dropped[k];
    for (const n of res.missingMedia) {
      this.referenced.add(n);
      (/\.svg$/i.test(n) ? this.svg : this.missing).add(n);
    }
    return { markdown: res.markdown, media: [...used], resolved };
  }

  get mediaStats(): AnkiMappingStats['media'] {
    const resolved = new Set<string>();
    for (const n of this.referenced) if (!this.missing.has(n) && !this.svg.has(n)) resolved.add(n);
    return {
      referenced: this.referenced.size,
      resolved: resolved.size,
      missing: this.missing.size,
      svg: this.svg.size,
      unused: 0,
    };
  }
}

export interface NoteContext {
  converter: FieldConverter;
  /** Local deck id and Anki deck name of the deck a card counts for (filtered decks resolved). */
  deckOf(card: AnkiCard): { id: Id; name: string };
  revlogOf(cardId: number): readonly AnkiRevlogEntry[];
  stats: AnkiMappingStats;
  revlogStats: RevlogStats;
}

interface Parts {
  extra: string;
  media: Id[];
}

const escapeName = (s: string): string => s.replace(/[\\*_[\]`<>#|~]/g, '\\$&');

/** Non-empty fields that are not mapped elsewhere: one paragraph each, `**Name:** content`. */
export async function extraOf(
  nt: AnkiNotetype,
  note: AnkiNote,
  skip: ReadonlySet<number>,
  ctx: NoteContext,
): Promise<Parts> {
  const flags = conditionOnlyFields(nt);
  const parts: { name: string; md: string }[] = [];
  const media: Id[] = [];
  for (const f of nt.fields) {
    if (skip.has(f.ord)) continue;
    const html = note.fields[f.ord] ?? '';
    if (html.trim() === '') continue;
    // A field used only as a condition is a switch ("y", "1"): skip that, keep real content.
    if (flags.has(f.name) && SWITCH_RE.test(html.replace(/<[^<>]*>/g, '').trim())) continue;
    const r = await ctx.converter.convert(html);
    if (r.markdown === '') continue;
    parts.push({ name: f.name, md: r.markdown });
    media.push(...r.media);
  }
  const extra =
    parts.length === 1
      ? (parts[0] as { md: string }).md
      : parts.map((p) => `**${escapeName(p.name)}:** ${p.md}`).join('\n\n');
  return { extra, media };
}

function createdAtOf(note: AnkiNote, nowMs: number): string | undefined {
  // Anki note ids are creation times in milliseconds; small ids (tests, very old decks) are not.
  return note.id > 1_000_000_000_000 && note.id < nowMs + 86_400_000
    ? new Date(note.id).toISOString()
    : undefined;
}

function flagsOf(card: AnkiCard): string[] | undefined {
  const f = card.flags & 7;
  return f > 0 ? [FLAGS[f - 1] as string] : undefined;
}

/**
 * Cards and logs for the Anki cards that have a counterpart (`keyOf`); cards without one and
 * without reviews are counted as empty. `null` if a card without counterpart has reviews (e.g. a
 * nested cloze): the note must go the fallback way so no history is lost.
 */
export function cardsAndLogs(
  noteId: Id,
  ankiCards: readonly AnkiCard[],
  specs: readonly CardSpec[],
  keyOf: (c: AnkiCard) => string | undefined,
  ctx: NoteContext,
): { cards: BundleCard[]; logs: BundleLog[] } | null {
  const byKey = new Map(specs.map((s) => [s.key, s]));
  const cards: BundleCard[] = [];
  const logs: BundleLog[] = [];
  for (const c of ankiCards) {
    const key = keyOf(c);
    const spec = key === undefined ? undefined : byKey.get(key);
    const revlog = ctx.revlogOf(c.id);
    if (!spec) {
      if (revlog.some((e) => e.ease !== 0)) return null;
      ctx.stats.cards.empty++;
      ctx.stats.logs.ofEmptyCards += revlog.filter((e) => e.ease !== 0).length;
      continue;
    }
    const id = cardIdFor(noteId, spec.key);
    const flags = flagsOf(c);
    cards.push({
      id,
      key: spec.key,
      ordinal: spec.ordinal,
      suspended: c.queue === -1,
      ...(flags ? { flags } : {}),
    });
    countCard(c, revlog, ctx);
    logs.push(...mapRevlog(revlog, id, ctx.revlogStats));
  }
  return { cards, logs };
}

function countCard(c: AnkiCard, revlog: readonly AnkiRevlogEntry[], ctx: NoteContext): void {
  const s = ctx.stats.cards;
  s.mapped++;
  if (c.queue === -1) s.suspended++;
  if (c.queue === -2 || c.queue === -3) s.buriedIgnored++;
  if (c.flags & 7) s.flagged++;
  if (c.type !== 0 && !revlog.some((e) => e.ease !== 0)) s.stateWithoutHistory++;
  // New in Anki but with counted reviews: an old "forget" that left no revlog entry.
  if (
    c.type === 0 &&
    revlog.some((e) => e.ease !== 0) &&
    !revlog.some((e) => e.ease === 0 && e.interval === 0)
  ) {
    s.newWithHistory++;
  }
}

export interface Target {
  noteId: Id;
  externalId: string;
  deckId: Id;
}

export function bundleNote(
  t: Target,
  note: AnkiNote,
  type: 'basic' | 'cloze' | 'image-occlusion',
  fields: Record<string, unknown>,
  tags: string[],
  extra: string,
  media: Id[],
  cl: { cards: BundleCard[]; logs: BundleLog[] },
  nowMs: number,
): BundleNote {
  const createdAt = createdAtOf(note, nowMs);
  const partOf = splitOriginOf(t.externalId);
  return {
    ...(partOf !== undefined ? { partOf } : {}),
    update: 'ifSourceChanged',
    note: {
      id: t.noteId,
      deckId: t.deckId,
      type,
      typeVersion: 1,
      fields,
      tags,
      tier: 'kern',
      sources: [],
      externalId: t.externalId,
      ...(extra !== '' ? { extra } : {}),
      ...(createdAt ? { createdAt } : {}),
      import: { origin: 'anki', ankiModified: note.modified, converter: CONVERTER_VERSION },
    },
    cards: cl.cards,
    logs: cl.logs,
    media: [...new Set(media)],
  };
}

/** Deck of the note: the deck of its first card, like Anki's browser shows it. */
export function noteDeck(cards: readonly AnkiCard[], ctx: NoteContext): Id {
  const first = cards[0] as AnkiCard;
  const deck = ctx.deckOf(first).id;
  for (const c of cards) if (ctx.deckOf(c).id !== deck) ctx.stats.cards.otherDeck++;
  return deck;
}

async function mapBasic(
  nt: AnkiNotetype,
  note: AnkiNote,
  cls: Extract<NotetypeClass, { kind: 'basic' }>,
  cards: readonly AnkiCard[],
  ctx: NoteContext,
  nowMs: number,
): Promise<BundleNote[] | null> {
  const externalId = noteExternalId(note.guid);
  const noteId = noteIdFor(externalId);
  const front = await ctx.converter.convert(note.fields[cls.front] ?? '');
  const back = await ctx.converter.convert(note.fields[cls.back] ?? '');
  // Further answer fields (e.g. images) are part of the answer in Anki: append them to the back.
  const answerParts = [back];
  for (const ord of cls.answerExtras ?? []) {
    answerParts.push(await ctx.converter.convert(note.fields[ord] ?? ''));
  }
  const backMarkdown = answerParts
    .map((p) => p.markdown)
    .filter((md) => md !== '')
    .join('\n\n');
  const reverse = cls.reverseTemplate && cards.some((c) => c.ord === 1);
  const fields = parseFields(basicType, { front: front.markdown, back: backMarkdown, reverse }, 1);
  const specs = generateCardsChecked(basicType, fields);
  const extra = await extraOf(
    nt,
    note,
    new Set([cls.front, cls.back, ...(cls.answerExtras ?? [])]),
    ctx,
  );
  const deckId = noteDeck(cards, ctx);
  const cl = cardsAndLogs(
    noteId,
    cards,
    specs,
    (c) => (c.ord === 0 ? 'fwd' : c.ord === 1 ? 'rev' : undefined),
    ctx,
  );
  if (!cl) return null;
  ctx.stats.notes.basic++;
  return [
    bundleNote({ noteId, externalId, deckId }, note, 'basic', fields, note.tags, extra.extra,
      [...front.media, ...answerParts.flatMap((p) => p.media), ...extra.media], cl, nowMs),
  ]; // prettier-ignore
}

async function mapCloze(
  nt: AnkiNotetype,
  note: AnkiNote,
  cls: Extract<NotetypeClass, { kind: 'cloze' }>,
  cards: readonly AnkiCard[],
  ctx: NoteContext,
  nowMs: number,
): Promise<BundleNote[] | null> {
  const externalId = noteExternalId(note.guid);
  const noteId = noteIdFor(externalId);
  const text = await ctx.converter.convert(note.fields[cls.textField] ?? '');
  const fields = parseFields(clozeType, { text: text.markdown, mode: 'perCloze' }, 1);
  const specs = generateCardsChecked(clozeType, fields);
  // Without any cloze the note would have no card: keep it (and its history) the fallback way.
  if (specs.length === 0) return null;
  const extra = await extraOf(nt, note, new Set([cls.textField]), ctx);
  const deckId = noteDeck(cards, ctx);
  const cl = cardsAndLogs(noteId, cards, specs, (c) => `c${c.ord + 1}`, ctx);
  if (!cl) return null;
  ctx.stats.notes.cloze++;
  return [
    bundleNote({ noteId, externalId, deckId }, note, 'cloze', fields, note.tags, extra.extra,
      [...text.media, ...extra.media], cl, nowMs),
  ]; // prettier-ignore
}

const ANSWER_RULE = /^\s*<hr[^>]*\bid\s*=\s*["']?answer["']?[^>]*>/i;

/**
 * Fallback (ADR 0015 section 4): one basic note per template that has an Anki card, with the
 * rendered question and answer, the remaining fields in `extra` and the review tag.
 */
async function mapFallback(
  nt: AnkiNotetype,
  note: AnkiNote,
  cards: readonly AnkiCard[],
  ctx: NoteContext,
  nowMs: number,
): Promise<BundleNote[]> {
  const out: BundleNote[] = [];
  const values = new Map(nt.fields.map((f) => [f.name, note.fields[f.ord] ?? '']));
  const tags = note.tags.includes(REVIEW_TAG) ? note.tags : [...note.tags, REVIEW_TAG];
  for (const card of cards) {
    // A cloze notetype has one template for all its cards.
    const tpl =
      nt.kind === 'cloze' ? nt.templates[0] : nt.templates.find((t) => t.ord === card.ord);
    if (!tpl) {
      ctx.stats.cards.empty++;
      ctx.stats.logs.ofEmptyCards += ctx.revlogOf(card.id).filter((e) => e.ease !== 0).length;
      continue;
    }
    const deck = ctx.deckOf(card);
    const render = { fields: values, tags: note.tags, deck: deck.name };
    const q = renderTemplate(tpl.questionFormat, render);
    const a = renderTemplate(tpl.answerFormat, { ...render, frontSide: '' }).replace(
      ANSWER_RULE,
      '',
    );
    const front = await ctx.converter.convert(q);
    const back = await ctx.converter.convert(a);
    const shown = new Set([
      ...templateRefs(tpl.questionFormat, 'question').shown,
      ...templateRefs(tpl.answerFormat, 'answer').shown,
    ]);
    const skip = new Set(nt.fields.filter((f) => shown.has(f.name)).map((f) => f.ord));
    const extra = await extraOf(nt, note, skip, ctx);
    const externalId = templateExternalId(note.guid, card.ord);
    const noteId = noteIdFor(externalId);
    const fields = parseFields(
      basicType,
      { front: front.markdown, back: back.markdown, reverse: false },
      1,
    );
    const specs = generateCardsChecked(basicType, fields);
    const cl = cardsAndLogs(noteId, [card], specs, () => 'fwd', ctx);
    if (!cl) throw new Error('fallback card without key');
    out.push(
      bundleNote({ noteId, externalId, deckId: deck.id }, note, 'basic', fields, tags, extra.extra,
        [...front.media, ...back.media, ...extra.media], cl, nowMs),
    ); // prettier-ignore
    ctx.stats.notes.fallback++;
  }
  if (out.length > 0) {
    ctx.stats.fallbackByNotetype[nt.name] = (ctx.stats.fallbackByNotetype[nt.name] ?? 0) + 1;
  }
  return out;
}

/**
 * Maps one Anki note with its cards (sorted by `ord`). A note that fails its regular mapping
 * goes the fallback way; only media resolver failures propagate.
 */
export async function mapNote(
  nt: AnkiNotetype,
  cls: NotetypeClass,
  note: AnkiNote,
  cards: readonly AnkiCard[],
  ctx: NoteContext,
  nowMs: number,
): Promise<BundleNote[]> {
  if (cards.length === 0) {
    ctx.stats.notes.skippedNoCards++;
    return [];
  }
  if (cls.kind === 'imageOcclusionAddon') {
    // Add-on notes are merged per group by the caller; this is a single note without one.
    throw new Error('add-on occlusion notes are mapped per group');
  }
  if (cls.kind === 'imageOcclusion') {
    const snapshot = structuredClone({ stats: ctx.stats, revlog: ctx.revlogStats });
    try {
      const r = await mapNativeOcclusion(nt, note, cards, ctx, nowMs);
      if (r) return r;
      Object.assign(ctx.stats, snapshot.stats);
      Object.assign(ctx.revlogStats, snapshot.revlog);
    } catch (e) {
      if (e instanceof MediaResolveError) throw e;
      Object.assign(ctx.stats, snapshot.stats);
      Object.assign(ctx.revlogStats, snapshot.revlog);
      ctx.stats.notes.errors++;
    }
    const idx = nativeFieldIndexes(nt);
    try {
      return await ioFallback(nt, note, cards, {
        image: idx.image,
        ...(idx.header === undefined ? {} : { header: idx.header }),
        skip: new Set([idx.occlusions, idx.image, ...(idx.header === undefined ? [] : [idx.header])]),
        fieldNumber: (c) => c.ord + 1,
      }, ctx, nowMs); // prettier-ignore
    } catch (e) {
      if (e instanceof MediaResolveError) throw e;
      ctx.stats.notes.skippedError++;
      return [];
    }
  }
  if (cls.kind === 'basic' || cls.kind === 'cloze') {
    // Counters are restored if the regular way fails half-way and the fallback takes over.
    const snapshot = structuredClone({ stats: ctx.stats, revlog: ctx.revlogStats });
    try {
      const r = cls.kind === 'basic'
        ? await mapBasic(nt, note, cls, cards, ctx, nowMs)
        : await mapCloze(nt, note, cls, cards, ctx, nowMs); // prettier-ignore
      if (r) return r;
      Object.assign(ctx.stats, snapshot.stats);
      Object.assign(ctx.revlogStats, snapshot.revlog);
    } catch (e) {
      if (e instanceof MediaResolveError) throw e;
      Object.assign(ctx.stats, snapshot.stats);
      Object.assign(ctx.revlogStats, snapshot.revlog);
      ctx.stats.notes.errors++;
    }
  }
  try {
    return await mapFallback(nt, note, cards, ctx, nowMs);
  } catch (e) {
    if (e instanceof MediaResolveError) throw e;
    ctx.stats.notes.skippedError++;
    return [];
  }
}
