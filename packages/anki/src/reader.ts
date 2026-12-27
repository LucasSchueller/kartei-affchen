import initSqlJs from 'sql.js';
import type { Database, SqlJsStatic, SqlValue } from 'sql.js';
import { unzipSync } from 'fflate';
import { Decompress } from 'fzstd';
import { parseMessage, pbString, ProtobufError } from './protobuf.js';
import {
  AnkiError,
  type AnkiCard,
  type AnkiCollection,
  type AnkiContainer,
  type AnkiDeck,
  type AnkiMedia,
  type AnkiNote,
  type AnkiNotetype,
  type AnkiRevlogEntry,
  type AnkiSchema,
  type AnkiVariant,
  type ReadLimits,
  type ReadOptions,
} from './types.js';

const STOCK_KIND_IMAGE_OCCLUSION = 6;
const FIELD_SEP = '\x1f';
const DUMMY_MARKER = 'Please update to the latest Anki version';

export const DEFAULT_LIMITS: Required<ReadLimits> = {
  maxEntryBytes: 256 * 1024 * 1024,
  maxTotalBytes: 8 * 1024 * 1024 * 1024,
};

const KEY_DEFAULT = {};
const sqlCache = new WeakMap<object, Promise<SqlJsStatic>>();

/**
 * sql.js is initialised once per distinct `options` object (by identity), so callers that pass
 * the same options object every time share one WASM instance, and different options (for example
 * another `locateFile`) are honoured instead of being ignored.
 */
export function loadSql(options: ReadOptions['sqlJs']): Promise<SqlJsStatic> {
  const key = options ?? KEY_DEFAULT;
  let p = sqlCache.get(key);
  if (!p) {
    p = initSqlJs(options ?? {});
    sqlCache.set(key, p);
  }
  return p;
}

export function isZstd(data: Uint8Array): boolean {
  return (
    data.length >= 4 && data[0] === 0x28 && data[1] === 0xb5 && data[2] === 0x2f && data[3] === 0xfd
  );
}

/** Reads the declared content size of the first zstd frame, or null if absent. */
function zstdDeclaredSize(data: Uint8Array): number | null {
  const fhd = data[4];
  if (fhd === undefined) return null;
  const flag = fhd >> 6;
  const single = (fhd & 0x20) !== 0;
  const bytes = flag === 0 ? (single ? 1 : 0) : 1 << flag;
  if (bytes === 0) return null;
  const start = 5 + (single ? 0 : 1) + [0, 1, 2, 4][fhd & 3]!;
  let size = 0;
  for (let i = bytes - 1; i >= 0; i--) size = size * 256 + (data[start + i] ?? 0);
  return flag === 1 ? size + 256 : size;
}

/** Decompresses zstd with a hard cap on the output size (zip-bomb protection). */
function unzstd(data: Uint8Array, what: string, maxBytes: number): Uint8Array {
  const declared = zstdDeclaredSize(data);
  if (declared !== null && declared > maxBytes) {
    throw new AnkiError('TOO_LARGE', `${what} declares ${declared} bytes, limit is ${maxBytes}`);
  }
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    const stream = new Decompress((chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        throw new AnkiError('TOO_LARGE', `${what} exceeds the limit of ${maxBytes} bytes`);
      }
      chunks.push(chunk);
    });
    stream.push(data, true);
  } catch (cause) {
    if (cause instanceof AnkiError) throw cause;
    throw new AnkiError('BAD_COMPRESSION', `Cannot decompress ${what}`, { cause });
  }
  if (chunks.length === 1) return chunks[0] as Uint8Array;
  const out = new Uint8Array(total);
  let pos = 0;
  for (const c of chunks) {
    out.set(c, pos);
    pos += c.length;
  }
  return out;
}

/** Extracts the named zip entries, enforcing the per-entry size limit before inflating. */
export function extract(
  zip: Uint8Array,
  wanted: string[],
  limits: Required<ReadLimits>,
): Record<string, Uint8Array> {
  try {
    return unzipSync(zip, {
      filter: (f) => {
        if (!wanted.includes(f.name)) return false;
        if (f.originalSize > limits.maxEntryBytes) {
          throw new AnkiError(
            'TOO_LARGE',
            `Zip entry ${f.name} declares ${f.originalSize} bytes, limit is ${limits.maxEntryBytes}`,
          );
        }
        return true;
      },
    });
  } catch (cause) {
    if (cause instanceof AnkiError) throw cause;
    throw new AnkiError('BAD_ARCHIVE', `Cannot extract ${wanted.join(', ')} from the archive`, {
      cause,
    });
  }
}

/** Runs a query and maps every row to an object keyed by column name. */
function query(db: Database, sql: string): Record<string, SqlValue>[] {
  const stmt = db.prepare(sql);
  try {
    const rows: Record<string, SqlValue>[] = [];
    while (stmt.step()) rows.push(stmt.getAsObject());
    return rows;
  } finally {
    stmt.free();
  }
}

const num = (v: SqlValue | undefined): number => (typeof v === 'number' ? v : Number(v ?? 0));
const str = (v: SqlValue | undefined): string =>
  typeof v === 'string' ? v : v == null ? '' : String(v);

function hasTable(db: Database, name: string): boolean {
  return (
    query(db, `select name from sqlite_master where type='table' and name='${name}'`).length > 0
  );
}

function openDb(SQL: SqlJsStatic, bytes: Uint8Array): Database {
  try {
    const db = new SQL.Database(bytes);
    // Forces SQLite to parse the header and fails early on garbage.
    db.exec('select count(*) from sqlite_master');
    return db;
  } catch (cause) {
    throw new AnkiError('BAD_DATABASE', 'The collection is not a readable SQLite database', {
      cause,
    });
  }
}

function isDummyDb(db: Database): boolean {
  if (!hasTable(db, 'notes')) return false;
  const rows = query(db, 'select flds from notes limit 3');
  return rows.length > 0 && rows.length <= 1 && str(rows[0]?.flds).includes(DUMMY_MARKER);
}

function normaliseDeckName(name: string): string {
  return name.split(FIELD_SEP).join('::');
}

function buildDeck(id: number, rawName: string, description: string, isFiltered: boolean) {
  const name = normaliseDeckName(rawName);
  return { id, name, path: name.split('::'), description, isFiltered };
}

function linkDeckParents(raw: Omit<AnkiDeck, 'parentId'>[]): AnkiDeck[] {
  const byName = new Map(raw.map((d) => [d.name, d.id]));
  return raw.map((d) => {
    const parentName = d.path.slice(0, -1).join('::');
    return { ...d, parentId: parentName ? (byName.get(parentName) ?? null) : null };
  });
}

interface Parsed {
  schema: AnkiSchema;
  created: number;
  decks: AnkiDeck[];
  notetypes: AnkiNotetype[];
}

function parseJson(text: string, what: string): Record<string, unknown> {
  try {
    const v: unknown = JSON.parse(text);
    if (typeof v === 'object' && v !== null) return v as Record<string, unknown>;
  } catch (cause) {
    throw new AnkiError('BAD_DATABASE', `Cannot parse ${what}`, { cause });
  }
  throw new AnkiError('BAD_DATABASE', `${what} is not an object`);
}

type Json = Record<string, unknown>;
const jstr = (v: unknown): string => (typeof v === 'string' ? v : '');
const jnum = (v: unknown): number => (typeof v === 'number' ? v : 0);
const jarr = (v: unknown): Json[] => (Array.isArray(v) ? (v as Json[]) : []);

function readLegacyMeta(db: Database): Parsed {
  const col = query(db, 'select crt, models, decks from col limit 1')[0];
  if (!col) throw new AnkiError('BAD_DATABASE', 'Table col is empty');
  const models = parseJson(str(col.models), 'col.models') as Record<string, Json>;
  const decks = parseJson(str(col.decks), 'col.decks') as Record<string, Json>;

  const notetypes: AnkiNotetype[] = Object.values(models).map((m) => {
    const kind = jnum(m.type) === 1 ? 'cloze' : 'standard';
    const fields = jarr(m.flds).map((f, i) => ({
      ord: typeof f.ord === 'number' ? f.ord : i,
      name: jstr(f.name),
      sticky: f.sticky === true,
      rtl: f.rtl === true,
      description: jstr(f.description),
      tag: typeof f.tag === 'number' ? f.tag : null,
    }));
    return {
      id: jnum(m.id),
      name: jstr(m.name),
      kind,
      stockKind: null,
      isImageOcclusion: false,
      css: jstr(m.css),
      sortFieldIndex: jnum(m.sortf),
      fields: fields.sort((a, b) => a.ord - b.ord),
      templates: jarr(m.tmpls)
        .map((t, i) => ({
          ord: typeof t.ord === 'number' ? t.ord : i,
          name: jstr(t.name),
          questionFormat: jstr(t.qfmt),
          answerFormat: jstr(t.afmt),
        }))
        .sort((a, b) => a.ord - b.ord),
    };
  });

  const rawDecks = Object.values(decks).map((d) =>
    buildDeck(jnum(d.id), jstr(d.name), jstr(d.desc), jnum(d.dyn) === 1),
  );
  return {
    schema: 'legacy',
    created: num(col.crt),
    decks: linkDeckParents(rawDecks),
    notetypes,
  };
}

function readV18Meta(db: Database): Parsed {
  const col = query(db, 'select crt from col limit 1')[0];
  const fieldRows = query(db, 'select ntid, ord, name, config from fields order by ntid, ord');
  const tmplRows = query(db, 'select ntid, ord, name, config from templates order by ntid, ord');

  const notetypes: AnkiNotetype[] = query(db, 'select id, name, config from notetypes').map((r) => {
    const id = num(r.id);
    let kind: 'standard' | 'cloze' = 'standard';
    let css = '';
    let sortFieldIndex = 0;
    let stockKind: number | null = null;
    if (r.config instanceof Uint8Array) {
      for (const f of parseMessage(r.config)) {
        if (f.field === 1 && f.num === 1) kind = 'cloze';
        else if (f.field === 2) sortFieldIndex = f.num ?? 0;
        else if (f.field === 3) css = pbString(f);
        else if (f.field === 9) stockKind = f.num ?? 0;
      }
    }
    const fields = fieldRows
      .filter((f) => num(f.ntid) === id)
      .map((f) => {
        let sticky = false;
        let rtl = false;
        let description = '';
        let tag: number | null = null;
        if (f.config instanceof Uint8Array) {
          for (const p of parseMessage(f.config)) {
            if (p.field === 1) sticky = p.num === 1;
            else if (p.field === 2) rtl = p.num === 1;
            else if (p.field === 5) description = pbString(p);
            else if (p.field === 10) tag = p.num ?? null;
          }
        }
        return { ord: num(f.ord), name: str(f.name), sticky, rtl, description, tag };
      });
    const templates = tmplRows
      .filter((t) => num(t.ntid) === id)
      .map((t) => {
        let questionFormat = '';
        let answerFormat = '';
        if (t.config instanceof Uint8Array) {
          for (const p of parseMessage(t.config)) {
            if (p.field === 1) questionFormat = pbString(p);
            else if (p.field === 2) answerFormat = pbString(p);
          }
        }
        return { ord: num(t.ord), name: str(t.name), questionFormat, answerFormat };
      });
    return {
      id,
      name: str(r.name),
      kind,
      stockKind,
      isImageOcclusion: stockKind === STOCK_KIND_IMAGE_OCCLUSION,
      css,
      sortFieldIndex,
      fields,
      templates,
    };
  });

  const rawDecks = query(db, 'select id, name, kind from decks').map((d) => {
    // `kind` is a oneof message: field 1 = normal deck, field 2 = filtered deck.
    let isFiltered = false;
    if (d.kind instanceof Uint8Array) {
      isFiltered = parseMessage(d.kind).some((f) => f.field === 2);
    }
    return buildDeck(num(d.id), str(d.name), '', isFiltered);
  });
  return {
    schema: 'v18',
    created: num(col?.crt),
    decks: linkDeckParents(rawDecks),
    notetypes,
  };
}

function readNotes(db: Database): AnkiNote[] {
  const out: AnkiNote[] = [];
  const stmt = db.prepare('select id, guid, mid, mod, tags, flds from notes order by id');
  try {
    while (stmt.step()) {
      const r = stmt.get();
      out.push({
        id: num(r[0]),
        guid: str(r[1]),
        notetypeId: num(r[2]),
        modified: num(r[3]),
        tags: str(r[4]).split(' ').filter(Boolean),
        fields: str(r[5]).split(FIELD_SEP),
      });
    }
  } finally {
    stmt.free();
  }
  return out;
}

function readCards(db: Database): AnkiCard[] {
  const out: AnkiCard[] = [];
  const stmt = db.prepare(
    'select id, nid, did, ord, mod, type, queue, due, ivl, factor, reps, lapses, left, odue, odid, flags, data from cards order by id',
  );
  try {
    while (stmt.step()) {
      const r = stmt.get();
      out.push({
        id: num(r[0]),
        noteId: num(r[1]),
        deckId: num(r[2]),
        ord: num(r[3]),
        modified: num(r[4]),
        type: num(r[5]),
        queue: num(r[6]),
        due: num(r[7]),
        interval: num(r[8]),
        factor: num(r[9]),
        reps: num(r[10]),
        lapses: num(r[11]),
        left: num(r[12]),
        originalDue: num(r[13]),
        originalDeckId: num(r[14]),
        flags: num(r[15]),
        data: str(r[16]),
      });
    }
  } finally {
    stmt.free();
  }
  return out;
}

function readRevlog(db: Database): AnkiRevlogEntry[] {
  if (!hasTable(db, 'revlog')) return [];
  const out: AnkiRevlogEntry[] = [];
  const stmt = db.prepare(
    'select id, cid, ease, ivl, lastIvl, factor, time, type from revlog order by id',
  );
  try {
    while (stmt.step()) {
      const r = stmt.get();
      out.push({
        id: num(r[0]),
        cardId: num(r[1]),
        ease: num(r[2]),
        interval: num(r[3]),
        lastInterval: num(r[4]),
        factor: num(r[5]),
        time: num(r[6]),
        type: num(r[7]),
      });
    }
  } finally {
    stmt.free();
  }
  return out;
}

interface MediaList {
  /** media file name -> zip entry name */
  entries: Map<string, string>;
  /** Protobuf lists come with zstd-compressed files. */
  compressed: boolean;
}

function parseMediaList(raw: Uint8Array | undefined, maxBytes: number): MediaList {
  const entries = new Map<string, string>();
  if (!raw || raw.length === 0) return { entries, compressed: false };

  if (isZstd(raw)) {
    const bytes = unzstd(raw, 'media list', maxBytes);
    try {
      let index = 0;
      for (const f of parseMessage(bytes)) {
        if (f.field !== 1 || !f.bytes) continue;
        let name = '';
        let legacyZipName: number | undefined;
        for (const p of parseMessage(f.bytes)) {
          if (p.field === 1) name = pbString(p);
          else if (p.field === 255) legacyZipName = p.num;
        }
        entries.set(name, String(legacyZipName ?? index));
        index++;
      }
    } catch (cause) {
      throw new AnkiError('BAD_MEDIA_LIST', 'Cannot parse protobuf media list', { cause });
    }
    return { entries, compressed: true };
  }

  try {
    const json = JSON.parse(new TextDecoder().decode(raw)) as unknown;
    if (typeof json !== 'object' || json === null || Array.isArray(json)) {
      throw new Error('media list is not an object');
    }
    for (const [zipName, name] of Object.entries(json)) {
      if (typeof name === 'string') entries.set(name, zipName);
    }
  } catch (cause) {
    throw new AnkiError('BAD_MEDIA_LIST', 'Cannot parse JSON media list', { cause });
  }
  return { entries, compressed: false };
}

/**
 * Media names come from the package unchanged. They may contain `../`, absolute paths or
 * separators, so the import layer must sanitise them before using them as file or storage keys.
 */
function makeMedia(zip: Uint8Array, list: MediaList, limits: Required<ReadLimits>): AnkiMedia {
  return {
    names: () => [...list.entries.keys()],
    get(name) {
      const zipName = list.entries.get(name);
      if (zipName === undefined) return null;
      // Inflate only this single entry. fflate scans the central directory on every call, which
      // is cheap compared to inflating, so no separate index is kept.
      const data = extract(zip, [zipName], limits)[zipName];
      if (!data) return null;
      return list.compressed && isZstd(data)
        ? unzstd(data, `media file ${name}`, limits.maxEntryBytes)
        : data;
    },
  };
}

/**
 * Reads an `.apkg` or `.colpkg` and returns a neutral representation.
 * Works in a browser worker (sql.js WASM, fflate, fzstd) as well as in Node.
 */
export async function readAnkiPackage(
  data: Uint8Array,
  options: ReadOptions = {},
): Promise<AnkiCollection> {
  const container: AnkiContainer = options.container ?? 'apkg';

  const limits: Required<ReadLimits> = { ...DEFAULT_LIMITS, ...options.limits };

  // Listing only: the filter rejects every entry, so nothing gets inflated.
  const names: string[] = [];
  let totalBytes = 0;
  try {
    unzipSync(data, {
      filter: (f) => {
        names.push(f.name);
        totalBytes += f.originalSize;
        return false;
      },
    });
  } catch (cause) {
    throw new AnkiError('NOT_A_ZIP', 'The file is not a ZIP archive', { cause });
  }
  if (totalBytes > limits.maxTotalBytes) {
    throw new AnkiError(
      'TOO_LARGE',
      `The archive declares ${totalBytes} bytes in total, limit is ${limits.maxTotalBytes}`,
    );
  }

  const has = (n: string) => names.includes(n);
  let variant: AnkiVariant;
  if (has('collection.anki21b')) variant = 'anki21b';
  else if (has('collection.anki21')) variant = 'anki21';
  else if (has('collection.anki2')) variant = 'anki2';
  else throw new AnkiError('NO_COLLECTION', 'No collection.anki* file in the package');

  const pick = (name: string): Uint8Array | undefined => extract(data, [name], limits)[name];

  const SQL = await loadSql(options.sqlJs);

  /** Placeholder check on an untrusted database, any failure is a bad database. */
  const checkDummy = (bytes: Uint8Array): boolean => {
    const db = openDb(SQL, bytes);
    try {
      return isDummyDb(db);
    } catch (cause) {
      throw new AnkiError('BAD_DATABASE', 'Cannot inspect the collection', { cause });
    } finally {
      db.close();
    }
  };

  // Detect the placeholder `collection.anki2` that new Anki versions ship next to the real file.
  let dummyDetected = false;
  if (variant !== 'anki2' && has('collection.anki2')) {
    const bytes = pick('collection.anki2');
    if (bytes) dummyDetected = checkDummy(bytes);
  }

  const dbName = `collection.${variant}`;
  let dbBytes = pick(dbName);
  if (!dbBytes) throw new AnkiError('NO_COLLECTION', `${dbName} could not be extracted`);
  if (variant === 'anki21b' || isZstd(dbBytes)) {
    dbBytes = unzstd(dbBytes, dbName, limits.maxEntryBytes);
  }
  // A placeholder in the slot of the real collection means the export was made without the
  // latest format, importing it would silently yield one hint card.
  if (variant !== 'anki21b' && checkDummy(dbBytes)) {
    throw new AnkiError(
      'DUMMY_ONLY',
      'The package only contains the placeholder collection (exported without the latest format)',
    );
  }

  const mediaList = parseMediaList(pick('media'), limits.maxEntryBytes);
  const media = makeMedia(data, mediaList, limits);

  const db = openDb(SQL, dbBytes);
  try {
    dbBytes = undefined; // let the GC reclaim the decompressed copy
    const meta = hasTable(db, 'notetypes') ? readV18Meta(db) : readLegacyMeta(db);
    const notetypes = meta.notetypes.map((nt) => ({
      ...nt,
      isImageOcclusion: nt.isImageOcclusion || looksLikeImageOcclusion(nt),
    }));
    return {
      variant,
      container,
      schema: meta.schema,
      dummyDetected,
      created: meta.created,
      decks: meta.decks,
      notetypes,
      notes: readNotes(db),
      cards: readCards(db),
      revlog: readRevlog(db),
      media,
    };
  } catch (cause) {
    if (cause instanceof AnkiError) throw cause;
    if (cause instanceof ProtobufError) {
      throw new AnkiError(
        'BAD_PROTOBUF',
        `Malformed protobuf in the collection: ${cause.message}`,
        {
          cause,
        },
      );
    }
    // Missing tables or columns, wrong types and similar schema problems from SQLite.
    throw new AnkiError('BAD_SCHEMA', 'The collection does not have the expected Anki schema', {
      cause,
    });
  } finally {
    db.close();
  }
}

/**
 * Legacy collections have no stock kind, so copies are recognised by the field tags Anki sets
 * on image occlusion fields (0 occlusions, 1 image) together with Anki's occlusion markup, or,
 * without tags, by the English field names.
 */
export function looksLikeImageOcclusion(nt: Omit<AnkiNotetype, 'isImageOcclusion'>): boolean {
  if (nt.kind !== 'cloze') return false;
  // Anki tags the fields of its stock cloze type too (0 text, 1 back extra), so the tags alone
  // say nothing: an occlusion copy also carries Anki's occlusion markup in a template or the CSS.
  const markup = [nt.css, ...nt.templates.flatMap((t) => [t.questionFormat, t.answerFormat])].some(
    (s) => /image-occlusion|imageOcclusion/.test(s),
  );
  const tags = new Set(nt.fields.map((f) => f.tag));
  if (markup && tags.has(IO_TAG_OCCLUSIONS) && tags.has(IO_TAG_IMAGE)) return true;
  const names = new Set(nt.fields.map((f) => f.name));
  return names.has('Occlusion') && names.has('Image');
}

/** Anki's `ImageOcclusionField` values used as field tags. */
const IO_TAG_OCCLUSIONS = 0;
const IO_TAG_IMAGE = 1;
