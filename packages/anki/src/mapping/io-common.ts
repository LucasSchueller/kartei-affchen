import {
  basicType,
  generateCardsChecked,
  imageOcclusionType,
  parseFields,
  type IoFields,
  type Mask,
} from '@kartei/card-types';
import type { Id } from '@kartei/core';
import type { BundleNote } from '@kartei/format';
import type { AnkiCard, AnkiNote, AnkiNotetype } from '../types.js';
import { templateExternalId, noteIdFor } from './ids.js';
import { bundleNote, cardsAndLogs, extraOf, REVIEW_TAG, type NoteContext } from './notes.js';
import type { ResolvedMedia } from './types.js';

/** The stored image of an occlusion note, with the size of the original file. */
export interface IoImage {
  mediaId: Id;
  width: number;
  height: number;
  originalWidth: number;
  originalHeight: number;
}

/** First image of a field that was resolved with a usable size; null if there is none. */
export function imageOf(resolved: readonly ResolvedMedia[]): IoImage | null {
  for (const r of resolved) {
    if (!r.mime.startsWith('image/') || !(r.width && r.height)) continue;
    return {
      mediaId: r.mediaId,
      width: r.width,
      height: r.height,
      originalWidth: r.originalWidth ?? r.width,
      originalHeight: r.originalHeight ?? r.height,
    };
  }
  return null;
}

/** Anki's mask colour, only when it is a plain hex colour. */
export function colorOf(fill: string | undefined): string | undefined {
  return fill && /^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(fill) ? fill : undefined;
}

/** Builds and checks image occlusion fields; null if `validate` finds anything. */
export function ioFields(raw: {
  image: IoImage;
  mode: IoFields['mode'];
  masks: Mask[];
  header: string;
}): IoFields | null {
  const fields = parseFields(
    imageOcclusionType,
    {
      image: { mediaId: raw.image.mediaId, width: raw.image.width, height: raw.image.height },
      mode: raw.mode,
      masks: raw.masks,
      ...(raw.header !== '' ? { header: raw.header } : {}),
    },
    1,
  );
  return imageOcclusionType.validate(fields).length === 0 ? fields : null;
}

/**
 * Fallback for an occlusion note that cannot be taken over (unreadable mask file, missing
 * image, a field with history but no shapes): one basic note per Anki card with header and
 * image on the front, the field number on the back, all other fields in `extra` and the review
 * tag (ADR 0015 sections 4 and 5). The history of every card is kept.
 */
export async function ioFallback(
  nt: AnkiNotetype,
  note: AnkiNote,
  cards: readonly AnkiCard[],
  parts: {
    header?: number;
    image?: number;
    skip: ReadonlySet<number>;
    fieldNumber(c: AnkiCard): number;
  },
  ctx: NoteContext,
  nowMs: number,
): Promise<BundleNote[]> {
  const out: BundleNote[] = [];
  const tags = note.tags.includes(REVIEW_TAG) ? note.tags : [...note.tags, REVIEW_TAG];
  const field = async (i: number | undefined) =>
    i === undefined
      ? { markdown: '', media: [] as Id[] }
      : ctx.converter.convert(note.fields[i] ?? '');
  const header = await field(parts.header);
  const image = await field(parts.image);
  const extra = await extraOf(nt, note, parts.skip, ctx);
  const front =
    [header.markdown, image.markdown].filter((s) => s !== '').join('\n\n') || '[Bild fehlt]';
  for (const card of cards) {
    const externalId = templateExternalId(note.guid, card.ord);
    const noteId = noteIdFor(externalId);
    const fields = parseFields(
      basicType,
      { front, back: `Feld ${parts.fieldNumber(card)}`, reverse: false },
      1,
    );
    const specs = generateCardsChecked(basicType, fields);
    const cl = cardsAndLogs(noteId, [card], specs, () => 'fwd', ctx);
    if (!cl) throw new Error('fallback card without key');
    const deckId = ctx.deckOf(card).id;
    out.push(
      bundleNote({ noteId, externalId, deckId }, note, 'basic', fields, tags, extra.extra,
        [...header.media, ...image.media, ...extra.media], cl, nowMs),
    ); // prettier-ignore
    ctx.stats.notes.fallback++;
  }
  if (out.length > 0) {
    ctx.stats.io.fallback++;
    ctx.stats.fallbackByNotetype[nt.name] = (ctx.stats.fallbackByNotetype[nt.name] ?? 0) + 1;
  }
  return out;
}
