import { Zip, ZipDeflate, ZipPassThrough } from 'fflate';
import type { CardSchedule, Id, ReviewLog } from '@kartei/core';
import type { Database } from 'sql.js';
import { loadSql } from '../reader.js';
import type { ReadOptions } from '../types.js';
import { NOTETYPE_DEFS } from './notetypes.js';
import type { ExportCard, ExportModel } from './types.js';

/** Schema 11 as every Anki version reads it. */
export const SCHEMA_11 = `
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
create index ix_notes_usn on notes (usn);
create index ix_cards_usn on cards (usn);
create index ix_revlog_usn on revlog (usn);
create index ix_cards_nid on cards (nid);
create index ix_cards_sched on cards (did, queue, due);
create index ix_revlog_cid on revlog (cid);
create index ix_notes_csum on notes (csum);
`;

const DAY_MS = 86_400_000;
const FIELD_SEP = '\x1f';
const EASE_FACTOR = 2500;

export interface WriteApkgOptions {
  getMedia(id: Id): Promise<Uint8Array | null>;
  now?: () => Date;
  sqlJs?: ReadOptions['sqlJs'];
  signal?: AbortSignal;
}

/** Stable positive id of a deck name (Anki matches decks by name; ids only have to differ). */
function deckIdOf(name: string): number {
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (Math.imul(h, 31) + name.charCodeAt(i)) >>> 0;
  return 1_600_000_000_000 + h;
}

/** Ids are creation times in milliseconds in Anki; collisions move up. */
function unique(used: Set<number>, wanted: number): number {
  let id = Number.isFinite(wanted) && wanted > 1 ? Math.floor(wanted) : 1;
  while (used.has(id)) id++;
  used.add(id);
  return id;
}

export function plainText(html: string): string {
  return html
    .replace(/<img[^>]*\ssrc="([^"]*)"[^>]*>/g, ' $1 ')
    .replace(/<[^<>]*>/g, '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#x3C;/g, '<')
    .replace(/&#x26;|&amp;/g, '&')
    .trim();
}

/** Anki's duplicate check: the first 8 hex digits of the SHA-1 of the first field's text. */
async function checksum(text: string): Promise<number> {
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-1', new TextEncoder().encode(text)));
  return ((hash[0]! << 24) | (hash[1]! << 16) | (hash[2]! << 8) | hash[3]!) >>> 0;
}

/** Start of the collection: 4 o'clock of the day of the oldest note or review. */
function collectionStart(model: ExportModel, now: Date): number {
  let oldest = now.getTime();
  for (const n of model.notes) {
    oldest = Math.min(oldest, n.createdMs);
    for (const c of n.cards) for (const l of c.logs) oldest = Math.min(oldest, Date.parse(l.at));
  }
  const d = new Date(oldest - 4 * 3_600_000);
  d.setHours(4, 0, 0, 0);
  return Math.floor(d.getTime() / 1000);
}

function collectionRow(db: Database, model: ExportModel, crt: number, now: number): void {
  const mod = Math.floor(now / 1000);
  const used = new Set(model.notes.map((n) => n.notetype));
  if (used.size === 0) used.add('basic');
  const models = Object.fromEntries(
    [...used].map((key) => {
      const t = NOTETYPE_DEFS[key];
      return [
        String(t.id),
        {
          id: t.id,
          name: t.name,
          type: t.cloze ? 1 : 0,
          ...(t.stockKind !== undefined ? { originalStockKind: t.stockKind } : {}),
          mod,
          usn: -1,
          sortf: 0,
          did: 1,
          tmpls: t.templates.map((tpl, ord) => ({
            ...tpl,
            ord,
            bqfmt: '',
            bafmt: '',
            did: null,
            bfont: '',
            bsize: 0,
          })),
          flds: t.fields.map((f, ord) => ({
            name: f.name,
            ...(f.tag !== undefined ? { tag: f.tag } : {}),
            ord,
            sticky: false,
            rtl: false,
            font: 'Arial',
            size: 20,
            media: [],
          })),
          css: t.css,
          latexPre:
            '\\documentclass[12pt]{article}\n\\special{papersize=3in,5in}\n\\usepackage[utf8]{inputenc}\n\\usepackage{amssymb,amsmath}\n\\pagestyle{empty}\n\\setlength{\\parindent}{0in}\n\\begin{document}\n',
          latexPost: '\\end{document}',
          latexsvg: false,
          req: t.templates.map((_, ord) => [ord, 'any', [t.cloze ? 0 : ord]]),
          tags: [],
          vers: [],
        },
      ];
    }),
  );
  const deck = (id: number, name: string) => ({
    id,
    name,
    mod,
    usn: -1,
    lrnToday: [0, 0],
    revToday: [0, 0],
    newToday: [0, 0],
    timeToday: [0, 0],
    collapsed: false,
    browserCollapsed: false,
    desc: '',
    dyn: 0,
    conf: 1,
    extendNew: 0,
    extendRev: 0,
  });
  const decks: Record<string, unknown> = { '1': deck(1, 'Default') };
  for (const name of model.decks) {
    if (name !== 'Default') decks[String(deckIdOf(name))] = deck(deckIdOf(name), name);
  }
  const dconf = {
    1: {
      id: 1,
      name: 'Default',
      mod: 0,
      usn: 0,
      maxTaken: 60,
      autoplay: true,
      timer: 0,
      replayq: true,
      new: {
        bury: false,
        delays: [1, 10],
        initialFactor: EASE_FACTOR,
        ints: [1, 4, 0],
        order: 1,
        perDay: 20,
      },
      rev: { bury: false, ease4: 1.3, ivlFct: 1, maxIvl: 36500, perDay: 200, hardFactor: 1.2 },
      lapse: { delays: [10], leechAction: 1, leechFails: 8, minInt: 1, mult: 0 },
      dyn: false,
    },
  };
  const conf = {
    nextPos: model.report.cards + 1,
    estTimes: true,
    activeDecks: [1],
    sortType: 'noteFld',
    timeLim: 0,
    sortBackwards: false,
    addToCur: true,
    curDeck: 1,
    newSpread: 0,
    dueCounts: true,
    curModel: Object.keys(models)[0],
    collapseTime: 1200,
  };
  db.run('insert into col values (1,?,?,?,11,0,0,0,?,?,?,?,?)', [
    crt,
    now,
    now,
    JSON.stringify(conf),
    JSON.stringify(models),
    JSON.stringify(decks),
    JSON.stringify(dconf),
    '{}',
  ]);
}

/** Anki writes days as a positive interval, seconds as a negative one. */
function intervalOf(s: CardSchedule, from: number): number {
  if (s.status === 'new') return 0;
  if (s.status === 'review' && s.scheduledDays >= 1) return Math.round(s.scheduledDays);
  return -Math.max(1, Math.round((Date.parse(s.due) - from) / 1000));
}

/** Reviews that still count: without withdrawn logs and without the undo entries themselves. */
function history(logs: readonly ReviewLog[]): ReviewLog[] {
  const undone = new Set(logs.flatMap((l) => (l.kind === 'undo' && l.undoes ? [l.undoes] : [])));
  return logs
    .filter((l) => (l.kind === 'review' || l.kind === 'reset') && !undone.has(l.id))
    .sort((a, b) => (a.at === b.at ? (a.id < b.id ? -1 : 1) : a.at < b.at ? -1 : 1));
}

interface LogImport {
  source?: string;
  revlogId?: number;
  type?: number;
  beforeReset?: boolean;
}

function writeRevlog(db: Database, cardId: number, card: ExportCard, used: Set<number>): void {
  const logs = history(card.logs);
  const meta = (l: ReviewLog): LogImport => (l as { import?: LogImport }).import ?? {};
  logs.forEach((log, i) => {
    const m = meta(log);
    const at = Date.parse(log.at);
    const id = unique(used, m.source === 'anki' && m.revlogId ? m.revlogId : at);
    if (log.kind === 'reset') {
      db.run('insert into revlog values (?,?,-1,0,0,0,0,0,4)', [id, cardId]);
      return;
    }
    // Anki's types: 0 learn, 1 review, 2 relearn, 3 filtered (factor 0 = did not reschedule).
    const previewed = !log.countedForFsrs && !m.beforeReset;
    const before = log.fsrsBefore;
    const type =
      m.source === 'anki' && m.type !== undefined
        ? m.type
        : previewed || log.mode === 'offSchedule'
          ? 3
          : before.state === 3
            ? 2
            : before.status === 'review'
              ? 1
              : 0;
    db.run('insert into revlog values (?,?,-1,?,?,?,?,?,?)', [
      id,
      cardId,
      log.rating,
      intervalOf(log.fsrsAfter, at),
      before.status === 'new' ? 0 : intervalOf(before, Date.parse(before.lastReview ?? log.at)),
      previewed ? 0 : EASE_FACTOR,
      Math.round(log.durationMs),
      type,
    ]);
    // An Anki "forget" that came with the import: write it back, so it keeps its effect.
    if (m.beforeReset && !(logs[i + 1] && meta(logs[i + 1]!).beforeReset)) {
      db.run('insert into revlog values (?,?,-1,0,0,0,0,0,4)', [unique(used, id + 1), cardId]);
    }
  });
}

function cardValues(
  card: ExportCard,
  crt: number,
  position: number,
): { type: number; queue: number; due: number; ivl: number; more: number[]; data: string } {
  const s = card.schedule;
  if (!s || s.status === 'new') {
    return { type: 0, queue: 0, due: position, ivl: 0, more: [0, 0, 0, 0], data: '' };
  }
  const due = Date.parse(s.due);
  const data = JSON.stringify({
    s: Math.round(s.stability * 10000) / 10000,
    d: Math.round(s.difficulty * 1000) / 1000,
  });
  const more = [EASE_FACTOR, s.reps, s.lapses];
  if (s.status === 'review') {
    return {
      type: 2,
      queue: 2,
      due: Math.floor((due - crt * 1000) / DAY_MS),
      ivl: Math.max(1, Math.round(s.scheduledDays)),
      more: [...more, 0],
      data,
    };
  }
  const relearning = s.state === 3;
  return {
    type: relearning ? 3 : 1,
    queue: 1,
    due: Math.floor(due / 1000),
    ivl: relearning ? Math.round(s.scheduledDays) : 0,
    more: [...more, 1001],
    data,
  };
}

async function writeDatabase(
  db: Database,
  model: ExportModel,
  now: number,
  signal: AbortSignal | undefined,
): Promise<void> {
  db.run(SCHEMA_11);
  const crt = collectionStart(model, new Date(now));
  collectionRow(db, model, crt, now);
  const noteIds = new Set<number>();
  const cardIds = new Set<number>();
  const logIds = new Set<number>();
  // New cards keep their order.
  const order = model.notes
    .flatMap((n) => n.cards)
    .sort((a, b) => (a.position < b.position ? -1 : a.position > b.position ? 1 : 0));
  const positions = new Map(order.map((c, i) => [c, i + 1]));
  db.run('begin');
  for (const note of model.notes) {
    signal?.throwIfAborted();
    const noteId = unique(noteIds, note.createdMs);
    const first = plainText(note.fields[0] ?? '');
    db.run('insert into notes values (?,?,?,?,-1,?,?,?,?,0,?)', [
      noteId,
      note.guid,
      NOTETYPE_DEFS[note.notetype].id,
      note.modified,
      note.tags.length > 0 ? ` ${note.tags.join(' ')} ` : '',
      note.fields.join(FIELD_SEP),
      first,
      await checksum(first),
      '',
    ]);
    for (const card of note.cards) {
      const id = unique(cardIds, note.createdMs + card.ord);
      const v = cardValues(card, crt, positions.get(card) ?? 1);
      const [factor = 0, reps = 0, lapses = 0, left = 0] = v.more;
      db.run('insert into cards values (?,?,?,?,?,-1,?,?,?,?,?,?,?,?,0,0,0,?)', [
        id,
        noteId,
        note.deck === 'Default' ? 1 : deckIdOf(note.deck),
        card.ord,
        note.modified,
        v.type,
        card.suspended ? -1 : v.queue,
        v.due,
        v.ivl,
        factor,
        reps,
        lapses,
        left,
        v.data,
      ]);
      writeRevlog(db, id, card, logIds);
    }
  }
  db.run('commit');
}

/**
 * Writes an `.apkg` (`collection.anki2` in schema 11, `media` list and the numbered files) and
 * returns the zip as chunks. Media are read one at a time.
 */
export async function writeApkg(model: ExportModel, o: WriteApkgOptions): Promise<Uint8Array[]> {
  const SQL = await loadSql(o.sqlJs);
  const now = (o.now ?? (() => new Date()))();
  const db = new SQL.Database();
  let bytes: Uint8Array;
  try {
    await writeDatabase(db, model, now.getTime(), o.signal);
    bytes = db.export();
  } finally {
    db.close();
  }

  const chunks: Uint8Array[] = [];
  let failure: Error | null = null;
  const zip = new Zip((err, chunk) => {
    if (err) failure = err;
    else chunks.push(chunk);
  });
  const collection = new ZipDeflate('collection.anki2', { level: 6 });
  zip.add(collection);
  collection.push(bytes, true);
  const list: Record<string, string> = {};
  let index = 0;
  for (const [name, id] of model.media) {
    const data = await o.getMedia(id);
    o.signal?.throwIfAborted();
    if (!data) continue;
    const entry = new ZipPassThrough(String(index));
    zip.add(entry);
    entry.push(data, true);
    list[String(index++)] = name;
  }
  const media = new ZipDeflate('media');
  zip.add(media);
  media.push(new TextEncoder().encode(JSON.stringify(list)), true);
  zip.end();
  if (failure) throw failure as Error;
  return chunks;
}
