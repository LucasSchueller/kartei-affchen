/**
 * Anki's built-in image occlusion (Anki 23.10 and later, ADR 0015 section 5). Checked against
 * Anki's source (`rslib/src/image_occlusion`, `ts/routes/image-occlusion/shapes`):
 * - The occlusion field holds `{{c<n>[,<m>…]::image-occlusion:<shape>:<name>=<value>:…}}`;
 *   values escape `\` and `:` with a backslash. Text labels get ordinal 0.
 * - Coordinates are fractions of the image; rect `left/top/width/height`, ellipse
 *   `left/top/rx/ry` (top-left corner of its box), polygon `points` moved so their top-left is
 *   `left/top`.
 * - `angle` is stored in steps of 1/10000 turn; rect and ellipse turn around `left/top` in
 *   pixels, polygons ignore it.
 * - `oi=1` ("occlude inactive") hides the other fields on the question as well.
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
import { noteExternalId, noteIdFor } from './ids.js';
import { colorOf, imageOf, ioFields } from './io-common.js';
import { IDENTITY, multiply, rotation, toMaskGeometry, type Primitive } from './io-geometry.js';
import { bundleNote, cardsAndLogs, extraOf, noteDeck, type NoteContext } from './notes.js';

/** One shape of the occlusion field. */
export interface OcclusionShape {
  ordinals: number[];
  shape: string;
  props: Record<string, string>;
}

const ANGLE_STEPS = 10_000;

/** Splits on `:` that is not escaped and removes the escapes. */
function splitProps(text: string): string[] {
  const out: string[] = [];
  let cur = '';
  for (let i = 0; i < text.length; i++) {
    const ch = text[i] as string;
    if (ch === '\\' && i + 1 < text.length) {
      cur += text[++i];
    } else if (ch === ':') {
      out.push(cur);
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur);
  return out;
}

/** Reads every `image-occlusion` cloze of the occlusion field, in field order. */
export function parseOcclusions(field: string): OcclusionShape[] {
  const out: OcclusionShape[] = [];
  const open = /\{\{c([\d,]+)::image-occlusion:/g;
  for (let m = open.exec(field); m; m = open.exec(field)) {
    let i = open.lastIndex;
    let body = '';
    // The cloze ends at the first unescaped `}}`.
    while (i < field.length && !(field[i] === '}' && field[i + 1] === '}')) {
      if (field[i] === '\\' && i + 1 < field.length) body += field[i++];
      body += field[i++];
    }
    if (i >= field.length) break;
    open.lastIndex = i + 2;
    const [shape = '', ...rest] = splitProps(body);
    const props: Record<string, string> = {};
    for (const p of rest) {
      const eq = p.indexOf('=');
      if (eq > 0) props[p.slice(0, eq)] = p.slice(eq + 1);
    }
    const ordinals = (m[1] as string)
      .split(',')
      .filter((s) => s !== '')
      .map(Number);
    out.push({ ordinals, shape, props });
  }
  return out;
}

const num = (v: string | undefined): number => {
  const n = Number(v);
  return v === undefined || v === '' || Number.isNaN(n) ? NaN : n;
};

function pointsOf(value: string | undefined): [number, number][] {
  return (value ?? '')
    .trim()
    .split(/\s+/)
    .filter((s) => s !== '')
    .map((p) => {
      const [x, y] = p.split(',');
      return [num(x), num(y)] as [number, number];
    })
    .filter(([x, y]) => Number.isFinite(x) && Number.isFinite(y));
}

/** Anki 23.10 stored pixels for a while: any coordinate above 1 means the note is in pixels. */
function inPixels(shapes: readonly OcclusionShape[]): boolean {
  for (const s of shapes) {
    if (s.shape === 'text') continue;
    const values = ['left', 'top', 'width', 'height', 'rx', 'ry'].map((k) => num(s.props[k]));
    values.push(...pointsOf(s.props.points).flat());
    if (values.some((v) => v > 1 + 1e-6)) return true;
  }
  return false;
}

/** Field indexes by Anki's field tags, else by position (like Anki itself). */
export function nativeFieldIndexes(nt: AnkiNotetype): {
  occlusions: number;
  image: number;
  header: number | undefined;
} {
  const byTag = (tag: number) => nt.fields.find((f) => f.tag === tag)?.ord;
  const occlusions = byTag(0);
  const image = byTag(1);
  if (occlusions !== undefined && image !== undefined) {
    return { occlusions, image, header: byTag(2) };
  }
  return { occlusions: 0, image: 1, header: nt.fields.length > 2 ? 2 : undefined };
}

export const nativeGroupId = (noteId: Id, n: number): Id => uuidv5(`c${n}`, noteId);
const nativeMaskId = (noteId: Id, n: number, i: number): Id => uuidv5(`c${n}:${i}`, noteId);

/**
 * Maps one native occlusion note: one group per cloze number (also for a single shape, so the
 * key `s:<group>` stays stable when a shape is added in Anki), Anki card `ord` n answers group
 * c<n+1>. `null` if the note cannot be taken over and has to go the fallback way.
 */
export async function mapNativeOcclusion(
  nt: AnkiNotetype,
  note: AnkiNote,
  cards: readonly AnkiCard[],
  ctx: NoteContext,
  nowMs: number,
): Promise<BundleNote[] | null> {
  const idx = nativeFieldIndexes(nt);
  const externalId = noteExternalId(note.guid);
  const noteId = noteIdFor(externalId);
  const io = ctx.stats.io;

  const imageField = await ctx.converter.convert(note.fields[idx.image] ?? '');
  const image = imageOf(imageField.resolved);
  if (!image) return null;

  const shapes = parseOcclusions(note.fields[idx.occlusions] ?? '');
  const pixels = inPixels(shapes);
  if (pixels) io.pixelNotes++;
  const W = pixels ? image.originalWidth : image.width;
  const H = pixels ? image.originalHeight : image.height;
  // Fractions are scaled to pixels first: Anki turns shapes in pixel space.
  const toPixels = pixels ? IDENTITY : ([W, 0, 0, H, 0, 0] as const);

  const groups = new Map<number, Mask[]>();
  let hideAll = false;
  for (const s of shapes) {
    const ordinals = s.ordinals.filter((o) => o > 0);
    if (s.shape === 'text' || ordinals.length === 0) {
      io.textSkipped++;
      continue;
    }
    const left = num(s.props.left);
    const top = num(s.props.top);
    const l = Number.isFinite(left) ? left : 0;
    const t = Number.isFinite(top) ? top : 0;
    let primitive: Primitive;
    if (s.shape === 'rect') {
      primitive = { kind: 'rect', x: l, y: t, w: num(s.props.width), h: num(s.props.height) };
    } else if (s.shape === 'ellipse') {
      const rx = num(s.props.rx);
      const ry = num(s.props.ry);
      primitive = { kind: 'ellipse', cx: l + rx, cy: t + ry, rx, ry };
    } else if (s.shape === 'polygon') {
      let points = pointsOf(s.props.points);
      if (points.length > 0 && Number.isFinite(left) && Number.isFinite(top)) {
        const minX = Math.min(...points.map((p) => p[0]));
        const minY = Math.min(...points.map((p) => p[1]));
        points = points.map(([x, y]) => [x + left - minX, y + top - minY]);
      }
      primitive = { kind: 'polygon', points };
    } else {
      io.unsupportedShapes++;
      continue;
    }
    const steps = num(s.props.angle);
    const angle = Number.isFinite(steps) ? ((steps % ANGLE_STEPS) / ANGLE_STEPS) * 360 : 0;
    const [px, py] = pixels ? [l, t] : [l * W, t * H];
    const turn = angle !== 0 && s.shape !== 'polygon' ? rotation(angle, px, py) : IDENTITY;
    const r = toMaskGeometry(primitive, multiply(turn, toPixels), W, H);
    if (!r.geometry) {
      io.unsupportedShapes++;
      continue;
    }
    if (r.rotated) io.rotated++;
    if (r.clamped) io.clamped++;
    if (s.props.oi === '1') hideAll = true;
    const color = colorOf(s.props.fill);
    // A shape with several cloze numbers belongs to each of their fields.
    for (const n of ordinals) {
      const list = groups.get(n) ?? [];
      list.push({
        id: nativeMaskId(noteId, n, list.length),
        ...r.geometry,
        group: nativeGroupId(noteId, n),
        ...(color ? { color } : {}),
      });
      groups.set(n, list);
    }
  }
  const masks = [...groups.entries()].sort(([a], [b]) => a - b).flatMap(([, m]) => m);
  io.shapes += masks.length;

  const header =
    idx.header === undefined
      ? { markdown: '', media: [] as Id[] }
      : await ctx.converter.convert(note.fields[idx.header] ?? '');
  const fields = ioFields({
    image,
    mode: hideAll ? 'guessOneHideAll' : 'guessOneShowRest',
    masks,
    header: header.markdown,
  });
  if (!fields) return null;
  const specs: CardSpec[] = generateCardsChecked(imageOcclusionType, fields);
  const skip = new Set([
    idx.occlusions,
    idx.image,
    ...(idx.header === undefined ? [] : [idx.header]),
  ]);
  const extra = await extraOf(nt, note, skip, ctx);
  const deckId = noteDeck(cards, ctx);
  const cl = cardsAndLogs(
    noteId,
    cards,
    specs,
    (c) => (groups.has(c.ord + 1) ? `s:${nativeGroupId(noteId, c.ord + 1)}` : undefined),
    ctx,
  );
  if (!cl) return null;
  ctx.stats.notes.imageOcclusion++;
  io.native++;
  return [
    bundleNote({ noteId, externalId, deckId }, note, 'image-occlusion', fields, note.tags,
      extra.extra, [image.mediaId, ...header.media, ...extra.media], cl, nowMs),
  ]; // prettier-ignore
}
