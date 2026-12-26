import { unzipSync } from 'fflate';
import { DEFAULT_LIMITS, extract } from '../reader.js';
import { renderTemplate, templateRefs } from '../mapping/template.js';
import { ANKI_DEFAULT_DECK_ID } from '../mapping/ids.js';
import {
  AnkiError,
  type AnkiCard,
  type AnkiCollection,
  type AnkiDeck,
  type AnkiNote,
  type AnkiNotetype,
  type ReadLimits,
} from '../types.js';

const MAX_DEPTH = 50;

type Json = Record<string, unknown>;
const obj = (v: unknown): Json =>
  typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Json) : {};
const list = (v: unknown): Json[] => (Array.isArray(v) ? v.map(obj) : []);
const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const num = (v: unknown, fallback: number): number => (typeof v === 'number' ? v : fallback);

/** FNV-1a: small stable ids from strings (CrowdAnki has uuids, our reader model numbers). */
function hash(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193) >>> 0;
  return h;
}

interface Archive {
  deck: Json;
  /** Media file name → zip entry. */
  media: Map<string, string>;
}

/** Entry names are only ever matched, never used as paths: odd names are simply not found. */
function openArchive(data: Uint8Array, limits: Required<ReadLimits>): Archive {
  const names: string[] = [];
  let total = 0;
  try {
    unzipSync(data, {
      filter: (f) => {
        names.push(f.name);
        total += f.originalSize;
        return false;
      },
    });
  } catch (cause) {
    throw new AnkiError('NOT_A_ZIP', 'The file is not a ZIP archive', { cause });
  }
  if (total > limits.maxTotalBytes) {
    throw new AnkiError('TOO_LARGE', `The archive declares ${total} bytes in total`);
  }
  const deckFiles = names
    .filter((n) => {
      const m = /^(?:([^/\\]+)\/)?([^/\\]+)\.json$/.exec(n);
      return m !== null && (m[2] === 'deck' || m[2] === m[1]);
    })
    .sort((a, b) => a.length - b.length);
  const file = deckFiles[0];
  if (file === undefined) throw new AnkiError('NO_COLLECTION', 'No deck.json in the archive');
  const prefix = `${file.slice(0, file.lastIndexOf('/') + 1)}media/`;
  const media = new Map<string, string>();
  for (const n of names) {
    const base = n.startsWith(prefix) ? n.slice(prefix.length) : '';
    if (base !== '' && base !== '.' && base !== '..' && !/[/\\]/.test(base)) media.set(base, n);
  }
  const bytes = extract(data, [file], limits)[file];
  let deck: unknown;
  try {
    deck = JSON.parse(new TextDecoder().decode(bytes));
  } catch (cause) {
    throw new AnkiError('BAD_DATABASE', 'deck.json is not valid JSON', { cause });
  }
  if (!Array.isArray(obj(deck)['note_models'])) {
    throw new AnkiError('BAD_SCHEMA', 'deck.json is not a CrowdAnki deck');
  }
  return { deck: obj(deck), media };
}

function notetypeOf(m: Json, id: number): AnkiNotetype {
  const fields = list(m['flds']).map((f, i) => ({
    ord: num(f['ord'], i),
    name: str(f['name']),
    sticky: f['sticky'] === true,
    rtl: f['rtl'] === true,
    description: str(f['description']),
    tag: typeof f['tag'] === 'number' ? f['tag'] : null,
  }));
  const kind = m['type'] === 1 ? 'cloze' : 'standard';
  const stockKind = typeof m['originalStockKind'] === 'number' ? m['originalStockKind'] : null;
  const names = new Set(fields.map((f) => f.name));
  const tags = new Set(fields.map((f) => f.tag));
  return {
    id,
    name: str(m['name']),
    kind,
    stockKind,
    isImageOcclusion:
      stockKind === 6 ||
      (kind === 'cloze' &&
        ((tags.has(0) && tags.has(1)) || (names.has('Occlusion') && names.has('Image')))),
    css: str(m['css']),
    sortFieldIndex: num(m['sortf'], 0),
    fields: fields.sort((a, b) => a.ord - b.ord),
    templates: list(m['tmpls'])
      .map((t, i) => ({
        ord: num(t['ord'], i),
        name: str(t['name']),
        questionFormat: str(t['qfmt']),
        answerFormat: str(t['afmt']),
      }))
      .sort((a, b) => a.ord - b.ord),
  };
}

/** CrowdAnki has no cards: derive them like Anki does, from the cloze numbers or the templates. */
function cardOrds(nt: AnkiNotetype, fields: readonly string[]): number[] {
  const values = new Map(nt.fields.map((f) => [f.name, fields[f.ord] ?? '']));
  if (nt.kind === 'cloze') {
    const template = nt.templates[0];
    const shown = template ? templateRefs(template.questionFormat, 'question').cloze : [];
    const numbers = new Set<number>();
    for (const name of shown) {
      for (const m of (values.get(name) ?? '').matchAll(/\{\{c([\d,]{1,20})::/g)) {
        for (const n of (m[1] as string).split(',')) if (Number(n) > 0) numbers.add(Number(n) - 1);
      }
    }
    return numbers.size > 0 ? [...numbers].sort((a, b) => a - b) : [0];
  }
  const empty = new Map(nt.fields.map((f) => [f.name, '']));
  return nt.templates
    .filter((t) => {
      const context = { tags: [], deck: '' };
      return (
        renderTemplate(t.questionFormat, { ...context, fields: values }) !==
        renderTemplate(t.questionFormat, { ...context, fields: empty })
      );
    })
    .map((t) => t.ord);
}

/**
 * Reads a zipped CrowdAnki folder into the same neutral collection as an `.apkg`, so the same
 * mapping and import apply. No learning progress: CrowdAnki does not carry any.
 */
export function readCrowdAnki(
  data: Uint8Array,
  options: { limits?: ReadLimits } = {},
): Promise<AnkiCollection> {
  return Promise.resolve().then(() => read(data, { ...DEFAULT_LIMITS, ...options.limits }));
}

function read(data: Uint8Array, limits: Required<ReadLimits>): AnkiCollection {
  const archive = openArchive(data, limits);
  const notetypes = new Map<string, AnkiNotetype>();
  const decks: AnkiDeck[] = [];
  const notes: AnkiNote[] = [];
  const cards: AnkiCard[] = [];

  const visit = (d: Json, parent: AnkiDeck | null, depth: number): void => {
    if (depth > MAX_DEPTH) throw new AnkiError('BAD_SCHEMA', 'Decks are nested too deeply');
    for (const m of list(d['note_models'])) {
      const uuid = str(m['crowdanki_uuid']);
      if (!notetypes.has(uuid)) notetypes.set(uuid, notetypeOf(m, notetypes.size + 1));
    }
    const own = str(d['name']) || 'Default';
    const full = !parent || own.startsWith(`${parent.name}::`) ? own : `${parent.name}::${own}`;
    const path = full.split('::');
    const deck: AnkiDeck = {
      id: full === 'Default' ? ANKI_DEFAULT_DECK_ID : hash(str(d['crowdanki_uuid']) || full) + 2,
      name: full,
      path,
      parentId: parent?.id ?? null,
      description: str(d['desc']),
      isFiltered: false,
    };
    decks.push(deck);
    for (const n of list(d['notes'])) {
      const nt = notetypes.get(str(n['note_model_uuid']));
      const guid = str(n['guid']);
      if (!nt || guid === '') throw new AnkiError('BAD_SCHEMA', 'A note lacks its type or guid');
      const fields = Array.isArray(n['fields']) ? n['fields'].map(str) : [];
      const tags = Array.isArray(n['tags']) ? n['tags'].map(str).filter(Boolean) : [];
      const note: AnkiNote = {
        id: notes.length + 1,
        guid,
        notetypeId: nt.id,
        // No modification time in the format: a changed content must still count as changed.
        modified: hash(JSON.stringify([fields, tags])),
        tags,
        fields,
      };
      notes.push(note);
      for (const ord of cardOrds(nt, fields)) {
        cards.push({
          id: cards.length + 1,
          noteId: note.id,
          deckId: deck.id,
          ord,
          modified: 0,
          type: 0,
          queue: 0,
          due: cards.length + 1,
          interval: 0,
          factor: 0,
          reps: 0,
          lapses: 0,
          left: 0,
          originalDue: 0,
          originalDeckId: 0,
          flags: 0,
          data: '',
        });
      }
    }
    for (const child of list(d['children'])) visit(child, deck, depth + 1);
  };
  visit(archive.deck, null, 0);

  return {
    variant: 'anki2',
    container: 'apkg',
    schema: 'legacy',
    dummyDetected: false,
    created: 0,
    decks,
    notetypes: [...notetypes.values()],
    notes,
    cards,
    revlog: [],
    media: {
      names: () => [...archive.media.keys()],
      get(name) {
        const entry = archive.media.get(name);
        if (entry === undefined) return null;
        return extract(data, [entry], limits)[entry] ?? null;
      },
    },
  };
}
