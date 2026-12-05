import initSqlJs from 'sql.js';
import type { Database, SqlJsStatic, SqlValue } from 'sql.js';
import { unzipSync } from 'fflate';
import { decompress as zstdDecompress } from 'fzstd';
import { parseMessage, pbString } from './protobuf.js';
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
  type ReadOptions,
} from './types.js';

const STOCK_KIND_IMAGE_OCCLUSION = 6;
const FIELD_SEP = '\x1f';
const DUMMY_MARKER = 'Please update to the latest Anki version';

let sqlPromise: Promise<SqlJsStatic> | undefined;

function loadSql(options: ReadOptions['sqlJs']): Promise<SqlJsStatic> {
  sqlPromise ??= initSqlJs(options ?? {});
  return sqlPromise;
}

export function isZstd(data: Uint8Array): boolean {
  return (
    data.length >= 4 && data[0] === 0x28 && data[1] === 0xb5 && data[2] === 0x2f && data[3] === 0xfd
  );
}

function unzstd(data: Uint8Array, what: string): Uint8Array {
  try {
    return zstdDecompress(data);
  } catch (cause) {
    throw new AnkiError('BAD_COMPRESSION', `Cannot decompress ${what}`, { cause });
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
        if (f.config instanceof Uint8Array) {
          for (const p of parseMessage(f.config)) {
            if (p.field === 1) sticky = p.num === 1;
            else if (p.field === 2) rtl = p.num === 1;
            else if (p.field === 5) description = pbString(p);
          }
        }
        return { ord: num(f.ord), name: str(f.name), sticky, rtl, description };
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

function parseMediaList(raw: Uint8Array | undefined): MediaList {
  const entries = new Map<string, string>();
  if (!raw || raw.length === 0) return { entries, compressed: false };

  if (isZstd(raw)) {
    const msg = parseMessage(unzstd(raw, 'media list'));
    let index = 0;
    try {
      for (const f of msg) {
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

function makeMedia(zip: Uint8Array, list: MediaList): AnkiMedia {
  return {
    names: () => [...list.entries.keys()],
    get(name) {
      const zipName = list.entries.get(name);
      if (zipName === undefined) return null;
      // Inflate only this single entry, the rest of the archive stays untouched.
      const files = unzipSync(zip, { filter: (f) => f.name === zipName });
      const data = files[zipName];
      if (!data) return null;
      return list.compressed && isZstd(data) ? unzstd(data, `media file ${name}`) : data;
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

  // Listing only: the filter rejects every entry, so nothing gets inflated.
  const names: string[] = [];
  try {
    unzipSync(data, {
      filter: (f) => {
        names.push(f.name);
        return false;
      },
    });
  } catch (cause) {
    throw new AnkiError('NOT_A_ZIP', 'The file is not a ZIP archive', { cause });
  }

  const has = (n: string) => names.includes(n);
  let variant: AnkiVariant;
  if (has('collection.anki21b')) variant = 'anki21b';
  else if (has('collection.anki21')) variant = 'anki21';
  else if (has('collection.anki2')) variant = 'anki2';
  else throw new AnkiError('NO_COLLECTION', 'No collection.anki* file in the package');

  const pick = (...wanted: string[]): Record<string, Uint8Array> =>
    unzipSync(data, { filter: (f) => wanted.includes(f.name) });

  const SQL = await loadSql(options.sqlJs);

  // Detect the placeholder `collection.anki2` that new Anki versions ship next to the real file.
  let dummyDetected = false;
  if (has('collection.anki2')) {
    const bytes = pick('collection.anki2')['collection.anki2'];
    if (bytes) {
      const dummyDb = openDb(SQL, bytes);
      try {
        dummyDetected = isDummyDb(dummyDb);
      } finally {
        dummyDb.close();
      }
    }
  }
  if (variant === 'anki2' && dummyDetected) {
    throw new AnkiError(
      'DUMMY_ONLY',
      'The package only contains the placeholder collection (exported without the latest format)',
    );
  }

  const dbName = `collection.${variant}`;
  let dbBytes = pick(dbName)[dbName];
  if (!dbBytes) throw new AnkiError('NO_COLLECTION', `${dbName} could not be extracted`);
  if (variant === 'anki21b' || isZstd(dbBytes)) dbBytes = unzstd(dbBytes, dbName);

  const mediaRaw = pick('media').media;
  const mediaList = parseMediaList(mediaRaw);
  const media = makeMedia(data, mediaList);

  const db = openDb(SQL, dbBytes);
  try {
    dbBytes = new Uint8Array(0); // let the GC reclaim the decompressed copy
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
  } finally {
    db.close();
  }
}

/** Legacy collections have no stock kind, so copies are recognised by their field names. */
function looksLikeImageOcclusion(nt: AnkiNotetype): boolean {
  if (nt.kind !== 'cloze') return false;
  const names = new Set(nt.fields.map((f) => f.name));
  return names.has('Occlusion') && names.has('Image');
}
