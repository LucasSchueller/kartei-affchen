import { builtinCardTypes, cardRefFor, type CardTypeDefinition } from '@kartei/card-types';
import { markNoteOf } from '@kartei/core';
import type {
  Card,
  Deck,
  Id,
  KarteiStore,
  LogCursor,
  Media,
  Note,
  Preset,
  ReviewLog,
  Source,
  UserSettings,
} from '@kartei/core';
import { Zip, ZipDeflate, ZipPassThrough } from 'fflate';
import { withoutMarks } from './marks.js';
import { CURRENT_VERSION } from './migrate.js';
import type { PackageFeedback } from './schema/content.js';
import { glossaryCollector, withInheritedSettings } from './share.js';

/** MIME type of a `.lernpaket` file (ADR 0016 section 1). */
export const LERNPAKET_MIME = 'application/vnd.kartei-affchen.lernpaket+zip';

/** Logs per `progress/logs-NNNN.jsonl` file (ADR 0016 section 1). */
export const LOGS_PER_FILE = 5000;

/** What the export reads: the export path, media blobs, user settings and the learning extras. */
export type ExportStore = Pick<
  KarteiStore,
  | 'exportReader'
  | 'media'
  | 'settings'
  | 'glossaries'
  | 'glossaryEntries'
  | 'links'
  | 'exams'
  | 'dayPlans'
>;

export type ExportPhase = 'notes' | 'media' | 'cards' | 'logs' | 'done';

export interface ExportCounts {
  decks: number;
  notes: number;
  cards: number;
  logs: number;
  media: number;
  /** Images the export should hold but whose file is not on this device (yet); 0 if absent. */
  missingMedia?: number;
}

/** Progress of an export; numbers only, never content. */
export interface ExportProgress {
  phase: ExportPhase;
  /** Records of the current phase written so far (final counts with `done`). */
  done: number;
  counts?: ExportCounts;
}

export interface ExportOptions {
  /**
   * `backup`: everything with progress, settings, all live decks (archived ones too), soft-deleted
   * cards of live notes and all their logs (ADR 0016 section 6). `share`: the chosen decks.
   */
  kind: 'share' | 'backup';
  /**
   * Share only: these decks with all their sub-decks, the settings they inherit and the glossary
   * entries their cards use; missing = all decks with the whole glossary.
   */
  deckIds?: readonly Id[];
  /** Share only: include cards and logs. A backup always includes them. */
  includeProgress: boolean;
  /** Share only: add the notes on marked cards as `feedback`. A backup has them on its cards. */
  includeMarkNotes?: boolean;
  /** Written to the manifest, e.g. "Kartei-Äffchen 0.0.6". */
  createdBy: string;
  /** Card types for card keys, media references and the manifest (default: built-in types). */
  types?: readonly CardTypeDefinition<unknown>[];
  now?: () => Date;
  signal?: AbortSignal;
  onProgress?(p: ExportProgress): void;
  /** Records per read (notes and logs); at most `LOGS_PER_FILE`. Default 500. */
  pageSize?: number;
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
};

/** File name of a medium inside the zip: `media/<id>.<ext>`. */
export function mediaFileName(m: Pick<Media, 'id' | 'mime'>): string {
  return `media/${m.id}.${MIME_EXT[m.mime.toLowerCase()] ?? 'bin'}`;
}

const MEDIA_REF = /media:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/gi;

function scanMedia(value: unknown, out: Set<string>): void {
  if (typeof value === 'string') {
    for (const m of value.matchAll(MEDIA_REF)) out.add((m[1] as string).toLowerCase());
  } else if (Array.isArray(value)) {
    for (const v of value) scanMedia(v, out);
  } else if (value !== null && typeof value === 'object') {
    for (const v of Object.values(value)) scanMedia(v, out);
  }
}

/** Media ids a note refers to: the type's own list plus every `media:<id>` in fields and extra. */
function noteMedia(def: CardTypeDefinition<unknown> | undefined, n: Note, out: Set<string>): void {
  if (def?.mediaIds) for (const id of def.mediaIds(n.fields)) out.add(id.toLowerCase());
  scanMedia(n.fields, out);
  scanMedia(n.extra, out);
  scanMedia(n.annotation, out);
}

/** Decks ordered parents before children (siblings by position), so readers can create them in order. */
function parentsFirst(decks: Deck[]): Deck[] {
  const byParent = new Map<Id | null, Deck[]>();
  const ids = new Set(decks.map((d) => d.id));
  for (const d of decks) {
    const p = d.parentId !== null && ids.has(d.parentId) ? d.parentId : null;
    const list = byParent.get(p) ?? [];
    list.push(d);
    byParent.set(p, list);
  }
  const out: Deck[] = [];
  const visit = (p: Id | null): void => {
    const list = (byParent.get(p) ?? []).sort((a, b) =>
      a.position < b.position ? -1 : a.position > b.position ? 1 : a.id < b.id ? -1 : 1,
    );
    for (const d of list) {
      out.push(d);
      visit(d.id);
    }
  };
  visit(null);
  return out;
}

/** Live decks of the export: all, or the chosen ones with their sub-decks. */
function selectDecks(all: Deck[], deckIds: readonly Id[] | undefined): Deck[] {
  const live = all.filter((d) => d.deletedAt === null);
  if (deckIds === undefined) return live;
  const chosen = new Set<Id>(deckIds);
  const children = new Map<Id, Deck[]>();
  for (const d of live) {
    if (d.parentId === null) continue;
    const list = children.get(d.parentId) ?? [];
    list.push(d);
    children.set(d.parentId, list);
  }
  const out = new Set<Id>();
  const stack = live.filter((d) => chosen.has(d.id)).map((d) => d.id);
  while (stack.length > 0) {
    const id = stack.pop() as Id;
    if (out.has(id)) continue;
    out.add(id);
    for (const c of children.get(id) ?? []) stack.push(c.id);
  }
  return live.filter((d) => out.has(d.id));
}

/** Core deck → package deck: `overrides` become `settings`, a parent outside the export becomes null. */
function packageDeck(d: Deck, exported: Set<Id>, presets: Set<Id>): Record<string, unknown> {
  const { overrides, ...rest } = d;
  const out: Record<string, unknown> = {
    ...rest,
    parentId: d.parentId !== null && exported.has(d.parentId) ? d.parentId : null,
    presetId: d.presetId !== null && presets.has(d.presetId) ? d.presetId : null,
  };
  if (overrides !== undefined) out['settings'] = overrides;
  return out;
}

const encoder = new TextEncoder();

/**
 * Writes a `.lernpaket` (ADR 0016) as a stream of zip chunks. Notes and logs are read in pages and
 * written as they come, so the export never holds all notes or all logs at once. JSON is deflated,
 * media are passed through unchanged. Entry order: `content.json`, `media/*`,
 * `progress/cards.jsonl`, `progress/logs-NNNN.jsonl`, `manifest.json` (last, it carries the counts;
 * readers use the central directory). Throws the signal's reason when aborted.
 */
export async function* exportLernpaket(
  store: ExportStore,
  o: ExportOptions,
): AsyncGenerator<Uint8Array, ExportCounts, void> {
  const r = store.exportReader;
  const backup = o.kind === 'backup';
  const withProgress = backup || o.includeProgress;
  const types = o.types ?? builtinCardTypes();
  const typeById = new Map(types.map((t) => [t.id, t]));
  const keyOf = (c: Card, n: Note | undefined): string | undefined => {
    const def = n && typeById.get(n.type);
    return def ? cardRefFor(def, n.fields, c.ordinal)?.key : undefined;
  };
  const pageSize = Math.min(Math.max(1, o.pageSize ?? 500), LOGS_PER_FILE);
  const now = o.now ?? (() => new Date());
  const mtime = now();
  const abort = (): void => o.signal?.throwIfAborted();

  /** What this app remembers about its own imports stays out of a shared file (ADR 0036). */
  const own = <T extends object>(x: T): T => (backup ? x : withoutMarks(x));

  const chunks: Uint8Array[] = [];
  let failure: Error | null = null;
  const zip = new Zip((err, chunk) => {
    if (err) failure = err;
    else chunks.push(chunk);
  });
  function* drain(): Generator<Uint8Array> {
    if (failure) throw failure;
    while (chunks.length > 0) yield chunks.shift() as Uint8Array;
  }
  const deflated = (name: string): ZipDeflate => {
    const f = new ZipDeflate(name, { level: 6 });
    f.mtime = mtime;
    zip.add(f);
    return f;
  };
  const text = (f: ZipDeflate, s: string, final = false): void => f.push(encoder.encode(s), final);

  // Small lists (ADR 0016 section 7): decks, presets, sources, media.
  const decksAll = await r.listDecks();
  const selected = parentsFirst(selectDecks(decksAll, backup ? undefined : o.deckIds));
  const deckIds = new Set(selected.map((d) => d.id));
  const presetsAll = (await r.listPresets()).filter((p) => p.deletedAt === null);
  const liveDecks = new Map(decksAll.filter((d) => d.deletedAt === null).map((d) => [d.id, d]));
  const livePresets = new Map(presetsAll.map((p) => [p.id, p]));
  const user = await store.settings.getUser();
  // A backup keeps decks verbatim, it also restores the default preset.
  const decks = backup
    ? selected
    : withInheritedSettings(selected, liveDecks, livePresets, user.defaultPresetId);
  const sourcesAll = (await r.listSources()).filter((s) => s.deletedAt === null);
  const mediaAll = (await r.listMedia()).filter((m) => m.deletedAt === null);
  // Glossary and links go into every export, chosen decks only take the entries their cards use;
  // exams and day plans go only into backups (ADR 0019 section 9). Only live records: the
  // repositories do not list soft-deleted ones.
  let glossaries = await store.glossaries.list();
  let glossaryEntries = await store.glossaryEntries.list();
  const usedEntries =
    backup || o.deckIds === undefined
      ? null
      : glossaryCollector({
          entries: glossaryEntries,
          glossaryIds: new Set(glossaries.map((g) => g.id)),
          decks: liveDecks,
          presets: livePresets,
          defaultPresetId: user.defaultPresetId,
        });
  const linksAll = await store.links.list();
  abort();

  // Pass 1: which notes go in, and what they refer to.
  const wanted = new Set<Id>();
  const mediaRefs = new Set<string>();
  const sourceRefs = new Set<Id>();
  for (let after: Id | null = null; ;) {
    const page: Note[] = await r.pageNotes(after, pageSize);
    abort();
    if (page.length === 0) break;
    after = (page[page.length - 1] as Note).id;
    for (const n of page) {
      if (n.deletedAt !== null || !deckIds.has(n.deckId)) continue;
      wanted.add(n.id);
      noteMedia(typeById.get(n.type), n, mediaRefs);
      for (const s of n.sources) sourceRefs.add(s.sourceId);
      usedEntries?.add(n);
    }
    if (page.length < pageSize) break;
  }
  const links = linksAll.filter((l) => wanted.has(l.fromNoteId));
  if (usedEntries) {
    glossaryEntries = glossaryEntries.filter((e) => usedEntries.ids.has(e.id));
    const used = new Set(glossaryEntries.map((e) => e.glossaryId));
    glossaries = glossaries.filter((g) => used.has(g.id));
  }
  for (const e of glossaryEntries) {
    scanMedia(e.long, mediaRefs);
    if (e.image !== undefined) mediaRefs.add(e.image.toLowerCase());
    for (const s of e.sources) sourceRefs.add(s.sourceId);
  }
  for (const g of glossaries)
    if (g.defaultSourceId !== undefined) sourceRefs.add(g.defaultSourceId);

  // Media first: only media whose blob is there are listed, so no entry points to a missing file.
  const mediaOut: Record<string, unknown>[] = [];
  let mediaDone = 0;
  let missingMedia = 0;
  for (const m of mediaAll) {
    if (!backup && !mediaRefs.has(m.id.toLowerCase())) continue;
    const blob = await store.media.getBlob(m.id);
    abort();
    if (!blob) {
      missingMedia++;
      continue;
    }
    const file = mediaFileName(m);
    const entry = new ZipPassThrough(file);
    entry.mtime = mtime;
    zip.add(entry);
    entry.push(new Uint8Array(await blob.arrayBuffer()), true);
    mediaOut.push({ ...m, file });
    o.onProgress?.({ phase: 'media', done: ++mediaDone });
    yield* drain();
  }

  // content.json, notes streamed page by page (pass 2), the small lists after them.
  const content = deflated('content.json');
  text(content, '{"notes":[');
  let notesDone = 0;
  const feedback: PackageFeedback[] = [];
  for (let after: Id | null = null; ;) {
    const page: Note[] = await r.pageNotes(after, pageSize);
    abort();
    if (page.length === 0) break;
    after = (page[page.length - 1] as Note).id;
    const parts: string[] = [];
    for (const n of page) {
      if (!wanted.has(n.id) || n.deletedAt !== null) continue;
      parts.push((notesDone === 0 && parts.length === 0 ? '' : ',') + JSON.stringify(own(n)));
    }
    if (!backup && o.includeMarkNotes) {
      const notes = new Map(page.filter((n) => wanted.has(n.id)).map((n) => [n.id, n]));
      const cards = notes.size > 0 ? await r.listCardsByNotes([...notes.keys()]) : [];
      abort();
      for (const c of cards) {
        const text = c.deletedAt === null ? markNoteOf(c) : undefined;
        if (text === undefined) continue;
        const cardKey = keyOf(c, notes.get(c.noteId));
        feedback.push({
          noteId: c.noteId,
          cardId: c.id,
          ...(cardKey === undefined ? {} : { cardKey }),
          text,
        });
      }
    }
    if (parts.length > 0) {
      notesDone += parts.length;
      text(content, parts.join(''));
      o.onProgress?.({ phase: 'notes', done: notesDone });
      yield* drain();
    }
    if (page.length < pageSize) break;
  }
  const presetIds = new Set(
    backup
      ? presetsAll.map((p) => p.id)
      : decks.flatMap((d) => (d.presetId !== null ? [d.presetId] : [])),
  );
  const presets: Preset[] = presetsAll.filter((p) => presetIds.has(p.id));
  const livePresetIds = new Set(presets.map((p) => p.id));
  const sources: Source[] = backup ? sourcesAll : sourcesAll.filter((s) => sourceRefs.has(s.id));
  const tail: Record<string, unknown> = {
    sources: sources.map(own),
    presets: presets.map(own),
    decks: decks.map((d) => packageDeck(own(d), deckIds, livePresetIds)),
    media: mediaOut,
    glossaries: glossaries.map(own),
    glossary: glossaryEntries.map(own),
    links: links.map(own),
    ...(feedback.length > 0 ? { feedback } : {}),
  };
  if (backup) {
    tail['exams'] = await store.exams.list();
    tail['dayPlans'] = await store.dayPlans.list();
    const settings: Partial<UserSettings> = { ...user };
    delete settings.updatedAt;
    tail['settings'] = settings;
  }
  text(content, '],' + JSON.stringify(tail).slice(1), true);
  yield* drain();

  // Progress: cards of the exported notes, then their logs in (at, id) order.
  let cardsDone = 0;
  let logsDone = 0;
  if (withProgress) {
    const cardIds = new Set<Id>();
    const cardsFile = deflated('progress/cards.jsonl');
    // Pass 3 over the notes: their fields give the card keys.
    for (let after: Id | null = null; ;) {
      const page: Note[] = await r.pageNotes(after, pageSize);
      abort();
      if (page.length === 0) break;
      after = (page[page.length - 1] as Note).id;
      const notes = new Map(page.filter((n) => wanted.has(n.id)).map((n) => [n.id, n]));
      const cards: Card[] = notes.size > 0 ? await r.listCardsByNotes([...notes.keys()]) : [];
      abort();
      const lines: string[] = [];
      for (const c of cards) {
        if (!backup && c.deletedAt !== null) continue;
        cardIds.add(c.id);
        const key = keyOf(c, notes.get(c.noteId));
        const line: Card & { key?: string } = key === undefined ? { ...c } : { ...c, key };
        // Personal: a share carries these notes only on request, as `feedback`.
        if (!backup) delete line.markNote;
        lines.push(JSON.stringify(line) + '\n');
      }
      if (lines.length > 0) {
        cardsDone += lines.length;
        text(cardsFile, lines.join(''));
        o.onProgress?.({ phase: 'cards', done: cardsDone });
        yield* drain();
      }
      if (page.length < pageSize) break;
    }
    text(cardsFile, '', true);
    yield* drain();

    let logFile: ZipDeflate | null = null;
    let inFile = 0;
    let fileNo = 0;
    for (let after: LogCursor | null = null; ;) {
      const page: ReviewLog[] = await r.pageLogs(after, pageSize);
      abort();
      if (page.length === 0) break;
      const last = page[page.length - 1] as ReviewLog;
      after = { at: last.at, id: last.id };
      for (const l of page) {
        if (!cardIds.has(l.cardId)) continue;
        if (logFile === null || inFile === LOGS_PER_FILE) {
          if (logFile) text(logFile, '', true);
          fileNo++;
          logFile = deflated(`progress/logs-${String(fileNo).padStart(4, '0')}.jsonl`);
          inFile = 0;
        }
        text(logFile, JSON.stringify(l) + '\n');
        inFile++;
        logsDone++;
      }
      o.onProgress?.({ phase: 'logs', done: logsDone });
      yield* drain();
      if (page.length < pageSize) break;
    }
    if (logFile) text(logFile, '', true);
    yield* drain();
  }

  const counts: ExportCounts = {
    decks: decks.length,
    notes: notesDone,
    cards: cardsDone,
    logs: logsDone,
    media: mediaOut.length,
    ...(missingMedia > 0 ? { missingMedia } : {}),
  };
  const manifest = {
    format: 'lernpaket',
    version: CURRENT_VERSION,
    kind: o.kind,
    createdAt: mtime.toISOString(),
    createdBy: o.createdBy,
    includesProgress: withProgress,
    counts,
    cardTypes: Object.fromEntries(types.map((t) => [t.id, t.version])),
  };
  text(deflated('manifest.json'), JSON.stringify(manifest), true);
  zip.end();
  yield* drain();
  o.onProgress?.({ phase: 'done', done: notesDone, counts });
  return counts;
}
