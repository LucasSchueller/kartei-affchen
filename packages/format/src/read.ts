import { collectMediaIds, type CardTypeRegistry } from '@kartei/card-types';
import {
  dayPlanIdFor,
  positionBetween,
  type Clock,
  type DayPlan,
  type Deck,
  type Exam,
  type Glossary,
  type GlossaryEntry,
  type Id,
  type IsoDateTime,
  type Link,
  type Media,
  type NewEntity,
  type Preset,
  type Source,
  type UserSettings,
} from '@kartei/core';
import { unzipSync } from 'fflate';
import type {
  BundleCard,
  BundleLog,
  BundleNote,
  ImportBundle,
  NoteInput,
  UpdateRule,
} from './bundle.js';
import { FormatError } from './errors.js';
import { localId } from './ids.js';
import { withoutMarks } from './marks.js';
import { checkManifestVersion } from './migrate.js';
import { checkNoteFields, parsePackage } from './parse.js';
import { packageInfo } from './release.js';
import type { PackageNote } from './schema/content.js';
import type { Manifest } from './schema/manifest.js';

/** Size limits while reading (ADR 0016 section 3). Every field is optional. */
export interface LernpaketLimits {
  /** Uncompressed bytes per zip entry (default 256 MiB). */
  maxEntryBytes?: number;
  /** Uncompressed bytes of `content.json` (default 64 MiB). */
  maxContentBytes?: number;
  /** Sum of the uncompressed sizes of all entries, a plausibility bound against zip bombs (default 4 GiB). */
  maxTotalBytes?: number;
  /** Number of zip entries (default 100,000). */
  maxEntries?: number;
}

/** Defaults of {@link LernpaketLimits}. */
export const DEFAULT_LERNPAKET_LIMITS: Required<LernpaketLimits> = {
  maxEntryBytes: 256 * 1024 * 1024,
  maxContentBytes: 64 * 1024 * 1024,
  maxTotalBytes: 4 * 1024 * 1024 * 1024,
  maxEntries: 100_000,
};

/** What the caller's `ingestPath` returns for a stored image. */
export interface IngestedPathMedia {
  id: Id;
  width: number;
  height: number;
}

export interface ReadLernpaketOptions {
  /** Card types: fields are checked against their schemas, missing flags take their defaults. */
  registry: CardTypeRegistry;
  limits?: LernpaketLimits;
  /**
   * Update rule of all notes. Default: `ifNewer` for a backup (restore), `always` for a share.
   * The rule for decks, presets and sources follows (`ifNewer` stays `ifNewer`, otherwise `always`).
   */
  update?: UpdateRule;
  /** Name of the glossary that takes entries without one (UI text); default `Import`. */
  fallbackGlossaryName?: string;
  /**
   * Stores an image that a note refers to by path (`![](media/x.webp)`, `image: "media/x.webp"`)
   * like an upload (`ingestImage` in the web app) and returns its media id and size, or `null` to
   * reject it. Called once per distinct path, one at a time, **after** everything else has been
   * checked; the only thing it may write is content-addressed media. Without it every path
   * reference is discarded. An exception from it ends the read.
   */
  ingestPath?(path: string, bytes: Uint8Array): Promise<IngestedPathMedia | null>;
  signal?: AbortSignal;
  /** Stamps for decks, presets and sources without timestamps when the manifest has no `createdAt`. */
  now?: Clock;
}

/** A medium that passed the hash and type check; `bytes()` unpacks it again on demand. */
export interface LernpaketMediaItem {
  /** Ready for `store.media.put(meta, blob)`; `mime` is the sniffed type, `hash` lower case. */
  meta: NewEntity<Media> & { id: Id };
  /** Unchanged stored bytes. Unpacks the entry anew on every call, so only one is held at a time. */
  bytes(): Uint8Array;
}

/** Media of a package: verified items plus numbers for the report. */
export interface LernpaketMedia {
  /** Media with `id` and `hash` whose bytes match, in file order. Store them before the notes. */
  items: LernpaketMediaItem[];
  counts: {
    verified: number;
    /** Hash differs from the bytes. */
    discardedHash: number;
    /** Not a raster image or audio file (SVG never), or the type differs from the declared one. */
    discardedType: number;
    /** Entry missing in the zip. */
    discardedMissing: number;
    /** Path references stored through `ingestPath` (distinct paths). */
    pathsResolved: number;
    /** Path references discarded (no `ingestPath`, rejected, not an image, missing, unsafe). */
    pathsDiscarded: number;
  };
}

/** Result of {@link readLernpaket}: everything for `applyImport`, plus media and the manifest. */
export type LernpaketBundle = ImportBundle & { media: LernpaketMedia; manifest: Manifest };

interface Entry {
  name: string;
  originalSize: number;
}

const decoder = new TextDecoder('utf-8', { fatal: true });

function lower(s: string): string {
  return s.toLowerCase();
}

/** Lists the zip's central directory without unpacking anything. */
function listEntries(bytes: Uint8Array, limits: Required<LernpaketLimits>): Map<string, Entry> {
  const out = new Map<string, Entry>();
  let total = 0;
  try {
    unzipSync(bytes, {
      filter: (f) => {
        if (f.name.endsWith('/')) return false;
        if (out.has(f.name)) {
          throw new FormatError('INVALID', 'duplicate zip entry', f.name);
        }
        if (out.size >= limits.maxEntries) {
          throw new FormatError('TOO_LARGE', 'too many zip entries', f.name);
        }
        if (f.originalSize > limits.maxEntryBytes) {
          throw new FormatError(
            'TOO_LARGE',
            `zip entry declares ${String(f.originalSize)} bytes, limit is ${String(limits.maxEntryBytes)}`,
            f.name,
          );
        }
        total += f.originalSize;
        if (total > limits.maxTotalBytes) {
          throw new FormatError(
            'TOO_LARGE',
            `zip entries add up to more than ${String(limits.maxTotalBytes)} bytes`,
          );
        }
        out.set(f.name, { name: f.name, originalSize: f.originalSize });
        return false;
      },
    });
  } catch (e) {
    if (e instanceof FormatError) throw e;
    throw new FormatError('NOT_A_ZIP', 'the file is not a readable zip archive');
  }
  return out;
}

/**
 * Unpacks one entry. fflate allocates exactly the declared size (checked against the limits in
 * `listEntries`) and cuts off anything beyond it, so a lying header cannot blow up memory; the
 * cut-off data then fails the JSON, schema or hash check.
 */
function unpack(
  bytes: Uint8Array,
  name: string,
  maxBytes: number,
  entries: Map<string, Entry>,
): Uint8Array {
  const entry = entries.get(name);
  if (!entry) throw new FormatError('NOT_A_LERNPAKET', 'entry is missing', name);
  if (entry.originalSize > maxBytes) {
    throw new FormatError(
      'TOO_LARGE',
      `entry declares ${String(entry.originalSize)} bytes, limit is ${String(maxBytes)}`,
      name,
    );
  }
  let out: Uint8Array | undefined;
  try {
    out = unzipSync(bytes, { filter: (f) => f.name === name })[name];
  } catch {
    throw new FormatError('NOT_A_ZIP', 'entry cannot be unpacked', name);
  }
  if (!out) throw new FormatError('NOT_A_ZIP', 'entry cannot be unpacked', name);
  return out;
}

function parseJson(data: Uint8Array, where: string): unknown {
  try {
    return JSON.parse(decoder.decode(data)) as unknown;
  } catch {
    // The parser's message may quote content, so none is passed on.
    throw new FormatError('BAD_JSON', 'invalid JSON', where);
  }
}

function parseLines(data: Uint8Array, name: string): unknown[] {
  let text: string;
  try {
    text = decoder.decode(data);
  } catch {
    throw new FormatError('BAD_JSON', 'invalid UTF-8', name);
  }
  const out: unknown[] = [];
  const lines = text.split('\n');
  for (const [i, raw] of lines.entries()) {
    const line = raw.endsWith('\r') ? raw.slice(0, -1) : raw;
    if (line.trim() === '') continue;
    try {
      out.push(JSON.parse(line) as unknown);
    } catch {
      throw new FormatError('BAD_JSON', 'invalid JSON line', `${name}:${String(i + 1)}`);
    }
  }
  return out;
}

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  let out = '';
  for (const b of digest) out += b.toString(16).padStart(2, '0');
  return out;
}

const ascii = (b: Uint8Array, at: number, s: string): boolean =>
  b.length >= at + s.length && [...s].every((c, i) => b[at + i] === c.charCodeAt(0));

/**
 * Type of a file from its first bytes: raster images and audio only, never SVG or anything else.
 * `declared` decides the ambiguous MP4 family (audio or video). Returns `null` if not accepted.
 */
export function sniffMediaType(b: Uint8Array, declared = ''): string | null {
  if (b[0] === 0x89 && ascii(b, 1, 'PNG\r\n')) return 'image/png';
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (ascii(b, 0, 'GIF87a') || ascii(b, 0, 'GIF89a')) return 'image/gif';
  if (ascii(b, 0, 'RIFF') && ascii(b, 8, 'WEBP')) return 'image/webp';
  if (ascii(b, 0, 'RIFF') && ascii(b, 8, 'WAVE')) return 'audio/wav';
  if (ascii(b, 0, 'OggS')) return 'audio/ogg';
  if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return 'audio/webm';
  if (ascii(b, 0, 'ID3')) return 'audio/mpeg';
  if (b[0] === 0xff && ((b[1] ?? 0) & 0xf6) === 0xf0) return 'audio/aac'; // ADTS
  if (b[0] === 0xff && ((b[1] ?? 0) & 0xe0) === 0xe0) return 'audio/mpeg'; // MPEG frame sync
  if (ascii(b, 4, 'ftyp')) {
    const brand = String.fromCharCode(...b.subarray(8, 12));
    if (brand === 'avif' || brand === 'avis') return 'image/avif';
    if (brand === 'M4A ' || brand === 'M4B ') return 'audio/mp4';
    if (['mp41', 'mp42', 'isom', 'iso2'].includes(brand) && declared.startsWith('audio/')) {
      return 'audio/mp4';
    }
  }
  return null;
}

const family = (mime: string): string => lower(mime).split('/')[0] ?? '';

const MEDIA_UUID = /media:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/gi;
const MEDIA_TOKEN = /media:([\w.~-]+)/g;
const MARKDOWN_PATH_IMAGE = /!\[([^\]]*)\]\((media\/[^)\s]+)\)/g;

/** `media/...` without any trick: no `..`, no backslash, no control characters, no empty segment. */
function isSafeMediaPath(p: string): boolean {
  if (!p.startsWith('media/') || p.length > 500) return false;

  if (/[\\\u0000-\u001f]/.test(p)) return false;
  return p.split('/').every((s) => s !== '' && s !== '.' && s !== '..');
}

interface RewriteCtx {
  /** Raw media id → local id, only where they differ. */
  ids: Map<string, string>;
  /** Path → stored image; `null` = discarded; missing = not yet known (first pass). */
  paths: Map<string, IngestedPathMedia | null>;
  seen: Set<string>;
  /** `image` fields whose path could not be resolved (the note is useless without it). */
  lostImages: number;
}

/** Rewrites media references of any JSON value: ids, markdown path images and `image` paths. */
function rewrite(v: unknown, ctx: RewriteCtx, key?: string): unknown {
  if (typeof v === 'string') {
    if (key === 'image' && v.startsWith('media/')) {
      ctx.seen.add(v);
      const r = ctx.paths.get(v);
      if (!r) ctx.lostImages++;
      return r
        ? { mediaId: r.id, width: r.width, height: r.height }
        : { mediaId: '', width: 0, height: 0 };
    }
    let s = v.replace(MARKDOWN_PATH_IMAGE, (_whole, alt: string, path: string) => {
      ctx.seen.add(path);
      const r = ctx.paths.get(path);
      return r ? `![${alt}](media:${r.id})` : '';
    });
    if (ctx.ids.size > 0) {
      s = s.replace(MEDIA_TOKEN, (whole, id: string) => {
        const to = ctx.ids.get(id);
        return to === undefined ? whole : `media:${to}`;
      });
    }
    return s;
  }
  if (Array.isArray(v)) return v.map((x) => rewrite(x, ctx));
  if (v !== null && typeof v === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(v)) {
      out[k] =
        k === 'mediaId' && typeof x === 'string' && ctx.ids.has(x)
          ? ctx.ids.get(x)
          : rewrite(x, ctx, k);
    }
    return out;
  }
  return v;
}

function scanMediaRefs(v: unknown, out: Set<string>): void {
  if (typeof v === 'string') {
    for (const m of v.matchAll(MEDIA_UUID)) out.add(lower(m[1] as string));
  } else if (Array.isArray(v)) {
    for (const x of v) scanMediaRefs(x, out);
  } else if (v !== null && typeof v === 'object') {
    for (const x of Object.values(v)) scanMediaRefs(x, out);
  }
}

/** Decks parents before children; siblings keep array order. Missing parent, cycle or repeated id: `INVALID`. */
function orderDecks<T extends { id: string; parentId: string | null }>(decks: readonly T[]): T[] {
  const ids = new Set<string>();
  for (const [i, d] of decks.entries()) {
    if (ids.has(d.id))
      throw new FormatError('INVALID', 'deck id is used twice', `content.decks[${String(i)}].id`);
    ids.add(d.id);
  }
  for (const [i, d] of decks.entries()) {
    if (d.parentId !== null && !ids.has(d.parentId)) {
      throw new FormatError(
        'INVALID',
        'parent deck is not in the file',
        `content.decks[${String(i)}].parentId`,
      );
    }
  }
  const out: T[] = [];
  const done = new Set<string>();
  let rest = [...decks];
  while (rest.length > 0) {
    const next = rest.filter((d) => d.parentId === null || done.has(d.parentId));
    if (next.length === 0) {
      const i = decks.indexOf(rest[0] as T);
      throw new FormatError(
        'INVALID',
        'decks form a cycle',
        `content.decks[${String(i)}].parentId`,
      );
    }
    for (const d of next) {
      out.push(d);
      done.add(d.id);
    }
    rest = rest.filter((d) => !done.has(d.id));
  }
  return out;
}

function defined<T extends object>(o: T): T {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T;
}

/**
 * Reads a `.lernpaket` (ADR 0016) completely and checks it before the caller writes anything:
 * zip limits, manifest and version (`UNSUPPORTED_VERSION`, migrations), JSON, schemas, the fields
 * of every note against its card type, the SHA-256 and type of every medium with `id` and `hash`,
 * and the progress files. Any error throws a `FormatError` with the path of the first invalid
 * place and no content; nothing is returned partially.
 *
 * Result: an `ImportBundle` (`origin: 'lernpaket'`, `kind` from the manifest) for `applyImport`,
 * the verified media and the manifest. Order for the caller: store `media.items` (one
 * `bytes()` at a time), then `applyImport`. A medium with a wrong hash or an unaccepted type is
 * discarded and counted, the notes stay. Path references need `o.ingestPath`; the whole zip stays
 * in memory as given, media are unpacked one at a time, the progress files are parsed at once.
 */
export async function readLernpaket(
  bytes: Uint8Array,
  o: ReadLernpaketOptions,
): Promise<LernpaketBundle> {
  const limits = { ...DEFAULT_LERNPAKET_LIMITS, ...o.limits };
  const now = o.now ?? (() => new Date());
  const abort = (): void => o.signal?.throwIfAborted();

  const entries = listEntries(bytes, limits);
  if (!entries.has('manifest.json')) {
    throw new FormatError('NOT_A_LERNPAKET', 'manifest.json is missing', 'manifest.json');
  }
  const manifestRaw = parseJson(
    unpack(bytes, 'manifest.json', limits.maxContentBytes, entries),
    'manifest.json',
  );
  checkManifestVersion(manifestRaw); // before anything else is read: a newer file is refused whole
  if (!entries.has('content.json')) {
    throw new FormatError('NOT_A_LERNPAKET', 'content.json is missing', 'content.json');
  }
  const contentRaw = parseJson(
    unpack(bytes, 'content.json', Math.min(limits.maxContentBytes, limits.maxEntryBytes), entries),
    'content.json',
  );
  abort();

  const cardsRaw: unknown[] = [];
  const logsRaw: unknown[] = [];
  const hasCards = entries.has('progress/cards.jsonl');
  if (hasCards) {
    cardsRaw.push(
      ...parseLines(
        unpack(bytes, 'progress/cards.jsonl', limits.maxEntryBytes, entries),
        'progress/cards.jsonl',
      ),
    );
  }
  const logFiles = [...entries.keys()].filter((n) => /^progress\/logs-\d+\.jsonl$/.test(n)).sort();
  for (const name of logFiles) {
    abort();
    logsRaw.push(...parseLines(unpack(bytes, name, limits.maxEntryBytes, entries), name));
  }

  const pkg = parsePackage({
    manifest: manifestRaw,
    content: contentRaw,
    ...(hasCards ? { cards: cardsRaw } : {}),
    ...(logFiles.length > 0 ? { logs: logsRaw } : {}),
  });
  const { manifest, content } = pkg;
  const types = registry(o.registry);
  const typeOf = (n: PackageNote) => o.registry.get(n.type);

  for (const [i, n] of content.notes.entries()) {
    const def = typeOf(n);
    if (def && (n.typeVersion === undefined || n.typeVersion <= def.version)) {
      const bad = checkNoteFields(n, types);
      if (bad.length > 0) {
        throw new FormatError(
          'INVALID',
          'fields do not fit the card type',
          `content.notes[${String(i)}].fields.${bad[0] ?? ''}`,
        );
      }
    }
  }
  abort();

  // Media with id and hash: bytes against hash, type by magic bytes. Nothing is kept unpacked.
  const mediaCounts: LernpaketMedia['counts'] = {
    verified: 0,
    discardedHash: 0,
    discardedType: 0,
    discardedMissing: 0,
    pathsResolved: 0,
    pathsDiscarded: 0,
  };
  const items: LernpaketMediaItem[] = [];
  const mediaIds = new Map<string, string>();
  const seenMedia = new Set<string>();
  for (const [i, m] of content.media.entries()) {
    abort();
    const id = localId('media', m.id);
    if (seenMedia.has(id)) {
      throw new FormatError('INVALID', 'media id is used twice', `content.media[${String(i)}].id`);
    }
    seenMedia.add(id);
    if (m.id !== id) mediaIds.set(m.id, id);
    const file = m.file;
    if (!entries.has(file) || !isSafeMediaPath(file)) {
      mediaCounts.discardedMissing++;
      continue;
    }
    const data = unpack(bytes, file, limits.maxEntryBytes, entries);
    const hash = lower(m.hash).replace(/^sha-?256:/, '');
    if ((await sha256Hex(data)) !== hash) {
      mediaCounts.discardedHash++;
      continue;
    }
    const mime = sniffMediaType(data, lower(m.mime));
    if (mime === null || family(mime) !== family(m.mime)) {
      mediaCounts.discardedType++;
      continue;
    }
    const { file: _file, ...rest } = m;
    void _file;
    mediaCounts.verified++;
    items.push({
      meta: { ...rest, id, mime, hash, size: data.length },
      bytes: () => unpack(bytes, file, limits.maxEntryBytes, entries),
    });
  }

  // Path references of the notes, resolved through the caller's callback (last step, may write media).
  const ctx: RewriteCtx = { ids: mediaIds, paths: new Map(), seen: new Set(), lostImages: 0 };
  for (const n of content.notes) {
    rewrite(n.fields, ctx);
    rewrite(n.extra, ctx);
    rewrite(n.annotation, ctx);
  }
  // the deck tree is checked before the first path medium is stored (nothing written on INVALID)
  const orderedDecks = orderDecks(content.decks);
  for (const path of ctx.seen) {
    abort();
    let resolved: IngestedPathMedia | null = null;
    const name = [path, safeDecode(path)].find((p) => isSafeMediaPath(p) && entries.has(p));
    if (name !== undefined && o.ingestPath) {
      const data = unpack(bytes, name, limits.maxEntryBytes, entries);
      if (family(sniffMediaType(data) ?? '') === 'image') resolved = await o.ingestPath(name, data);
    }
    ctx.paths.set(path, resolved);
    if (resolved) mediaCounts.pathsResolved++;
    else mediaCounts.pathsDiscarded++;
  }

  // Bundle.
  const stampDefault: IsoDateTime = manifest.createdAt ?? now().toISOString();
  const dating = manifest.createdAt
    ? { madeAt: manifest.createdAt }
    : { undatedStamp: stampDefault };
  const stamps = (x: {
    createdAt?: string | undefined;
    updatedAt?: string | undefined;
    deletedAt?: string | null | undefined;
  }) => {
    const createdAt = x.createdAt ?? x.updatedAt ?? stampDefault;
    return { createdAt, updatedAt: x.updatedAt ?? createdAt, deletedAt: x.deletedAt ?? null };
  };
  const update: UpdateRule = o.update ?? (manifest.kind === 'backup' ? 'ifNewer' : 'always');
  const share = manifest.kind === 'share';
  /** Marks of the sender's own imports say nothing here (ADR 0037). */
  const unmarked = <T extends object>(x: T): T => (share ? withoutMarks(x) : x);
  const unsupported: Record<string, number> = {};
  const count = (k: string, n: number): void => {
    if (n > 0) unsupported[k] = (unsupported[k] ?? 0) + n;
  };

  const presetIds = new Set(content.presets.map((p) => p.id));
  const presets: Preset[] = content.presets.map((p) => ({
    ...(unmarked(p) as object),
    id: localId('preset', p.id),
    name: p.name,
    settings: p.settings,
    ...stamps(p),
  }));
  const sources: Source[] = content.sources.map((s) => ({
    ...(unmarked(s) as object),
    id: localId('source', s.id),
    ...stamps(s),
  })) as Source[];

  const lastPosition = new Map<string | null, string>();
  const decks: Deck[] = orderedDecks.map((d) => {
    const { settings, parentId, presetId, position: filePosition, ...rest } = unmarked(d);
    const parent = parentId === null ? null : localId('deck', parentId);
    const position = filePosition ?? positionBetween(lastPosition.get(parent) ?? null, null);
    lastPosition.set(parent, position);
    return {
      ...rest,
      id: localId('deck', d.id),
      parentId: parent,
      presetId: presetId !== null && presetIds.has(presetId) ? localId('preset', presetId) : null,
      position,
      ...(settings !== undefined ? { overrides: settings } : {}),
      ...stamps(d),
    };
  });

  // Progress by note.
  const cardsByNote = new Map<string, BundleCard[]>();
  const noteOfCard = new Map<string, string>();
  const noteIds = new Set(content.notes.map((n) => n.id));
  let orphanCards = 0;
  for (const c of pkg.cards) {
    if (!noteIds.has(c.noteId)) {
      orphanCards++;
      continue;
    }
    noteOfCard.set(c.id, c.noteId);
    const { noteId, schedule, ...rest } = c;
    const list = cardsByNote.get(noteId) ?? [];
    list.push(defined({ ...rest, id: c.id, ordinal: c.ordinal, schedule }) as BundleCard);
    cardsByNote.set(noteId, list);
  }
  const logsByNote = new Map<string, BundleLog[]>();
  let orphanLogs = 0;
  for (const l of pkg.logs) {
    const noteId = noteOfCard.get(l.cardId);
    if (noteId === undefined) {
      orphanLogs++;
      continue;
    }
    const list = logsByNote.get(noteId) ?? [];
    list.push(l as BundleLog);
    logsByNote.set(noteId, list);
  }
  count('orphanCards', orphanCards);
  count('orphanLogs', orphanLogs);

  const notes: BundleNote[] = [];
  let deletedNotes = 0;
  const lostNotes: NonNullable<ImportBundle['lostNotes']> = [];
  const noteLinks: Link[] = [];
  for (const n of content.notes) {
    if (n.deletedAt !== undefined && n.deletedAt !== null) {
      deletedNotes++;
      continue;
    }
    const def = typeOf(n);
    const { links: _links, deletedAt: _deleted, sources: refs, ...rest } = unmarked(n);
    void _links;
    void _deleted;
    // Flags, lists and objects the file leaves out take the type's default (like `checkNoteFields`).
    const defaults =
      def && (n.typeVersion === undefined || n.typeVersion <= def.version)
        ? Object.fromEntries(
            Object.entries(def.emptyFields() as Record<string, unknown>).filter(
              ([, v]) => typeof v !== 'string',
            ),
          )
        : {};
    const lostBefore = ctx.lostImages;
    const fields = rewrite({ ...defaults, ...n.fields }, ctx) as Record<string, unknown>;
    if (ctx.lostImages > lostBefore) {
      lostNotes.push(defined({ id: localId('note', n.id), externalId: n.externalId }));
      continue;
    }
    const extra = rewrite(n.extra, ctx) as string | undefined;
    const annotation = rewrite(n.annotation, ctx) as string | undefined;
    const mediaRefs = new Set<string>();
    scanMediaRefs([fields, extra, annotation], mediaRefs);
    if (def) for (const id of collectMediaIds(def, fields)) mediaRefs.add(lower(id));
    mediaRefs.delete('');
    const st = stamps(n);
    const { deletedAt: _d, ...noteStamps } = st;
    void _d;
    const input = defined({
      ...rest,
      id: localId('note', n.id),
      deckId: localId('deck', n.deckId),
      type: n.type,
      typeVersion: n.typeVersion ?? def?.version ?? manifest.cardTypes?.[n.type] ?? 1,
      fields,
      tags: n.tags,
      tier: n.tier,
      sources: refs.map((r) => ({ ...r, sourceId: localId('source', r.sourceId) })),
      extra,
      annotation,
      ...(n.createdAt === undefined && n.updatedAt === undefined ? {} : noteStamps),
    }) as NoteInput;
    const cards = cardsByNote.get(n.id);
    const logs = logsByNote.get(n.id);
    for (const l of n.links ?? []) {
      noteLinks.push(
        linkOf(
          localId(
            'link',
            `${n.id}|${l.kind}|${l.to.noteId ?? ''}|${l.to.deckId ?? ''}|${l.to.tag ?? ''}`,
          ),
          input.id,
          l,
          st,
        ),
      );
    }
    notes.push({
      note: input,
      update,
      ...(cards ? { cards } : {}),
      ...(logs ? { logs } : {}),
      media: [...mediaRefs],
    });
  }
  count('deletedNotes', deletedNotes);
  count('notesWithoutImage', lostNotes.length);

  // Glossary, links, exams, day plans (ADR 0019 section 9).
  const backup = manifest.kind === 'backup';
  const glossaries: Glossary[] = [];
  const seenGlossaries = new Set<string>();
  for (const g of content.glossaries) {
    const id = localId('glossary', g.id);
    if ((g.deletedAt !== undefined && g.deletedAt !== null) || seenGlossaries.has(id)) continue;
    seenGlossaries.add(id);
    const { defaultSourceId, ...rest } = unmarked(g);
    glossaries.push({
      ...(rest as object),
      id,
      name: g.name,
      ...(defaultSourceId !== undefined
        ? { defaultSourceId: localId('source', defaultSourceId) }
        : {}),
      ...stamps(g),
    });
  }
  const fallbackId = localId('glossary', FALLBACK_GLOSSARY_KEY);
  const mediaLocal = new Set(items.map((i) => i.meta.id));
  const glossaryEntries: GlossaryEntry[] = [];
  const seenEntries = new Set<string>();
  for (const e of content.glossary) {
    const id = localId('glossaryEntry', e.id);
    if ((e.deletedAt !== undefined && e.deletedAt !== null) || seenEntries.has(id)) continue;
    seenEntries.add(id);
    const { glossaryId, synonyms, short, sources: refs, image, ...rest } = unmarked(e);
    const imageId =
      image === undefined ? undefined : (mediaIds.get(image) ?? localId('media', image));
    glossaryEntries.push({
      ...(rest as object),
      id,
      glossaryId: glossaryId === undefined ? fallbackId : localId('glossary', glossaryId),
      term: e.term,
      synonyms: synonyms ?? [],
      short: short ?? '',
      sources: (refs ?? []).map((r) => ({ ...r, sourceId: localId('source', r.sourceId) })),
      ...(imageId !== undefined && mediaLocal.has(imageId) ? { image: imageId } : {}),
      ...stamps(e),
    });
  }
  const links: Link[] = [];
  const seenLinks = new Set<string>();
  for (const l of [
    ...content.links.flatMap((r) =>
      r.deletedAt !== undefined && r.deletedAt !== null
        ? []
        : [linkOf(localId('link', r.id), localId('note', r.fromNoteId), r, stamps(r))],
    ),
    ...noteLinks,
  ]) {
    if (seenLinks.has(l.id)) continue;
    seenLinks.add(l.id);
    links.push(l);
  }
  const exams: Exam[] = [];
  const dayPlans: DayPlan[] = [];
  if (backup) {
    const seenExams = new Set<string>();
    for (const x of content.exams) {
      const id = localId('exam', x.id);
      if ((x.deletedAt !== undefined && x.deletedAt !== null) || seenExams.has(id)) continue;
      seenExams.add(id);
      exams.push({
        ...(x as object),
        id,
        scope: {
          ...x.scope,
          deckIds: x.scope.deckIds.map((d) => localId('deck', d)),
        },
        ...stamps(x),
      } as Exam);
    }
    const seenDates = new Set<string>();
    for (const p of content.dayPlans) {
      if ((p.deletedAt !== undefined && p.deletedAt !== null) || seenDates.has(p.date)) continue;
      seenDates.add(p.date);
      dayPlans.push({
        ...(p as object),
        id: p.id === undefined ? dayPlanIdFor(p.date) : localId('dayPlan', p.id),
        ...stamps(p),
      } as DayPlan);
    }
  } else {
    count('exams', content.exams.length);
    count('dayPlans', content.dayPlans.length);
  }

  const info = share ? packageInfo(manifest, orderedDecks) : null;
  return {
    origin: 'lernpaket',
    kind: manifest.kind,
    ...(info ? { package: { ...info, markDecks: info.rootDeckIds } } : {}),
    ...dating,
    presets,
    sources,
    decks,
    structureUpdate: update === 'ifSourceChanged' ? 'never' : update,
    notes,
    ...(lostNotes.length > 0 ? { lostNotes } : {}),
    glossaries,
    glossaryEntries,
    fallbackGlossaryName: o.fallbackGlossaryName ?? FALLBACK_GLOSSARY_NAME,
    links,
    exams,
    dayPlans,
    ...(content.settings ? { settings: content.settings as Partial<UserSettings> } : {}),
    unsupported,
    media: { items, counts: mediaCounts },
    manifest,
  };
}

/** Key of the glossary that takes entries without a glossary (id derived from it, so imports are idempotent). */
const FALLBACK_GLOSSARY_KEY = 'import';
/** The format carries no package name; without the option the glossary of loose entries is named like this. */
const FALLBACK_GLOSSARY_NAME = 'Import';

function linkOf(
  id: string,
  fromNoteId: string,
  l: {
    to: { noteId?: string | undefined; deckId?: string | undefined; tag?: string | undefined };
    kind: string;
    note?: string | undefined;
  },
  st: { createdAt: string; updatedAt: string; deletedAt?: string | null },
): Link {
  const { noteId, deckId, tag, ...toRest } = l.to as Record<string, unknown> & typeof l.to;
  return {
    id,
    fromNoteId,
    to: {
      ...toRest,
      ...(noteId !== undefined ? { noteId: localId('note', noteId) } : {}),
      ...(deckId !== undefined ? { deckId: localId('deck', deckId) } : {}),
      ...(tag !== undefined ? { tag } : {}),
    },
    kind: l.kind,
    ...(l.note !== undefined ? { note: l.note } : {}),
    createdAt: st.createdAt,
    updatedAt: st.updatedAt,
    deletedAt: null,
  };
}

function registry(r: CardTypeRegistry) {
  return r.list();
}

function safeDecode(p: string): string {
  try {
    return decodeURIComponent(p);
  } catch {
    return p;
  }
}
