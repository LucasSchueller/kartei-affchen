/**
 * Structural inventory of an Anki collection. Emits counts and structure classes only, never
 * deck, notetype, field or media names and never field text (CLAUDE.md rule 3). Keys are flat
 * `a.b.c` strings so the output can be pasted into a journal as is.
 */
import type { AnkiCollection, AnkiNotetype } from '../types.js';

export type Inventory = Record<string, number | string>;

const ADDON_FIELDS = ['id (hidden)', 'original mask', 'question mask'];

function bump(out: Inventory, key: string, by = 1): void {
  out[key] = ((out[key] as number | undefined) ?? 0) + by;
}

/** Structure class without any name: `standard:f2:t1`, `cloze:f2`, `io-native`, `io-addon`. */
export function notetypeClass(nt: AnkiNotetype): string {
  const names = nt.fields.map((f) => f.name.toLowerCase());
  if (nt.isImageOcclusion) return 'io-native';
  if (ADDON_FIELDS.filter((n) => names.includes(n)).length >= 2) return 'io-addon';
  if (nt.kind === 'cloze') return `cloze:f${nt.fields.length}`;
  return `standard:f${nt.fields.length}:t${nt.templates.length}`;
}

const SHAPE_RE = /image-occlusion:([a-z]+)((?::[a-z]+=[^:}]*)*)/gi;
const NUM_PROPS = new Set(['left', 'top', 'width', 'height', 'rx', 'ry']);

/** Fixed list: anything else is counted as `other` so field text never becomes a key. */
const KNOWN_SHAPES = new Set(['rect', 'ellipse', 'polygon', 'text']);

function inventoryNativeOcclusion(out: Inventory, text: string): void {
  for (const m of text.matchAll(SHAPE_RE)) {
    const raw = (m[1] ?? '').toLowerCase();
    const kind = KNOWN_SHAPES.has(raw) ? raw : 'other';
    bump(out, `io.native.shapes.${kind}`);
    let big = false;
    let hasOi = false;
    for (const prop of (m[2] ?? '').split(':').filter(Boolean)) {
      const eq = prop.indexOf('=');
      const key = prop.slice(0, eq).toLowerCase();
      const value = prop.slice(eq + 1).replace(/^"|"$/g, '');
      if (key === 'oi') {
        hasOi = true;
        bump(out, `io.native.oi.${value === '1' ? '1' : 'other'}`);
      } else if (key === 'angle') {
        if (Number.parseFloat(value) !== 0) bump(out, 'io.native.shapes.angled');
      } else if (NUM_PROPS.has(key)) {
        if (Number.parseFloat(value) > 1) big = true;
      } else if (key === 'points') {
        if (value.split(/[ ,]+/).some((v) => Number.parseFloat(v) > 1)) big = true;
      }
    }
    if (!hasOi) bump(out, 'io.native.oi.absent');
    if (big) bump(out, 'io.native.shapes.coordinatesAbove1');
  }
}

const HTML_FEATURES: [string, RegExp][] = [
  ['sub', /<sub[\s>]/i],
  ['sup', /<sup[\s>]/i],
  ['color', /<font[\s>]|color\s*:/i],
  ['table', /<table[\s>]/i],
  ['mathjax', /\\\(|\\\[|\[\$\$?\]|\[\/\$\$?\]/],
  ['sound', /\[sound:/i],
  ['svg', /<svg[\s>]|\.svg\b/i],
  ['img', /<img[\s>]/i],
  ['list', /<[uo]l[\s>]/i],
  ['cloze', /\{\{c\d+::/],
];

function mediaExt(name: string): string {
  const dot = name.lastIndexOf('.');
  const ext = dot < 0 ? '' : name.slice(dot + 1).toLowerCase();
  return /^[a-z0-9]{1,5}$/.test(ext) ? ext : 'other';
}

function hasMemoryState(data: string): boolean {
  if (!data || data === '{}') return false;
  try {
    const parsed: unknown = JSON.parse(data);
    return (
      typeof parsed === 'object' &&
      parsed !== null &&
      's' in parsed &&
      'd' in parsed &&
      typeof (parsed as { s: unknown }).s === 'number'
    );
  } catch {
    return false;
  }
}

export function inventory(c: AnkiCollection, sizeBytes: number): Inventory {
  const out: Inventory = {
    'package.variant': c.variant,
    'package.container': c.container,
    'package.schema': c.schema,
    'package.dummyDetected': c.dummyDetected ? 1 : 0,
    'package.bytes': sizeBytes,
    decks: c.decks.length,
    'decks.filtered': c.decks.filter((d) => d.isFiltered).length,
    'decks.maxDepth': c.decks.reduce((m, d) => Math.max(m, d.path.length), 0),
    notetypes: c.notetypes.length,
    notes: c.notes.length,
    cards: c.cards.length,
    revlog: c.revlog.length,
  };

  // Notetypes by structure class.
  const classOf = new Map<number, string>();
  const ntById = new Map<number, AnkiNotetype>();
  for (const nt of c.notetypes) {
    const cls = notetypeClass(nt);
    classOf.set(nt.id, cls);
    ntById.set(nt.id, nt);
    bump(out, `notetype.class.${cls}`);
  }
  const noteClass = new Map<number, string>();
  for (const n of c.notes) {
    const cls = classOf.get(n.notetypeId) ?? 'unknown';
    noteClass.set(n.id, cls);
    bump(out, `notes.class.${cls}`);
  }
  for (const card of c.cards) bump(out, `cards.class.${noteClass.get(card.noteId) ?? 'unknown'}`);

  // Notes: HTML features, image occlusion.
  for (const n of c.notes) {
    const nt = ntById.get(n.notetypeId);
    const joined = n.fields.join('\u0001');
    for (const [name, re] of HTML_FEATURES) {
      if (re.test(joined)) bump(out, `html.notesWith.${name}`);
    }
    if (!nt) continue;
    const cls = classOf.get(nt.id);
    if (cls === 'io-native') {
      inventoryNativeOcclusion(out, joined);
    } else if (cls === 'io-addon') {
      const names = nt.fields.map((f) => f.name.toLowerCase());
      const idIdx = names.indexOf('id (hidden)');
      const id = idIdx >= 0 ? (n.fields[idIdx] ?? '') : '';
      const form = /-(ao|oa)-\d+\s*$/i.exec(id.replace(/<[^>]*>/g, ''));
      bump(out, `io.addon.notes.${form ? (form[1] ?? '').toLowerCase() : 'otherId'}`);
      if (/-[QO]\.svg/i.test(joined)) bump(out, 'io.addon.notes.withMaskSvgInFields');
    }
  }

  // Media: count, bytes, types. Files are loaded one at a time and dropped again.
  const names = c.media.names();
  out['media.count'] = names.length;
  let total = 0;
  let max = 0;
  let unreadable = 0;
  for (const name of names) {
    const data = c.media.get(name);
    if (!data) {
      unreadable += 1;
      continue;
    }
    total += data.length;
    max = Math.max(max, data.length);
    const ext = mediaExt(name);
    bump(out, `media.type.${ext}.count`);
    bump(out, `media.type.${ext}.bytes`, data.length);
  }
  out['media.bytes'] = total;
  out['media.maxBytes'] = max;
  out['media.unreadable'] = unreadable;

  // Revlog.
  const revCards = new Set<number>();
  let minId = Infinity;
  let maxId = 0;
  for (const r of c.revlog) {
    revCards.add(r.cardId);
    bump(out, `revlog.type.${r.type}`);
    bump(out, `revlog.ease.${r.ease}`);
    // Heuristic for "Forget"/reset: a manual entry without rating and without interval.
    if (r.type === 4 && r.ease === 0 && r.interval === 0) bump(out, 'revlog.forgetLike');
    if (r.type === 3 && r.factor === 0) bump(out, 'revlog.type3.factor0');
    minId = Math.min(minId, r.id);
    maxId = Math.max(maxId, r.id);
  }
  out['revlog.cardsWith'] = revCards.size;
  out['revlog.spanDays'] = c.revlog.length ? Math.round((maxId - minId) / 86_400_000) : 0;

  // Cards: queue, type, state without history, flags, FSRS.
  let fsrsCards = 0;
  for (const card of c.cards) {
    bump(out, `cards.queue.${card.queue}`);
    bump(out, `cards.type.${card.type}`);
    if (card.type !== 0 && !revCards.has(card.id)) bump(out, 'cards.stateWithoutRevlog');
    if (card.originalDeckId !== 0) bump(out, 'cards.inFilteredDeck');
    const flag = card.flags & 7;
    if (flag !== 0) bump(out, `cards.flag.${flag}`);
    if (hasMemoryState(card.data)) fsrsCards += 1;
  }
  out['fsrs.cardsWithMemoryState'] = fsrsCards;
  out['fsrs.guess'] = fsrsCards > 0 ? 'on' : 'off';
  out['presets.note'] = 'not read yet (planned in F13)';
  return out;
}

export function formatInventory(inv: Inventory): string {
  return Object.keys(inv)
    .sort()
    .map((k) => `${k} = ${String(inv[k])}`)
    .join('\n');
}
