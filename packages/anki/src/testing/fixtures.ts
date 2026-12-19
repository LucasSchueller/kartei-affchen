/**
 * Generates Anki test packages of every variant from self-written content.
 * No real data is involved (CLAUDE.md rule 3). Generated files are never committed.
 */
import { zstdCompressSync } from 'node:zlib';
import initSqlJs from 'sql.js';
import type { Database, SqlJsStatic } from 'sql.js';
import { zipSync } from 'fflate';
import { encBytes, encString, encUint } from '../protobuf.js';

export const SEP = '\x1f';
export const CREATED = 1_700_000_000; // collection creation, seconds
const enc = new TextEncoder();

export interface SpecField {
  name: string;
  sticky?: boolean;
  /** Anki's field tag (image occlusion: 0 occlusions, 1 image, 2 header, 3 back extra, 4 comments). */
  tag?: number;
}
export interface SpecTemplate {
  name: string;
  qfmt: string;
  afmt: string;
}
export interface SpecNotetype {
  id: number;
  name: string;
  cloze: boolean;
  stockKind?: number;
  css: string;
  fields: SpecField[];
  templates: SpecTemplate[];
}
export interface SpecDeck {
  id: number;
  name: string;
}
export interface SpecNote {
  id: number;
  guid: string;
  mid: number;
  tags: string[];
  fields: string[];
  did: number;
  /** Template ords (or cloze ords) that produce cards. */
  ords: number[];
}

const NOTETYPES: SpecNotetype[] = [
  {
    id: 1001,
    name: 'Basic',
    cloze: false,
    css: '.card { font-family: arial; }',
    fields: [{ name: 'Front' }, { name: 'Back' }],
    templates: [{ name: 'Card 1', qfmt: '{{Front}}', afmt: '{{FrontSide}}<hr id=answer>{{Back}}' }],
  },
  {
    id: 1002,
    name: 'Basic (and reversed card)',
    cloze: false,
    css: '.card { font-family: arial; }',
    fields: [{ name: 'Front' }, { name: 'Back' }],
    templates: [
      { name: 'Card 1', qfmt: '{{Front}}', afmt: '{{FrontSide}}<hr id=answer>{{Back}}' },
      { name: 'Card 2', qfmt: '{{Back}}', afmt: '{{FrontSide}}<hr id=answer>{{Front}}' },
    ],
  },
  {
    id: 1003,
    name: 'Cloze',
    cloze: true,
    css: '.cloze { font-weight: bold; }',
    fields: [{ name: 'Text' }, { name: 'Back Extra' }],
    templates: [
      { name: 'Cloze', qfmt: '{{cloze:Text}}', afmt: '{{cloze:Text}}<br>{{Back Extra}}' },
    ],
  },
  {
    id: 1004,
    name: 'Image Occlusion',
    cloze: true,
    stockKind: 6,
    css: '#image-occlusion-canvas { position: absolute; }',
    fields: [
      { name: 'Occlusion' },
      { name: 'Image' },
      { name: 'Header' },
      { name: 'Back Extra' },
      { name: 'Comments' },
    ],
    templates: [
      {
        name: 'Image Occlusion',
        qfmt: '{{#Header}}<div>{{Header}}</div>{{/Header}}<div id="io-header"></div>',
        afmt: '{{Image}}{{Back Extra}}',
      },
    ],
  },
];

const DECKS: SpecDeck[] = [
  { id: 1, name: 'Default' },
  { id: 100, name: 'Biologie' },
  { id: 101, name: 'Biologie::Zelle' },
  { id: 102, name: 'Biologie::Zelle::Organellen' },
  { id: 103, name: 'Sprachen' },
];

const occlusion = (n: number) =>
  Array.from(
    { length: n },
    (_, i) => `{{c${i + 1}::image-occlusion:rect:left=.${i + 1}:top=.2:width=.1:height=.1}}`,
  ).join('');

const NOTES: SpecNote[] = [
  {
    id: 5001,
    guid: 'g-basic-1',
    mid: 1001,
    tags: ['zelle', 'grundlagen'],
    fields: ['Wo entsteht ATP?<br><img src="zelle.png">', 'In den Mitochondrien'],
    did: 101,
    ords: [0],
  },
  {
    id: 5002,
    guid: 'g-basic-2',
    mid: 1001,
    tags: ['zelle'],
    fields: ['Zellkern', 'Enthält die DNA'],
    did: 101,
    ords: [0],
  },
  {
    id: 5003,
    guid: 'g-basic-3',
    mid: 1001,
    tags: [],
    fields: ['Ribosom', 'Proteinsynthese'],
    did: 101,
    ords: [0],
  },
  {
    id: 5004,
    guid: 'g-rev-1',
    mid: 1002,
    tags: ['vokabeln'],
    fields: ['Hund [sound:aussprache.mp3]', 'dog'],
    did: 103,
    ords: [0, 1],
  },
  {
    id: 5005,
    guid: 'g-rev-2',
    mid: 1002,
    tags: ['vokabeln'],
    fields: ['Katze', 'cat'],
    did: 103,
    ords: [0, 1],
  },
  {
    id: 5006,
    guid: 'g-cloze-1',
    mid: 1003,
    tags: ['organellen'],
    fields: ['{{c1::Mitochondrium}} bildet {{c2::ATP}}', 'Kraftwerk'],
    did: 102,
    ords: [0, 1],
  },
  {
    id: 5007,
    guid: 'g-cloze-2',
    mid: 1003,
    tags: ['organellen'],
    fields: ['Der {{c1::Zellkern}} enthält DNA', ''],
    did: 102,
    ords: [0],
  },
  {
    id: 5008,
    guid: 'g-io-1',
    mid: 1004,
    tags: ['bild'],
    fields: [occlusion(2), '<img src="zelle.png">', 'Zelle', '', ''],
    did: 102,
    ords: [0, 1],
  },
  {
    id: 5009,
    guid: 'g-io-2',
    mid: 1004,
    tags: ['bild'],
    fields: [occlusion(3), '<img src="zelle.png">', 'Zelle 2', '', ''],
    did: 102,
    ords: [0, 1, 2],
  },
];

const MEDIA: Record<string, Uint8Array> = {
  'zelle.png': Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]),
  'aussprache.mp3': Uint8Array.from([0x49, 0x44, 0x33, 3, 0, 0, 0, 0, 0, 0, 9, 9, 9]),
};

/** Numbers every generated variant must yield. */
export const EXPECTED = {
  decks: DECKS.length,
  notetypes: NOTETYPES.length,
  notes: NOTES.length,
  cards: NOTES.reduce((n, note) => n + note.ords.length, 0),
  /** Number of cards that carry review history. */
  reviewedCards: 10,
  revlog: 20,
  media: Object.keys(MEDIA).length,
  imageOcclusionCards: 5,
} as const;

export const MEDIA_FILES = MEDIA;

// ---------------------------------------------------------------- database writers

export const LEGACY_DDL = `
create table col (id integer primary key, crt integer not null, mod integer not null, scm integer not null,
  ver integer not null, dty integer not null, usn integer not null, ls integer not null,
  conf text not null, models text not null, decks text not null, dconf text not null, tags text not null);
create table notes (id integer primary key, guid text not null, mid integer not null, mod integer not null,
  usn integer not null, tags text not null, flds text not null, sfld integer not null, csum integer not null,
  flags integer not null, data text not null);
create table cards (id integer primary key, nid integer not null, did integer not null, ord integer not null,
  mod integer not null, usn integer not null, type integer not null, queue integer not null, due integer not null,
  ivl integer not null, factor integer not null, reps integer not null, lapses integer not null,
  left integer not null, odue integer not null, odid integer not null, flags integer not null, data text not null);
create table revlog (id integer primary key, cid integer not null, usn integer not null, ease integer not null,
  ivl integer not null, lastIvl integer not null, factor integer not null, time integer not null, type integer not null);
create table graves (usn integer not null, oid integer not null, type integer not null);
`;

export const V18_DDL = `
create table notetypes (id integer not null primary key, name text not null, mtime_secs integer not null,
  usn integer not null, config blob not null);
create table fields (ntid integer not null, ord integer not null, name text not null, config blob not null,
  primary key (ntid, ord));
create table templates (ntid integer not null, ord integer not null, name text not null, mtime_secs integer not null,
  usn integer not null, config blob not null, primary key (ntid, ord));
create table decks (id integer primary key not null, name text not null, mtime_secs integer not null,
  usn integer not null, common blob not null, kind blob not null);
create table tags (tag text not null primary key, usn integer not null);
`;

function insertCommon(db: Database, notes: SpecNote[], withReviews: boolean): void {
  for (const n of notes) {
    db.run('insert into notes values (?,?,?,?,?,?,?,?,?,?,?)', [
      n.id,
      n.guid,
      n.mid,
      CREATED + 10,
      -1,
      n.tags.length ? ` ${n.tags.join(' ')} ` : '',
      n.fields.join(SEP),
      n.fields[0] ?? '',
      0,
      0,
      '',
    ]);
  }
  let cardIndex = 0;
  for (const n of notes) {
    for (const ord of n.ords) {
      const reviewed = withReviews && cardIndex < EXPECTED.reviewedCards;
      const id = 9000 + cardIndex;
      db.run('insert into cards values (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)', [
        id,
        n.id,
        n.did,
        ord,
        CREATED + 20,
        -1,
        reviewed ? 2 : 0,
        reviewed ? 2 : 0,
        reviewed ? 40 + cardIndex : cardIndex,
        reviewed ? 10 + cardIndex : 0,
        reviewed ? 2500 : 0,
        reviewed ? 2 : 0,
        reviewed && cardIndex === 0 ? 1 : 0,
        0,
        0,
        0,
        0,
        '{}',
      ]);
      if (reviewed) {
        const base = (CREATED + 86_400 * 2 * (cardIndex + 1)) * 1000;
        db.run('insert into revlog values (?,?,?,?,?,?,?,?,?)', [
          base,
          id,
          -1,
          3,
          -60,
          0,
          0,
          4200,
          0,
        ]);
        db.run('insert into revlog values (?,?,?,?,?,?,?,?,?)', [
          base + 86_400_000,
          id,
          -1,
          3,
          10 + cardIndex,
          -60,
          2500,
          3100,
          1,
        ]);
      }
      cardIndex++;
    }
  }
}

export function colRow(db: Database, models: string, decks: string): void {
  db.run('insert into col values (1,?,?,?,?,0,0,0,?,?,?,?,?)', [
    CREATED,
    CREATED,
    CREATED * 1000,
    models ? 11 : 18,
    '{}',
    models,
    decks,
    '{}',
    '{}',
  ]);
}

function writeLegacy(
  SQL: SqlJsStatic,
  notetypes: SpecNotetype[],
  decks: SpecDeck[],
  notes: SpecNote[],
): Uint8Array {
  const db = new SQL.Database();
  try {
    db.run(LEGACY_DDL);
    const models: Record<string, unknown> = {};
    for (const nt of notetypes) {
      models[String(nt.id)] = {
        id: nt.id,
        name: nt.name,
        type: nt.cloze ? 1 : 0,
        css: nt.css,
        sortf: 0,
        flds: nt.fields.map((f, ord) => ({
          name: f.name,
          ord,
          sticky: f.sticky ?? false,
          rtl: false,
        })),
        tmpls: nt.templates.map((t, ord) => ({ name: t.name, ord, qfmt: t.qfmt, afmt: t.afmt })),
      };
    }
    const deckJson: Record<string, unknown> = {};
    for (const d of decks) deckJson[String(d.id)] = { id: d.id, name: d.name, desc: '', dyn: 0 };
    colRow(db, JSON.stringify(models), JSON.stringify(deckJson));
    insertCommon(db, notes, true);
    return db.export();
  } finally {
    db.close();
  }
}

function writeV18(SQL: SqlJsStatic): Uint8Array {
  const db = new SQL.Database();
  try {
    db.run(LEGACY_DDL.replace(/create table graves[^;]*;/, ''));
    db.run(V18_DDL);
    colRow(db, '', '');
    for (const nt of NOTETYPES) {
      const config = Uint8Array.from([
        ...encUint(1, nt.cloze ? 1 : 0),
        ...encUint(2, 0),
        ...encString(3, nt.css),
        ...(nt.stockKind === undefined ? [] : encUint(9, nt.stockKind)),
      ]);
      db.run('insert into notetypes values (?,?,?,?,?)', [nt.id, nt.name, CREATED, -1, config]);
      nt.fields.forEach((f, ord) => {
        const cfg = Uint8Array.from([
          ...encUint(1, f.sticky ? 1 : 0),
          ...encString(3, 'Arial'),
          ...encUint(4, 20),
        ]);
        db.run('insert into fields values (?,?,?,?)', [nt.id, ord, f.name, cfg]);
      });
      nt.templates.forEach((t, ord) => {
        const cfg = Uint8Array.from([...encString(1, t.qfmt), ...encString(2, t.afmt)]);
        db.run('insert into templates values (?,?,?,?,?,?)', [
          nt.id,
          ord,
          t.name,
          CREATED,
          -1,
          cfg,
        ]);
      });
    }
    for (const d of DECKS) {
      const kind = Uint8Array.from(encBytes(1, new Uint8Array(0)));
      db.run('insert into decks values (?,?,?,?,?,?)', [
        d.id,
        d.name.split('::').join(SEP),
        CREATED,
        -1,
        new Uint8Array(0),
        kind,
      ]);
    }
    insertCommon(db, NOTES, true);
    return db.export();
  } finally {
    db.close();
  }
}

/** The placeholder Anki ships as `collection.anki2` next to a newer collection file. */
function writeDummy(SQL: SqlJsStatic): Uint8Array {
  const nt = NOTETYPES[0] as SpecNotetype;
  const note: SpecNote = {
    id: 1,
    guid: 'dummy',
    mid: nt.id,
    tags: [],
    fields: [
      'Please update to the latest Anki version, then import the .colpkg/.apkg file again.',
      '',
    ],
    did: 1,
    ords: [0],
  };
  return writeLegacy(SQL, [nt], [{ id: 1, name: 'Default' }], [note]);
}

// ---------------------------------------------------------------- package writers

export const zstd = (data: Uint8Array): Uint8Array => new Uint8Array(zstdCompressSync(data));

export function mediaJson(media: Record<string, Uint8Array> = MEDIA): Uint8Array {
  const map: Record<string, string> = {};
  Object.keys(media).forEach((name, i) => {
    map[String(i)] = name;
  });
  return enc.encode(JSON.stringify(map));
}

export function mediaProtobuf(media: Record<string, Uint8Array> = MEDIA): Uint8Array {
  const bytes: number[] = [];
  for (const [name, data] of Object.entries(media)) {
    // MediaEntry { name = 1; size = 2; sha1 = 3 }
    const entry = [
      ...encString(1, name),
      ...encUint(2, data.length),
      ...encBytes(3, new Uint8Array(20)),
    ];
    bytes.push(...encBytes(1, Uint8Array.from(entry)));
  }
  return zstd(Uint8Array.from(bytes));
}

export type Entries = Record<string, Uint8Array>;

export function mediaEntries(
  compressed: boolean,
  media: Record<string, Uint8Array> = MEDIA,
): Entries {
  const out: Entries = {};
  Object.values(media).forEach((data, i) => {
    out[String(i)] = compressed ? zstd(data) : data;
  });
  return out;
}

export const meta = (version: number): Uint8Array => Uint8Array.from(encUint(1, version));

export function pack(entries: Entries): Uint8Array {
  // Media is mostly stored uncompressed in real packages, level 0 keeps this fast.
  return zipSync(entries, { level: 0 });
}

export const VARIANTS = [
  'apkg-anki21b',
  'apkg-anki21',
  'apkg-anki2',
  'colpkg-anki21b',
  'colpkg-anki2',
  'apkg-dummy-only',
] as const;
export type VariantName = (typeof VARIANTS)[number];

export async function buildFixtures(): Promise<Record<VariantName, Uint8Array>> {
  const SQL = await initSqlJs();
  const legacy = writeLegacy(SQL, NOTETYPES, DECKS, NOTES);
  const v18 = writeV18(SQL);
  const dummy = writeDummy(SQL);
  return {
    'apkg-anki21b': pack({
      meta: meta(3),
      'collection.anki21b': zstd(v18),
      'collection.anki2': dummy,
      media: mediaProtobuf(),
      ...mediaEntries(true),
    }),
    'apkg-anki21': pack({
      meta: meta(2),
      'collection.anki21': legacy,
      'collection.anki2': dummy,
      media: mediaJson(),
      ...mediaEntries(false),
    }),
    'apkg-anki2': pack({
      'collection.anki2': legacy,
      media: mediaJson(),
      ...mediaEntries(false),
    }),
    'colpkg-anki21b': pack({
      meta: meta(3),
      'collection.anki21b': zstd(v18),
      'collection.anki2': dummy,
      media: mediaProtobuf(),
      ...mediaEntries(true),
    }),
    'colpkg-anki2': pack({
      'collection.anki2': legacy,
      media: mediaJson(),
      ...mediaEntries(false),
    }),
    'apkg-dummy-only': pack({ 'collection.anki2': dummy, media: enc.encode('{}') }),
  };
}
