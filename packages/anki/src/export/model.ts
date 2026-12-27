import {
  basicFieldsSchema,
  builtinCardTypes,
  cardRefFor,
  clozeFieldsSchema,
  ioFieldsSchema,
  subItemsOf,
  type CardTypeDefinition,
  type IoFields,
  type Mask,
} from '@kartei/card-types';
import { clozeNumbers } from '@kartei/content';
import type { Card, Deck, Id, Note } from '@kartei/core';
import { fieldHtml } from './html.js';
import type {
  ExportCard,
  ExportLabels,
  ExportModel,
  ExportNote,
  ExportSource,
  NotetypeKey,
} from './types.js';

/** Prefix of GUIDs made from our note ids; the import maps them back to the same note. */
export const OWN_GUID_PREFIX = 'ka~';

/**
 * The GUID a note had in Anki (`anki:<guid>`, see the import), else one derived from the note id.
 * Stable either way, so Anki updates on a repeated import instead of adding a duplicate.
 */
export function ankiGuid(note: Pick<Note, 'id' | 'externalId'>): string {
  const own = /^anki:([^:]+)$/.exec(note.externalId ?? '')?.[1];
  return own ?? `${OWN_GUID_PREFIX}${note.id}`;
}

const MIME_EXT: Record<string, string> = {
  'image/webp': 'webp',
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/gif': 'gif',
  'image/avif': 'avif',
  'audio/mpeg': 'mp3',
  'audio/mp4': 'm4a',
  'audio/aac': 'aac',
  'audio/ogg': 'ogg',
  'audio/wav': 'wav',
  'audio/webm': 'webm',
  'video/mp4': 'mp4',
  'video/webm': 'webm',
};

/** `::` separates levels in Anki, so it cannot be part of a name. */
function deckNames(decks: readonly Deck[]): Map<Id, string> {
  const byId = new Map(decks.map((d) => [d.id, d]));
  const names = new Map<Id, string>();
  const used = new Set<string>();
  const sorted = [...decks].sort((a, b) => (a.position < b.position ? -1 : 1));
  const nameOf = (d: Deck, seen: Set<Id>): string => {
    const known = names.get(d.id);
    if (known !== undefined) return known;
    seen.add(d.id);
    const parent = d.parentId !== null && !seen.has(d.parentId) ? byId.get(d.parentId) : undefined;
    const prefix = parent ? `${nameOf(parent, seen)}::` : '';
    const own =
      d.name
        .replace(/:{2,}/g, ':')
        .replace(/["\x00-\x1f]/g, ' ')
        .trim() || '?';
    let full = prefix + own;
    for (let i = 2; used.has(full.toLowerCase()); i++) full = `${prefix}${own} (${i})`;
    used.add(full.toLowerCase());
    names.set(d.id, full);
    return full;
  };
  for (const d of sorted) nameOf(d, new Set());
  return names;
}

interface Ctx {
  html(markdown: string): string;
  fileName(id: string): string | null;
  labels: ExportLabels;
}

/** Extra info, sources and the own annotation: everything that belongs on the back. */
function extraHtml(note: Note, source: ExportSource, ctx: Ctx, more: string[] = []): string {
  const parts = [ctx.html(note.extra ?? ''), ...more.map((m) => ctx.html(m))];
  const refs = note.sources.flatMap((ref) => {
    const s = source.sources.find((x) => x.id === ref.sourceId);
    if (!s) return [];
    const page = ref.page ? `, ${ctx.labels.page} ${ref.page}` : '';
    return [`${s.short}${page}${ref.section ? `, ${ref.section}` : ''}`];
  });
  if (refs.length > 0) parts.push(ctx.html(`${ctx.labels.sources}: ${refs.join('; ')}`));
  if (note.annotation?.trim()) {
    parts.push(ctx.html(`${ctx.labels.annotation}: ${note.annotation}`));
  }
  const filled = parts.filter((p) => p !== '');
  return filled.length <= 1 ? (filled[0] ?? '') : filled.map((p) => `<div>${p}</div>`).join('');
}

type Draft = {
  notetype: NotetypeKey;
  fields: string[];
  /** Card key → Anki `ord`. */
  ords: Map<string, number>;
};

function basicDraft(note: Note, source: ExportSource, ctx: Ctx): Draft | null {
  const parsed = basicFieldsSchema.safeParse(note.fields);
  if (!parsed.success) return null;
  const f = parsed.data;
  return {
    notetype: f.reverse ? 'basicReversed' : 'basic',
    fields: [ctx.html(f.front), ctx.html(f.back), extraHtml(note, source, ctx)],
    ords: new Map(
      f.reverse
        ? [
            ['fwd', 0],
            ['rev', 1],
          ]
        : [['fwd', 0]],
    ),
  };
}

function clozeDraft(note: Note, source: ExportSource, ctx: Ctx): Draft | null {
  const parsed = clozeFieldsSchema.safeParse(note.fields);
  if (!parsed.success) return null;
  const { mode } = parsed.data;
  let text = parsed.data.text;
  const numbers = clozeNumbers(text);
  if (numbers.length === 0) return null;
  // One card that reveals all clozes: in Anki that is one cloze number for all of them.
  if (mode === 'single') text = text.replace(/\{\{c\d+::/g, '{{c1::');
  return {
    notetype: 'cloze',
    fields: [ctx.html(text), extraHtml(note, source, ctx)],
    ords: new Map(mode === 'single' ? [['all', 0]] : numbers.map((n) => [`c${n}`, n - 1] as const)),
  };
}

const coordinate = (n: number): string =>
  String(Math.round(n * 10000) / 10000).replace(/^0\./, '.');

/** A colon or backslash in a value is escaped with a backslash, like Anki writes it. */
function shapeText(m: Mask): string {
  const props =
    m.shape === 'rect'
      ? [
          `left=${coordinate(m.x)}`,
          `top=${coordinate(m.y)}`,
          `width=${coordinate(m.w)}`,
          `height=${coordinate(m.h)}`,
        ]
      : m.shape === 'ellipse'
        ? [
            `left=${coordinate(m.x)}`,
            `top=${coordinate(m.y)}`,
            `rx=${coordinate(m.w / 2)}`,
            `ry=${coordinate(m.h / 2)}`,
          ]
        : [
            `left=${coordinate(m.x)}`,
            `top=${coordinate(m.y)}`,
            `points=${(m.points ?? []).map(([x, y]) => `${coordinate(x)},${coordinate(y)}`).join(' ')}`,
          ];
  return [m.shape, ...props].join(':');
}

/** Anki's own image occlusion notetype: one cloze number per field, one for all in "explore". */
function occlusionDraft(note: Note, source: ExportSource, ctx: Ctx): Draft | null {
  const parsed = ioFieldsSchema.safeParse(note.fields);
  if (!parsed.success) return null;
  const f: IoFields = parsed.data;
  const file = ctx.fileName(f.image.mediaId.toLowerCase());
  const items = subItemsOf(f);
  if (file === null || items.length === 0) return null;
  const explore = f.mode === 'explore';
  const hideAll = f.mode !== 'guessOneShowRest';
  const occlusions = items
    .flatMap((item, i) =>
      f.masks
        .filter((m) => item.maskIds.includes(m.id))
        .map(
          (m) =>
            `{{c${explore ? 1 : i + 1}::image-occlusion:${shapeText(m)}${hideAll ? ':oi=1' : ''}}}`,
        ),
    )
    .join('<br>');
  // Anki shapes carry no text: names and hints of the fields go below the answer.
  const answers = f.masks.flatMap((m) => {
    const text = [m.answer?.trim(), m.hint?.trim()].filter(Boolean).join(' · ');
    return text ? [`- ${text}`] : [];
  });
  return {
    notetype: 'imageOcclusion',
    fields: [
      occlusions,
      `<img src="${file}">`,
      ctx.html(f.header ?? ''),
      extraHtml(note, source, ctx, answers.length > 0 ? [answers.join('\n')] : []),
      '',
    ],
    ords: new Map(explore ? [['all', 0]] : items.map((item, i) => [`s:${item.id}`, i] as const)),
  };
}

/**
 * Every other type (and broken cloze or occlusion notes): the text faces of each card as one
 * "Basic" note, so nothing readable is lost.
 */
function faceDrafts(
  note: Note,
  def: CardTypeDefinition<unknown> | undefined,
  source: ExportSource,
  ctx: Ctx,
): { key: string; draft: Draft }[] {
  const make = (key: string, front: string, back: string, more: string[] = []) => ({
    key,
    draft: {
      notetype: 'basic' as const,
      fields: [ctx.html(front), ctx.html(back), extraHtml(note, source, ctx, more)],
      ords: new Map([[key, 0]]),
    },
  });
  const parsed = def?.fieldsSchema.safeParse(note.fields);
  if (!def || !parsed?.success) {
    // A type this version does not know: all text values, the first as the question.
    const texts = Object.values(note.fields).filter((v): v is string => typeof v === 'string');
    return [make('q', texts[0] ?? '?', texts.slice(1).join('\n\n'))];
  }
  const keywords = (note.fields as { keywords?: unknown }).keywords;
  const more =
    Array.isArray(keywords) && keywords.length > 0
      ? [`${ctx.labels.keywords}: ${keywords.join(', ')}`]
      : [];
  return def.generateCards(parsed.data).map((spec) => {
    const faces = def.faces(parsed.data, spec);
    // Task list boxes would be dropped by importers: show right and wrong as characters.
    const back = faces.back.replace(/^- \[x\] /gm, '- ✔ ').replace(/^- \[ \] /gm, '- ✘ ');
    return make(spec.key, faces.front, back, more);
  });
}

export interface BuildOptions {
  includeProgress: boolean;
  labels: ExportLabels;
  types?: readonly CardTypeDefinition<unknown>[];
}

/** Translates our notes, cards and history into Anki's terms. No I/O. */
export function buildExportModel(source: ExportSource, o: BuildOptions): ExportModel {
  const types = new Map((o.types ?? builtinCardTypes()).map((t) => [t.id, t]));
  const names = deckNames(source.decks);
  const media = new Map<string, Id>();
  const missing = new Set<string>();
  const ctx: Ctx = {
    labels: o.labels,
    fileName(id) {
      const m = source.media.get(id);
      if (!m) {
        missing.add(id);
        return null;
      }
      const name = `ka-${m.id}.${MIME_EXT[m.mime.toLowerCase()] ?? 'bin'}`;
      media.set(name, m.id);
      return name;
    },
    html: (markdown) => fieldHtml(markdown, (id) => ctx.fileName(id), o.labels),
  };

  const notes: ExportNote[] = [];
  const decks = new Set<string>();
  let asBasic = 0;
  for (const note of source.notes) {
    const def = types.get(note.type);
    const stored = source.cardsByNote.get(note.id) ?? [];
    let drafts: { key: string | null; draft: Draft }[];
    const native =
      note.type === 'basic'
        ? basicDraft(note, source, ctx)
        : note.type === 'cloze'
          ? clozeDraft(note, source, ctx)
          : note.type === 'image-occlusion'
            ? occlusionDraft(note, source, ctx)
            : null;
    if (native) drafts = [{ key: null, draft: native }];
    else {
      drafts = faceDrafts(note, def, source, ctx);
      asBasic += drafts.length;
    }

    const meta = (note as { import?: { ankiModified?: number; importedAt?: string } }).import;
    // Unchanged since the Anki import: keep Anki's own time, so Anki does not see an update.
    const modified =
      meta?.ankiModified !== undefined && meta.importedAt === note.updatedAt
        ? meta.ankiModified
        : Math.floor(Date.parse(note.updatedAt) / 1000);
    const deck = names.get(note.deckId);
    if (deck === undefined) continue;
    decks.add(deck);
    const keyOf = (c: Card): string | undefined =>
      def ? cardRefFor(def, note.fields, c.ordinal)?.key : undefined;

    drafts.forEach(({ key, draft }, i) => {
      const cards: ExportCard[] = [];
      for (const [cardKey, ord] of draft.ords) {
        const card = stored.find((c) =>
          drafts.length === 1 && draft.ords.size === 1 && key !== null
            ? true
            : (keyOf(c) ?? '') === cardKey,
        );
        cards.push({
          ord,
          position: card?.position ?? '',
          suspended: card?.suspended ?? false,
          ...(o.includeProgress && card ? { schedule: card.schedule } : {}),
          logs: o.includeProgress && card ? (source.logsByCard.get(card.id) ?? []) : [],
        });
      }
      notes.push({
        guid: i === 0 ? ankiGuid(note) : `${OWN_GUID_PREFIX}${note.id}~${key ?? i}`,
        notetype: draft.notetype,
        fields: draft.fields,
        tags: note.tags.map((t) => t.trim().replace(/\s+/g, '_')).filter(Boolean),
        modified,
        createdMs: Date.parse(note.createdAt),
        deck,
        cards,
      });
    });
  }

  // Parents of every used deck, parents first.
  const all = new Set<string>();
  for (const name of [...decks].sort()) {
    const path = name.split('::');
    for (let i = 1; i <= path.length; i++) all.add(path.slice(0, i).join('::'));
  }
  return {
    decks: [...all],
    notes,
    media,
    report: {
      decks: all.size,
      notes: notes.length,
      cards: notes.reduce((n, x) => n + x.cards.length, 0),
      reviews: notes.reduce((n, x) => n + x.cards.reduce((m, c) => m + c.logs.length, 0), 0),
      media: media.size,
      asBasic,
      missingMedia: missing.size,
    },
  };
}
