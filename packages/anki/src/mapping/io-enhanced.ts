/**
 * Notes of the add-on "Image Occlusion Enhanced" (ADR 0015 section 5). Checked against the
 * add-on's source (`ngen.py`): one Anki note per field, its "ID (hidden)" is
 * `<uuid>-<ao|oa>-<n>`; the "Original Mask" SVG has the size of the image, its last top-level
 * group is the mask layer and every mask node there carries the same id as its note.
 */
import {
  type CardSpec,
  generateCardsChecked,
  imageOcclusionType,
  type Mask,
} from '@kartei/card-types';
import type { Id } from '@kartei/core';
import type { BundleNote } from '@kartei/format';
import { v5 as uuidv5 } from 'uuid';
import type { AnkiCard, AnkiNote, AnkiNotetype } from '../types.js';
import { noteIdFor } from './ids.js';
import { imageOf, ioFallback, ioFields } from './io-common.js';
import { toMaskGeometry } from './io-geometry.js';
import {
  bundleNote,
  cardsAndLogs,
  extraOf,
  MediaResolveError,
  noteDeck,
  type NoteContext,
} from './notes.js';
import { readMaskItems, SvgError, type SvgMasks } from './svg-shapes.js';

export interface AddonId {
  uuid: string;
  mode: 'ao' | 'oa';
  n: number;
}

const ID_RE = /^(.+)-(ao|oa)-(\d+)$/;

/** Reads the add-on's note id (`<uuid>-<ao|oa>-<n>`), null if the field has another form. */
export function parseAddonId(value: string): AddonId | null {
  const m = ID_RE.exec(value.replace(/<[^<>]*>/g, '').trim());
  if (!m) return null;
  return { uuid: m[1] as string, mode: m[2] as 'ao' | 'oa', n: Number(m[3]) };
}

export const addonExternalId = (uuid: string): string => `anki-ioe:${uuid}`;
export const addonGroupId = (noteId: Id, n: number): Id => uuidv5(`ioe:${n}`, noteId);
const addonMaskId = (noteId: Id, n: number, i: number): Id => uuidv5(`ioe:${n}:${i}`, noteId);

/** Field roles of the add-on, by the names the add-on gives them. */
const ROLE = {
  id: 'ID (hidden)',
  header: 'Header',
  image: 'Image',
  question: 'Question Mask',
  answer: 'Answer Mask',
  original: 'Original Mask',
} as const;

export function addonFieldIndexes(nt: AnkiNotetype): Partial<Record<keyof typeof ROLE, number>> {
  const out: Partial<Record<keyof typeof ROLE, number>> = {};
  for (const [role, name] of Object.entries(ROLE) as [keyof typeof ROLE, string][]) {
    const ord = nt.fields.find((f) => f.name === name)?.ord;
    if (ord !== undefined) out[role] = ord;
  }
  return out;
}

/** File name of the first `<img src>` of a field (HTML and URL decoded). */
function imgName(html: string): string | undefined {
  const m = /<img[^>]*?\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(html);
  const raw = m ? (m[1] ?? m[2] ?? m[3]) : undefined;
  if (raw === undefined) return undefined;
  const text = raw
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}

export interface AddonMember {
  note: AnkiNote;
  cards: AnkiCard[];
  id: AddonId;
}

/** Reads the newest readable mask file of the group; null if none can be read. */
function masksOf(
  members: readonly AddonMember[],
  originalOrd: number | undefined,
  readFile: (name: string) => Uint8Array | null,
): SvgMasks | null {
  if (originalOrd === undefined) return null;
  const newest = [...members].sort((a, b) => b.note.modified - a.note.modified);
  const tried = new Set<string>();
  for (const m of newest) {
    const name = imgName(m.note.fields[originalOrd] ?? '');
    if (name === undefined || tried.has(name)) continue;
    tried.add(name);
    const bytes = readFile(name);
    if (!bytes) continue;
    try {
      return readMaskItems(new TextDecoder('utf-8', { fatal: false }).decode(bytes));
    } catch (e) {
      if (!(e instanceof SvgError)) throw e;
    }
  }
  return null;
}

async function mapGroup(
  nt: AnkiNotetype,
  members: readonly AddonMember[],
  ctx: NoteContext,
  nowMs: number,
  readFile: (name: string) => Uint8Array | null,
): Promise<BundleNote | null> {
  const idx = addonFieldIndexes(nt);
  const first = members[0] as AddonMember;
  const uuid = first.id.uuid;
  const externalId = addonExternalId(uuid);
  const noteId = noteIdFor(externalId);
  const io = ctx.stats.io;

  const svg = masksOf(members, idx.original, readFile);
  if (!svg) {
    io.svgUnreadable++;
    return null;
  }
  const imageField =
    idx.image === undefined
      ? null
      : await ctx.converter.convert(first.note.fields[idx.image] ?? '');
  const image = imageField ? imageOf(imageField.resolved) : null;
  if (!image) return null;
  // The mask canvas has the size of the original image.
  const W = svg.width > 0 ? svg.width : image.originalWidth;
  const H = svg.height > 0 ? svg.height : image.originalHeight;

  // Field number of every mask node: from its id where it is ours, else its position.
  const numbered = svg.items.map((item, i) => {
    const id = item.id === undefined ? null : parseAddonId(item.id);
    return { item, n: id && id.uuid === uuid ? id.n : i + 1 };
  });
  const groups = new Map<number, Mask[]>();
  for (const { item, n } of [...numbered].sort((a, b) => a.n - b.n)) {
    io.unsupportedShapes += item.skipped;
    io.textSkipped += item.textSkipped;
    if (groups.has(n)) continue; // duplicate number: keep the first node
    const masks: Mask[] = [];
    for (const shape of item.shapes) {
      const r = toMaskGeometry(shape.primitive, shape.transform, W, H);
      if (!r.geometry) {
        io.unsupportedShapes++;
        continue;
      }
      if (r.rotated) io.rotated++;
      if (r.clamped) io.clamped++;
      masks.push({
        id: addonMaskId(noteId, n, masks.length),
        ...r.geometry,
        group: addonGroupId(noteId, n),
      });
    }
    if (masks.length > 0) groups.set(n, masks);
  }
  const masks = [...groups.values()].flat();
  io.shapes += masks.length;

  const header =
    idx.header === undefined
      ? { markdown: '', media: [] as Id[] }
      : await ctx.converter.convert(first.note.fields[idx.header] ?? '');
  const fields = ioFields({
    image,
    mode: first.id.mode === 'ao' ? 'guessOneHideAll' : 'guessOneShowRest',
    masks,
    header: header.markdown,
  });
  if (!fields) return null;
  const specs: CardSpec[] = generateCardsChecked(imageOcclusionType, fields);

  const nOf = new Map(members.map((m) => [m.note.id, m.id.n]));
  const cards = members.flatMap((m) => m.cards);
  const deckId = noteDeck(cards, ctx);
  const cl = cardsAndLogs(
    noteId,
    cards,
    specs,
    (c) => {
      const n = nOf.get(c.noteId);
      return n !== undefined && groups.has(n) ? `s:${addonGroupId(noteId, n)}` : undefined;
    },
    ctx,
  );
  if (!cl) return null;

  // Tags are united, differing extra fields are joined without repeats.
  const skip = new Set(Object.values(idx));
  const extras: string[] = [];
  const media: Id[] = [image.mediaId, ...header.media];
  for (const m of members) {
    const e = await extraOf(nt, m.note, skip, ctx);
    if (e.extra !== '' && !extras.includes(e.extra)) extras.push(e.extra);
    media.push(...e.media);
  }
  const tags = [...new Set(members.flatMap((m) => m.note.tags))];
  const source: AnkiNote = {
    ...first.note,
    modified: Math.max(...members.map((m) => m.note.modified)),
  };
  ctx.stats.notes.imageOcclusion++;
  io.addonGroups++;
  io.addonNotes += members.length;
  return bundleNote({ noteId, externalId, deckId }, source, 'image-occlusion', fields, tags,
    extras.join('\n\n'), media, cl, nowMs); // prettier-ignore
}

/**
 * Maps all add-on notes of one `<uuid>` (sorted by Anki note id) to one occlusion note with one
 * card per field and its history. If the group cannot be taken over, every Anki note goes the
 * fallback way with its image, so no history is lost.
 */
export async function mapAddonGroup(
  nt: AnkiNotetype,
  members: readonly AddonMember[],
  ctx: NoteContext,
  nowMs: number,
  readFile: (name: string) => Uint8Array | null,
): Promise<BundleNote[]> {
  const snapshot = structuredClone({ stats: ctx.stats, revlog: ctx.revlogStats });
  try {
    const note = await mapGroup(nt, members, ctx, nowMs, readFile);
    if (note) return [note];
  } catch (e) {
    if (e instanceof MediaResolveError) throw e;
    Object.assign(ctx.stats, snapshot.stats);
    Object.assign(ctx.revlogStats, snapshot.revlog);
    ctx.stats.notes.errors++;
    return addonFallback(nt, members, ctx, nowMs);
  }
  const svgUnreadable = ctx.stats.io.svgUnreadable;
  Object.assign(ctx.stats, snapshot.stats);
  Object.assign(ctx.revlogStats, snapshot.revlog);
  ctx.stats.io.svgUnreadable = svgUnreadable;
  return addonFallback(nt, members, ctx, nowMs);
}

export async function addonFallback(
  nt: AnkiNotetype,
  members:
    readonly AddonMember[] | readonly { note: AnkiNote; cards: AnkiCard[]; id: AddonId | null }[],
  ctx: NoteContext,
  nowMs: number,
): Promise<BundleNote[]> {
  const idx = addonFieldIndexes(nt);
  const out: BundleNote[] = [];
  for (const m of members) {
    out.push(
      ...(await ioFallback(nt, m.note, m.cards, {
        ...(idx.header === undefined ? {} : { header: idx.header }),
        ...(idx.image === undefined ? {} : { image: idx.image }),
        skip: new Set(Object.values(idx)),
        fieldNumber: () => m.id?.n ?? 1,
      }, ctx, nowMs)),
    ); // prettier-ignore
  }
  return out;
}
