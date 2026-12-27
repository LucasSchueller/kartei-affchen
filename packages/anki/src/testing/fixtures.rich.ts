/**
 * Rich Anki test packages for the import mapping (ADR 0015): German notetype names, structural
 * variants, HTML features, media edge cases, native and add-on image occlusion, review history
 * of every kind and every card state. All content is invented (biology, languages), the files
 * are generated at test time and never committed (CLAUDE.md rule 3).
 */
import initSqlJs from 'sql.js';
import type { Database, SqlJsStatic } from 'sql.js';
import { encBytes, encString, encUint } from '../protobuf.js';
import {
  colRow,
  CREATED,
  LEGACY_DDL,
  mediaEntries,
  mediaJson,
  mediaProtobuf,
  meta,
  pack,
  SEP,
  V18_DDL,
  zstd,
  type SpecDeck,
  type SpecNote,
  type SpecNotetype,
} from './fixtures.js';
import { makePng } from './png.js';

const enc = new TextEncoder();
const DAY = 86_400;

export interface RichDeck extends SpecDeck {
  filtered?: boolean;
}
export interface RichCard {
  id: number;
  noteId: number;
  did: number;
  ord: number;
  type: number;
  queue: number;
  due: number;
  ivl: number;
  factor: number;
  reps: number;
  lapses: number;
  left: number;
  odue: number;
  odid: number;
  flags: number;
}
export interface RichRevlog {
  cardId: number;
  /** Days after collection creation. */
  day: number;
  type: number;
  ease: number;
  ivl: number;
  lastIvl: number;
  factor: number;
  time: number;
}

export interface RichSpec {
  notetypes: SpecNotetype[];
  decks: RichDeck[];
  notes: SpecNote[];
  cards: RichCard[];
  revlog: RichRevlog[];
  media: Record<string, Uint8Array>;
}

// ---------------------------------------------------------------- notetypes

const CSS = '.card { font-family: arial; }';
const tpl = (name: string, qfmt: string, afmt: string) => ({ name, qfmt, afmt });
const FRONT_BACK = '{{FrontSide}}<hr id=answer>';

/** Ids of the notetypes, so tests can refer to them. */
export const NT = {
  basic: 2001,
  optionalReverse: 2002,
  typing: 2003,
  cloze: 2004,
  threeTemplates: 2005,
  occlusion: 2006,
  occlusionAddon: 2007,
} as const;

const NOTETYPES: SpecNotetype[] = [
  {
    id: NT.basic,
    name: 'Einfach',
    cloze: false,
    css: CSS,
    fields: [{ name: 'Vorderseite' }, { name: 'Rückseite' }],
    templates: [tpl('Karte 1', '{{Vorderseite}}', `${FRONT_BACK}{{Rückseite}}`)],
  },
  {
    id: NT.optionalReverse,
    name: 'Einfach (optional umgekehrte Karte)',
    cloze: false,
    css: CSS,
    fields: [{ name: 'Vorderseite' }, { name: 'Rückseite' }, { name: 'Umgekehrt hinzufügen' }],
    templates: [
      tpl('Karte 1', '{{Vorderseite}}', `${FRONT_BACK}{{Rückseite}}`),
      tpl(
        'Karte 2',
        '{{#Umgekehrt hinzufügen}}{{Rückseite}}{{/Umgekehrt hinzufügen}}',
        `${FRONT_BACK}{{Vorderseite}}`,
      ),
    ],
  },
  {
    id: NT.typing,
    name: 'Einfach (Antwort eintippen)',
    cloze: false,
    css: CSS,
    fields: [{ name: 'Vorderseite' }, { name: 'Rückseite' }],
    templates: [
      tpl('Karte 1', '{{Vorderseite}}<br>{{type:Rückseite}}', `${FRONT_BACK}{{type:Rückseite}}`),
    ],
  },
  {
    id: NT.cloze,
    name: 'Lückentext',
    cloze: true,
    css: '.cloze { font-weight: bold; }',
    // Real Anki tags the fields of its cloze type as well (0 text, 1 back extra): not an occlusion.
    fields: [
      { name: 'Text', tag: 0 },
      { name: 'Zusatz', tag: 1 },
    ],
    templates: [tpl('Lückentext', '{{cloze:Text}}', '{{cloze:Text}}<br>{{Zusatz}}')],
  },
  {
    id: NT.threeTemplates,
    name: 'Vokabel mit drei Richtungen',
    cloze: false,
    css: CSS,
    fields: [{ name: 'Wort' }, { name: 'Bedeutung' }, { name: 'Beispiel' }, { name: 'Aussprache' }],
    templates: [
      tpl('Wort zu Bedeutung', '{{Wort}}', `${FRONT_BACK}{{Bedeutung}}`),
      tpl('Bedeutung zu Wort', '{{Bedeutung}}', `${FRONT_BACK}{{Wort}}<br>{{Aussprache}}`),
      tpl('Beispiel', '{{#Beispiel}}{{Beispiel}}{{/Beispiel}}', `${FRONT_BACK}{{Wort}}`),
    ],
  },
  {
    id: NT.occlusion,
    name: 'Bildverdeckung (Kopie)',
    cloze: true,
    stockKind: 6,
    css: '#image-occlusion-canvas { position: absolute; }',
    // German field names: found by Anki's field tags, never by name.
    fields: [
      { name: 'Verdeckung', tag: 0 },
      { name: 'Bild', tag: 1 },
      { name: 'Kopfzeile', tag: 2 },
      { name: 'Rückseite Extra', tag: 3 },
      { name: 'Kommentare', tag: 4 },
    ],
    templates: [
      tpl(
        'Bildverdeckung',
        '{{#Kopfzeile}}<div>{{Kopfzeile}}</div>{{/Kopfzeile}}{{cloze:Verdeckung}}',
        '{{Bild}}{{Rückseite Extra}}',
      ),
    ],
  },
  {
    id: NT.occlusionAddon,
    name: 'Bildverdeckung Zusatzmodul',
    cloze: false,
    css: CSS,
    fields: [
      { name: 'ID (hidden)' },
      { name: 'Header' },
      { name: 'Image' },
      { name: 'Question Mask' },
      { name: 'Footer' },
      { name: 'Remarks' },
      { name: 'Sources' },
      { name: 'Extra 1' },
      { name: 'Extra 2' },
      { name: 'Answer Mask' },
      { name: 'Original Mask' },
    ],
    templates: [
      tpl(
        'IO',
        '{{Header}}{{Image}}{{Question Mask}}',
        '{{Header}}{{Image}}{{Answer Mask}}{{Footer}}{{Remarks}}{{Sources}}',
      ),
    ],
  },
];

// ---------------------------------------------------------------- decks

export const DECK = {
  default: 1,
  biology: 100,
  cell: 101,
  organelles: 102,
  languages: 103,
  latin: 104,
  filtered: 105,
  empty: 106,
  orphan: 107,
} as const;

const DECKS: RichDeck[] = [
  { id: DECK.default, name: 'Default' },
  { id: DECK.biology, name: 'Biologie' },
  { id: DECK.cell, name: 'Biologie::Zelle' },
  { id: DECK.organelles, name: 'Biologie::Zelle::Organellen' },
  { id: DECK.languages, name: 'Sprachen' },
  { id: DECK.latin, name: 'Sprachen::Latein' },
  { id: DECK.filtered, name: 'Lernen für Freitag', filtered: true },
  { id: DECK.empty, name: 'Leerer Stapel' },
  // The parent "Prüfung" does not exist in the collection.
  { id: DECK.orphan, name: 'Prüfung::Woche 1' },
];

// ---------------------------------------------------------------- media

export const RICH_MEDIA: Record<string, Uint8Array> = {
  'zelle.png': makePng(8, 6),
  // Same bytes under a second name: must dedupe to one media id.
  'zelle-kopie.png': makePng(8, 6),
  'mitose bild.png': makePng(16, 12, [200, 40, 40]),
  'raster.png': makePng(200, 100, [20, 160, 60]),
  'gehirn.png': makePng(320, 240, [90, 90, 200]),
  'unbenutzt.png': makePng(4, 4, [0, 0, 0]),
  'aussprache.mp3': Uint8Array.from([0x49, 0x44, 0x33, 3, 0, 0, 0, 0, 0, 0, 9, 9, 9]),
  'schema.svg': enc.encode(
    '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10"/></svg>',
  ),
  'gehirn-O.svg': enc.encode(
    '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="240">' +
      '<g transform="translate(10,20)"><rect x="10" y="10" width="50" height="30"/>' +
      '<ellipse cx="100" cy="60" rx="20" ry="10"/></g>' +
      '<polygon points="200,100 250,100 225,150"/>' +
      '<g><rect x="150" y="20" width="40" height="40"/><rect x="200" y="20" width="40" height="40"/></g>' +
      '<rect x="20" y="180" width="60" height="30" transform="matrix(1 0 0 1 5 5)"/></svg>',
  ),
  // Add-on mask as the add-on writes it: the last top-level group (with a title) is the mask
  // layer, every mask node carries the id `<uuid>-<type>-<n>` (here not in layer order).
  'gehirn-ao-O.svg': enc.encode(
    '<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg" width="320" height="240">' +
      '<g><title>Hintergrund</title></g>' +
      '<g><title>Masken</title>' +
      '<rect id="5b7c0a2e-1f64-4d0a-9a53-3c2b7d9e8a10-ao-2" x="160" y="120" width="64" height="48" fill="#FFEBA2"/>' +
      '<rect id="5b7c0a2e-1f64-4d0a-9a53-3c2b7d9e8a10-ao-1" x="32" y="24" width="64" height="48" transform="rotate(30 64 48)"/>' +
      '<g id="5b7c0a2e-1f64-4d0a-9a53-3c2b7d9e8a10-ao-3"><ellipse cx="80" cy="180" rx="16" ry="12"/>' +
      '<circle cx="120" cy="180" r="10"/></g></g></svg>',
  ),
  /** Not a readable SVG: the add-on notes go the fallback way with their history. */
  'kaputt-O.svg': enc.encode(
    '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="240"><rect x="1"',
  ),
  'gehirn-Q.svg': enc.encode(
    '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="240">' +
      '<rect x="20" y="30" width="50" height="30" fill="#ff0000"/></svg>',
  ),
};

/** Referenced from a field but not part of the package. */
export const MISSING_MEDIA = 'fehlt.png';

// ---------------------------------------------------------------- notes

const occlusion = {
  /** All shape kinds, text label, rotation, `oi=1`; groups c1 (two shapes), c2 (polygon and text), c3 (rotated). */
  allShapes:
    '{{c1::image-occlusion:rect:left=.1:top=.2:width=.2:height=.1:oi=1}}' +
    '{{c1::image-occlusion:ellipse:left=.5:top=.5:rx=.1:ry=.05:oi=1}}' +
    '{{c2::image-occlusion:polygon:points=.6,.1 .8,.1 .7,.3:oi=1}}' +
    '{{c2::image-occlusion:text:text=Kern:left=.3:top=.7:scale=1:fs=24}}' +
    // Anki stores angles in steps of 1/10000 turn: 833 is 30 degrees.
    '{{c3::image-occlusion:rect:left=.2:top=.4:width=.2:height=.1:angle=833:oi=1}}',
  /** Pixel coordinates (Anki 23.10 stored pixels for a while) on a 200 x 100 image. */
  pixels: '{{c1::image-occlusion:rect:left=40:top=20:width=60:height=30}}',
  /** No `oi`, so the other shapes stay visible. */
  showRest:
    '{{c1::image-occlusion:rect:left=.1:top=.1:width=.2:height=.2}}' +
    '{{c2::image-occlusion:ellipse:left=.4:top=.4:rx=.1:ry=.1}}',
};

const IMG = (name: string) => `<img src="${name}">`;
const ioAddon = (
  uuid: string,
  mode: 'ao' | 'oa',
  n: number,
  remarks = '',
  originalMask = 'gehirn-O.svg',
): string[] => [
  `${uuid}-${mode}-${n}`,
  'Gehirn',
  IMG('gehirn.png'),
  IMG('gehirn-Q.svg'),
  'Fußzeile',
  remarks,
  '',
  '',
  '',
  IMG('gehirn-Q.svg'),
  IMG(originalMask),
];

export const UUID_AO = '5b7c0a2e-1f64-4d0a-9a53-3c2b7d9e8a10';
export const UUID_OA = 'c41d6e08-72a9-4b35-8f1e-a0d3b6c25e77';
export const UUID_BROKEN = '9e2a4c71-0b3d-4f58-a6e1-7d5c8b2f4a03';

function note(
  id: number,
  guid: string,
  mid: number,
  did: number,
  fields: string[],
  ords: number[],
  tags: string[] = [],
): SpecNote {
  return { id, guid, mid, did, fields, ords, tags };
}

/** Note ids by role, so tests can refer to them. */
export const NOTE = {
  htmlSubSup: 6001,
  htmlStyles: 6002,
  mathAndEntities: 6003,
  mediaCases: 6004,
  soundAndSvg: 6005,
  optionalWith: 6006,
  optionalWithout: 6007,
  typing: 6008,
  cloze: 6009,
  clozeEmptyCard: 6010,
  clozeHint: 6011,
  threeTemplates: 6012,
  threeTemplatesNoExample: 6013,
  ioAll: 6014,
  ioPixels: 6015,
  ioShowRest: 6016,
  ioAddonA1: 6017,
  ioAddonA2: 6018,
  ioAddonA3: 6019,
  ioAddonB1: 6020,
  ioAddonB2: 6021,
  inDefault: 6022,
  ioAddonC1: 6023,
  ioAddonC2: 6024,
  learning: 6030,
  review: 6031,
  relearning: 6032,
  filteredResched: 6033,
  filteredPreview: 6034,
  forgotten: 6035,
  stateWithoutLog: 6036,
  suspended: 6037,
  buriedScheduler: 6038,
  buriedUser: 6039,
  flagged: 6040,
  leech: 6041,
  rescheduled: 6042,
} as const;

function buildNotes(withDefaultCards: boolean): SpecNote[] {
  const sched = (id: number, label: string, tags: string[] = []) =>
    note(id, `g-${label}`, NT.basic, DECK.cell, [`Frage ${label}`, `Antwort ${label}`], [0], tags);
  const notes: SpecNote[] = [
    note(
      NOTE.htmlSubSup,
      'g-html-subsup',
      NT.basic,
      DECK.cell,
      [
        'Wasser: H<sub>2</sub>O und Na<sup>+</sup>, x<sub>i</sub>',
        'CO<sub>2</sub> und Ca<sup>2+</sup>',
      ],
      [0],
      ['chemie'],
    ),
    note(
      NOTE.htmlStyles,
      'g-html-styles',
      NT.basic,
      DECK.cell,
      [
        '<b>fett</b> <i>kursiv</i> <u>unterstrichen</u> <s>durch</s>',
        '<span style="color:#ff0000">rot</span> <font color="blue">blau</font>' +
          '<table><tr><td>a</td><td>b</td></tr><tr><td>c</td><td>d</td></tr></table>' +
          '<ul><li>eins</li><li>zwei</li></ul><a href="https://example.org/x">Link</a>' +
          '<a href="javascript:alert(1)">böse</a>',
      ],
      [0],
    ),
    note(
      NOTE.mathAndEntities,
      'g-math',
      NT.basic,
      DECK.cell,
      [
        'Energie \\(E=mc^2\\) und \\[x^2 + y^2\\]',
        'a&nbsp;b &amp; &lt;c&gt;<script>alert(1)</script><div>Absatz</div><div>Zwei</div>',
      ],
      [0],
    ),
    note(
      NOTE.mediaCases,
      'g-media',
      NT.basic,
      DECK.cell,
      [
        `${IMG('zelle.png')} ${IMG('zelle-kopie.png')}`,
        `${IMG('mitose%20bild.png')} ${IMG(MISSING_MEDIA)}`,
      ],
      [0],
    ),
    note(
      NOTE.soundAndSvg,
      'g-sound-svg',
      NT.basic,
      DECK.latin,
      ['Hund [sound:aussprache.mp3]', `canis ${IMG('schema.svg')}`],
      [0],
      ['vokabeln'],
    ),
    note(
      NOTE.optionalWith,
      'g-opt-with',
      NT.optionalReverse,
      DECK.languages,
      ['Katze', 'cat', 'y'],
      [0, 1],
    ),
    note(
      NOTE.optionalWithout,
      'g-opt-without',
      NT.optionalReverse,
      DECK.languages,
      ['Maus', 'mouse', ''],
      [0],
    ),
    note(NOTE.typing, 'g-typing', NT.typing, DECK.languages, ['Pferd', 'horse'], [0]),
    note(
      NOTE.cloze,
      'g-cloze',
      NT.cloze,
      DECK.organelles,
      ['{{c1::Mitose}} und {{c2::Meiose}}', 'Zellteilung'],
      [0, 1],
    ),
    // Card with ord 2 has no {{c3::...}} in the text: an empty card.
    note(
      NOTE.clozeEmptyCard,
      'g-cloze-empty',
      NT.cloze,
      DECK.organelles,
      ['Die {{c1::Zelle}} ist die kleinste Einheit', ''],
      [0, 2],
    ),
    note(
      NOTE.clozeHint,
      'g-cloze-hint',
      NT.cloze,
      DECK.organelles,
      ['{{c1::Chloroplast::Organell}} macht Zucker', 'Photosynthese'],
      [0],
    ),
    note(
      NOTE.threeTemplates,
      'g-three',
      NT.threeTemplates,
      DECK.latin,
      ['aqua', 'Wasser', 'Aqua est vita.', '[sound:aussprache.mp3]'],
      [0, 1, 2],
    ),
    note(
      NOTE.threeTemplatesNoExample,
      'g-three-2',
      NT.threeTemplates,
      DECK.latin,
      ['terra', 'Erde', '', ''],
      [0, 1],
    ),
    note(
      NOTE.ioAll,
      'g-io-all',
      NT.occlusion,
      DECK.organelles,
      [occlusion.allShapes, IMG('zelle.png'), 'Zelle', 'Zusatz', 'Anmerkung'],
      [0, 1, 2],
      ['bild'],
    ),
    note(
      NOTE.ioPixels,
      'g-io-pixels',
      NT.occlusion,
      DECK.organelles,
      [occlusion.pixels, IMG('raster.png'), '', '', ''],
      [0],
      ['bild'],
    ),
    note(
      NOTE.ioShowRest,
      'g-io-rest',
      NT.occlusion,
      DECK.organelles,
      [occlusion.showRest, IMG('zelle-kopie.png'), '', '', ''],
      [0, 1],
      ['bild'],
    ),
    note(
      NOTE.ioAddonA1,
      'g-ioe-a1',
      NT.occlusionAddon,
      DECK.organelles,
      ioAddon(UUID_AO, 'ao', 1, 'Hinweis', 'gehirn-ao-O.svg'),
      [0],
      ['gehirn'],
    ),
    note(
      NOTE.ioAddonA2,
      'g-ioe-a2',
      NT.occlusionAddon,
      DECK.organelles,
      ioAddon(UUID_AO, 'ao', 2, 'Hinweis', 'gehirn-ao-O.svg'),
      [0],
      ['gehirn', 'lappen'],
    ),
    note(
      NOTE.ioAddonA3,
      'g-ioe-a3',
      NT.occlusionAddon,
      DECK.organelles,
      ioAddon(UUID_AO, 'ao', 3, 'Hinweis', 'gehirn-ao-O.svg'),
      [0],
      ['gehirn'],
    ),
    note(
      NOTE.ioAddonB1,
      'g-ioe-b1',
      NT.occlusionAddon,
      DECK.organelles,
      ioAddon(UUID_OA, 'oa', 1),
      [0],
    ),
    note(
      NOTE.ioAddonB2,
      'g-ioe-b2',
      NT.occlusionAddon,
      DECK.organelles,
      ioAddon(UUID_OA, 'oa', 2),
      [0],
    ),
    note(
      NOTE.ioAddonC1,
      'g-ioe-c1',
      NT.occlusionAddon,
      DECK.organelles,
      ioAddon(UUID_BROKEN, 'ao', 1, '', 'kaputt-O.svg'),
      [0],
    ),
    note(
      NOTE.ioAddonC2,
      'g-ioe-c2',
      NT.occlusionAddon,
      DECK.organelles,
      ioAddon(UUID_BROKEN, 'ao', 2, '', 'kaputt-O.svg'),
      [0],
    ),
    sched(NOTE.learning, 'lernend'),
    sched(NOTE.review, 'wiederholung'),
    sched(NOTE.relearning, 'wiederlernen'),
    sched(NOTE.filteredResched, 'gefiltert-umplanen'),
    sched(NOTE.filteredPreview, 'gefiltert-vorschau'),
    sched(NOTE.forgotten, 'vergessen'),
    sched(NOTE.stateWithoutLog, 'ohne-protokoll'),
    sched(NOTE.suspended, 'ausgesetzt'),
    sched(NOTE.buriedScheduler, 'zurueckgestellt-auto'),
    sched(NOTE.buriedUser, 'zurueckgestellt-nutzer'),
    sched(NOTE.flagged, 'markiert', ['marked']),
    sched(NOTE.leech, 'egel', ['leech']),
    sched(NOTE.rescheduled, 'umgeplant'),
  ];
  if (withDefaultCards) {
    notes.push(
      note(NOTE.inDefault, 'g-default', NT.basic, DECK.default, ['Standard', 'Karte'], [0]),
    );
  }
  return notes;
}

// ---------------------------------------------------------------- cards and review history

const CARD_BASE = 20_000;

function buildCards(notes: SpecNote[]): RichCard[] {
  const cards: RichCard[] = [];
  let i = 0;
  for (const n of notes) {
    for (const ord of n.ords) {
      cards.push({
        id: CARD_BASE + i++,
        noteId: n.id,
        did: n.did,
        ord,
        type: 0,
        queue: 0,
        due: i,
        ivl: 0,
        factor: 0,
        reps: 0,
        lapses: 0,
        left: 0,
        odue: 0,
        odid: 0,
        flags: 0,
      });
    }
  }
  return cards;
}

/** Card id of the first card of a note. */
export function cardIdOf(cards: RichCard[], noteId: number, ord = 0): number {
  const c = cards.find((x) => x.noteId === noteId && x.ord === ord);
  if (!c) throw new Error(`no card for note ${noteId} ord ${ord}`);
  return c.id;
}

function buildHistory(cards: RichCard[]): RichRevlog[] {
  const log: RichRevlog[] = [];
  const id = (noteId: number) => cardIdOf(cards, noteId);
  const set = (noteId: number, patch: Partial<RichCard>) => {
    Object.assign(cards.find((c) => c.id === id(noteId)) as RichCard, patch);
  };
  const entry = (
    noteId: number,
    day: number,
    type: number,
    ease: number,
    ivl: number,
    lastIvl: number,
    factor: number,
  ) => log.push({ cardId: id(noteId), day, type, ease, ivl, lastIvl, factor, time: 3000 });

  // Learning step: again, then good, card still in learning.
  set(NOTE.learning, { type: 1, queue: 1, due: CREATED + 10 * DAY, left: 1001, reps: 2 });
  entry(NOTE.learning, 1, 0, 1, -60, 0, 0);
  entry(NOTE.learning, 1, 0, 3, -600, -60, 0);

  // Learn, graduate, review good, review easy.
  set(NOTE.review, { type: 2, queue: 2, due: 60, ivl: 30, factor: 2600, reps: 4 });
  entry(NOTE.review, 1, 0, 3, -600, 0, 0);
  entry(NOTE.review, 2, 1, 3, 3, -600, 2500);
  entry(NOTE.review, 5, 1, 3, 9, 3, 2500);
  entry(NOTE.review, 14, 1, 4, 30, 9, 2600);

  // Lapse and relearn.
  set(NOTE.relearning, { type: 2, queue: 2, due: 40, ivl: 4, factor: 2300, reps: 5, lapses: 1 });
  entry(NOTE.relearning, 1, 0, 3, -600, 0, 0);
  entry(NOTE.relearning, 2, 1, 3, 3, -600, 2500);
  entry(NOTE.relearning, 6, 1, 1, -600, 3, 2300);
  entry(NOTE.relearning, 6, 2, 3, 4, -600, 2300);

  // Filtered deck, rescheduling on: review plus a type 3 entry with factor.
  set(NOTE.filteredResched, {
    did: DECK.filtered,
    odid: DECK.cell,
    odue: 55,
    type: 2,
    queue: 2,
    due: 50,
    ivl: 12,
    factor: 2500,
    reps: 3,
  });
  entry(NOTE.filteredResched, 1, 0, 3, -600, 0, 0);
  entry(NOTE.filteredResched, 3, 1, 3, 12, -600, 2500);
  entry(NOTE.filteredResched, 20, 3, 3, 14, 12, 2500);

  // Filtered deck, preview (rescheduling off): factor 0, queue 4.
  set(NOTE.filteredPreview, {
    did: DECK.filtered,
    odid: DECK.cell,
    odue: 70,
    type: 2,
    queue: 4,
    due: 1_700_000_000,
    ivl: 20,
    factor: 2500,
    reps: 3,
  });
  entry(NOTE.filteredPreview, 1, 0, 3, -600, 0, 0);
  entry(NOTE.filteredPreview, 4, 1, 3, 20, -600, 2500);
  entry(NOTE.filteredPreview, 21, 3, 2, 0, 20, 0);
  entry(NOTE.filteredPreview, 21, 3, 3, 0, 20, 0);

  // "Forget": a manual entry (type 4, ease 0, interval 0) resets the card to new.
  set(NOTE.forgotten, { type: 0, queue: 0, reps: 0 });
  entry(NOTE.forgotten, 1, 0, 3, -600, 0, 0);
  entry(NOTE.forgotten, 3, 1, 3, 3, -600, 2500);
  entry(NOTE.forgotten, 9, 4, 0, 0, 3, 0);

  // State without any review log (imported from a stripped collection).
  set(NOTE.stateWithoutLog, { type: 2, queue: 2, due: 90, ivl: 45, factor: 2500, reps: 6 });

  // Suspended, with a manual "set due date" entry (type 4, ease 0, positive interval).
  set(NOTE.suspended, { type: 2, queue: -1, due: 80, ivl: 10, factor: 2500, reps: 2 });
  entry(NOTE.suspended, 1, 0, 3, -600, 0, 0);
  entry(NOTE.suspended, 2, 1, 3, 3, -600, 2500);
  entry(NOTE.suspended, 8, 4, 0, 10, 3, 2500);

  set(NOTE.buriedScheduler, { type: 2, queue: -2, due: 81, ivl: 8, factor: 2500, reps: 2 });
  set(NOTE.buriedUser, { type: 2, queue: -3, due: 82, ivl: 8, factor: 2500, reps: 2 });
  for (const n of [NOTE.buriedScheduler, NOTE.buriedUser]) {
    entry(n, 1, 0, 3, -600, 0, 0);
    entry(n, 2, 1, 3, 8, -600, 2500);
  }

  // Flagged (red = 1, orange = 2, green = 3) and tagged "marked".
  set(NOTE.flagged, { type: 2, queue: 2, due: 83, ivl: 6, factor: 2500, reps: 2, flags: 3 });
  entry(NOTE.flagged, 1, 0, 3, -600, 0, 0);
  entry(NOTE.flagged, 2, 1, 3, 6, -600, 2500);

  // Leech: suspended with lapses.
  set(NOTE.leech, { type: 2, queue: -1, due: 84, ivl: 2, factor: 1800, reps: 12, lapses: 8 });
  entry(NOTE.leech, 1, 0, 3, -600, 0, 0);
  entry(NOTE.leech, 2, 1, 1, -600, 3, 2300);

  // Image occlusion: history on the second field of the native note, on one add-on note of
  // each group (kept per field after merging, kept on the fallback way).
  const at = (noteId: number, ord: number, day: number, type: number, ease: number, ivl: number) =>
    log.push({
      cardId: cardIdOf(cards, noteId, ord),
      day,
      type,
      ease,
      ivl,
      lastIvl: 0,
      factor: 0,
      time: 4000,
    });
  at(NOTE.ioAll, 1, 1, 0, 3, -600);
  at(NOTE.ioAll, 1, 3, 1, 3, 3);
  at(NOTE.ioAddonA2, 0, 1, 0, 3, -600);
  at(NOTE.ioAddonC1, 0, 1, 0, 3, -600);

  // Rescheduled from the browser (type 5).
  set(NOTE.rescheduled, { type: 2, queue: 2, due: 100, ivl: 30, factor: 2500, reps: 2 });
  entry(NOTE.rescheduled, 1, 0, 3, -600, 0, 0);
  entry(NOTE.rescheduled, 2, 1, 3, 3, -600, 2500);
  entry(NOTE.rescheduled, 10, 5, 0, 30, 3, 2500);

  return log;
}

/** Builds the rich collection. The default deck holds a card only if `withDefaultCards`. */
export function buildRichSpec(withDefaultCards: boolean): RichSpec {
  const notes = buildNotes(withDefaultCards);
  const cards = buildCards(notes);
  const revlog = buildHistory(cards);
  return { notetypes: NOTETYPES, decks: DECKS, notes, cards, revlog, media: RICH_MEDIA };
}

// ---------------------------------------------------------------- database writers

function insertRows(db: Database, spec: RichSpec): void {
  for (const n of spec.notes) {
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
  for (const c of spec.cards) {
    db.run('insert into cards values (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)', [
      c.id,
      c.noteId,
      c.did,
      c.ord,
      CREATED + 20,
      -1,
      c.type,
      c.queue,
      c.due,
      c.ivl,
      c.factor,
      c.reps,
      c.lapses,
      c.left,
      c.odue,
      c.odid,
      c.flags,
      '{}',
    ]);
  }
  spec.revlog.forEach((r, i) => {
    db.run('insert into revlog values (?,?,?,?,?,?,?,?,?)', [
      (CREATED + DAY * r.day) * 1000 + i,
      r.cardId,
      -1,
      r.ease,
      r.ivl,
      r.lastIvl,
      r.factor,
      r.time,
      r.type,
    ]);
  });
}

function writeRichLegacy(SQL: SqlJsStatic, spec: RichSpec): Uint8Array {
  const db = new SQL.Database();
  try {
    db.run(LEGACY_DDL);
    const models: Record<string, unknown> = {};
    for (const nt of spec.notetypes) {
      models[String(nt.id)] = {
        id: nt.id,
        name: nt.name,
        type: nt.cloze ? 1 : 0,
        css: nt.css,
        sortf: 0,
        flds: nt.fields.map((f, ord) => ({
          name: f.name,
          ord,
          sticky: false,
          rtl: false,
          ...(f.tag === undefined ? {} : { tag: f.tag }),
        })),
        tmpls: nt.templates.map((t, ord) => ({ name: t.name, ord, qfmt: t.qfmt, afmt: t.afmt })),
      };
    }
    const decks: Record<string, unknown> = {};
    for (const d of spec.decks) {
      decks[String(d.id)] = { id: d.id, name: d.name, desc: '', dyn: d.filtered ? 1 : 0 };
    }
    colRow(db, JSON.stringify(models), JSON.stringify(decks));
    insertRows(db, spec);
    return db.export();
  } finally {
    db.close();
  }
}

function writeRichV18(SQL: SqlJsStatic, spec: RichSpec): Uint8Array {
  const db = new SQL.Database();
  try {
    db.run(LEGACY_DDL.replace(/create table graves[^;]*;/, ''));
    db.run(V18_DDL);
    colRow(db, '', '');
    for (const nt of spec.notetypes) {
      const config = Uint8Array.from([
        ...encUint(1, nt.cloze ? 1 : 0),
        ...encUint(2, 0),
        ...encString(3, nt.css),
        ...(nt.stockKind === undefined ? [] : encUint(9, nt.stockKind)),
      ]);
      db.run('insert into notetypes values (?,?,?,?,?)', [nt.id, nt.name, CREATED, -1, config]);
      nt.fields.forEach((f, ord) => {
        const cfg = Uint8Array.from([
          ...encUint(1, 0),
          ...encString(3, 'Arial'),
          ...encUint(4, 20),
          ...(f.tag === undefined ? [] : encUint(10, f.tag)),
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
    for (const d of spec.decks) {
      // `kind` is a oneof: field 1 = normal deck, field 2 = filtered deck.
      const kind = Uint8Array.from(encBytes(d.filtered ? 2 : 1, new Uint8Array(0)));
      db.run('insert into decks values (?,?,?,?,?,?)', [
        d.id,
        d.name.split('::').join(SEP),
        CREATED,
        -1,
        new Uint8Array(0),
        kind,
      ]);
    }
    insertRows(db, spec);
    return db.export();
  } finally {
    db.close();
  }
}

// ---------------------------------------------------------------- packages

export const RICH_VARIANTS = ['colpkg-rich-anki2', 'colpkg-rich-anki21b'] as const;
export type RichVariantName = (typeof RICH_VARIANTS)[number];

/**
 * `colpkg-rich-anki2`: legacy schema, the default deck holds a card.
 * `colpkg-rich-anki21b`: current schema, the default deck is empty.
 */
export async function buildRichFixtures(): Promise<Record<RichVariantName, Uint8Array>> {
  const SQL = await initSqlJs();
  const withCards = buildRichSpec(true);
  const withoutCards = buildRichSpec(false);
  return {
    'colpkg-rich-anki2': pack({
      'collection.anki2': writeRichLegacy(SQL, withCards),
      media: mediaJson(RICH_MEDIA),
      ...mediaEntries(false, RICH_MEDIA),
    }),
    'colpkg-rich-anki21b': pack({
      meta: meta(3),
      'collection.anki21b': zstd(writeRichV18(SQL, withoutCards)),
      media: mediaProtobuf(RICH_MEDIA),
      ...mediaEntries(true, RICH_MEDIA),
    }),
  };
}

export const RICH_SPECS: Record<RichVariantName, RichSpec> = {
  'colpkg-rich-anki2': buildRichSpec(true),
  'colpkg-rich-anki21b': buildRichSpec(false),
};
