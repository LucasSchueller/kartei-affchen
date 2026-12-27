import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { builtinCardTypes, createRegistry } from '@kartei/card-types';
import {
  DEFAULT_SETTINGS,
  newId,
  type Card,
  type Deck,
  type Id,
  type KarteiStore,
  type ReviewLog,
} from '@kartei/core';
import { createMemoryStore } from '@kartei/core/testing';
import { applyReview, recomputeSchedule, snapshotFromSettings } from '@kartei/scheduler';
import { strToU8, zipSync } from 'fflate';
import { describe, expect, it, vi } from 'vitest';
import {
  FormatError,
  applyImport,
  exportLernpaket,
  readLernpaket,
  type BundleNote,
  type FormatErrorCode,
  type ImportBundle,
  type ReadLernpaketOptions,
} from './index.js';

const T0 = '2030-01-01T10:00:00.000Z';
const NOW = new Date('2030-03-01T08:00:00.000Z');
const LATER = new Date('2031-06-01T08:00:00.000Z');
const DAY = { timezone: 'Europe/Berlin', dayStartHour: 4 };
const SNAP = snapshotFromSettings(DEFAULT_SETTINGS, null, DAY);
const registry = createRegistry(builtinCardTypes());
const A = '11111111-1111-4111-8111-111111111111';
const A1 = '22222222-2222-4222-8222-222222222222';
const B = '33333333-3333-4333-8333-333333333333';
const OLD = '44444444-4444-4444-8444-444444444444';
const M_A1 = 'aaaaaaaa-0000-4000-8000-000000000001';
const M_B = 'aaaaaaaa-0000-4000-8000-000000000002';

const PNG = Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4);
const WEBP = Uint8Array.from([...strToU8('RIFF'), 9, 0, 0, 0, ...strToU8('WEBPVP8 '), 5, 6]);
const SVG = strToU8('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');

async function sha256(bytes: Uint8Array): Promise<string> {
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return [...d].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function blob(bytes: Uint8Array, type: string) {
  const copy = bytes.slice();
  return { size: copy.length, type, arrayBuffer: () => Promise.resolve(copy.buffer) };
}

const applyOpts = (now: Date) => ({
  dayFrame: DAY,
  registry,
  settingsFor: () => DEFAULT_SETTINGS,
  now: () => now,
});

function deck(id: Id, name: string, over: Partial<Deck> = {}): Deck {
  return {
    id,
    parentId: null,
    archived: false,
    name,
    position: 'a0',
    presetId: null,
    createdAt: T0,
    updatedAt: T0,
    deletedAt: null,
    ...over,
  };
}

function note(deckId: Id, type: string, fields: Record<string, unknown>, id = newId()): BundleNote {
  return {
    update: 'always',
    media: [],
    note: {
      id,
      deckId,
      type,
      typeVersion: 1,
      fields,
      tags: [],
      tier: 'kern',
      sources: [],
      createdAt: T0,
      updatedAt: T0,
    },
  };
}

function bundle(decks: Deck[], notes: BundleNote[]): ImportBundle {
  return {
    origin: 'lernpaket',
    kind: 'share',
    presets: [],
    sources: [],
    decks,
    structureUpdate: 'always',
    notes,
    unsupported: {},
  };
}

async function rate(store: KarteiStore, cardId: Id, at: string): Promise<ReviewLog> {
  const card = await store.cards.get(cardId);
  if (!card) throw new Error('card missing');
  const after = await applyReview({ cardId, before: card.schedule, grade: 3, at, snapshot: SNAP });
  const log: ReviewLog = {
    id: newId(),
    cardId,
    at,
    rating: 3,
    durationMs: 1000,
    mode: 'scheduled',
    countedForFsrs: true,
    kind: 'review',
    fsrsBefore: card.schedule,
    fsrsAfter: after,
    scheduler: SNAP,
    deviceId: await store.settings.getDeviceId(),
  };
  await store.reviews.record(log, after, card.schedule);
  return log;
}

/** Withdraws a review the way the app does: undo log plus the schedule recomputed without it. */
async function undo(store: KarteiStore, target: ReviewLog, at: string): Promise<void> {
  const card = (await store.cards.get(target.cardId)) as Card;
  const log: ReviewLog = {
    ...target,
    id: newId(),
    at,
    kind: 'undo',
    undoes: target.id,
    fsrsBefore: card.schedule,
  };
  const after = await recomputeSchedule(target.cardId, [
    ...(await store.reviews.listByCard(target.cardId)),
    { ...log, fsrsAfter: card.schedule },
  ]);
  await store.reviews.record({ ...log, fsrsAfter: after }, after, card.schedule);
}

interface Seeded {
  store: KarteiStore;
  cloze: Id;
  basicA1: Id;
  basicB: Id;
  deletedNote: Id;
}

/**
 * Deck A (preset, overrides) with sub-deck A1, deck B, archived deck OLD. A has a cloze note
 * whose third card is soft deleted after being rated, A1 and B a basic note with an image each
 * (real hashes), A one deleted note. The first review of the first cloze card is withdrawn.
 */
async function seeded(): Promise<Seeded> {
  const store = createMemoryStore(() => NOW);
  const preset = await store.presets.create({ name: 'Prüfung', settings: { newPerDay: 5 } });
  await store.media.put(
    { id: M_A1, mime: 'image/webp', hash: await sha256(WEBP) },
    blob(WEBP, 'image/webp'),
  );
  await store.media.put(
    { id: M_B, mime: 'image/png', hash: await sha256(PNG) },
    blob(PNG, 'image/png'),
  );
  const cloze = newId();
  const basicA1 = newId();
  const basicB = newId();
  const deletedNote = newId();
  const decks = [
    deck(A, 'Pharma', { presetId: preset.id, overrides: { newPerDay: 7 } }),
    deck(A1, 'Analgetika', { parentId: A }),
    deck(B, 'Anatomie', { position: 'a1' }),
    deck(OLD, 'Alt', { position: 'a2', archived: true }),
  ];
  const opts = applyOpts(NOW);
  await applyImport(
    bundle(decks, [
      note(A, 'cloze', { text: '{{c1::A}} {{c2::B}} {{c3::C}}', mode: 'perCloze' }, cloze),
      note(A1, 'basic', { front: `Bild ![](media:${M_A1})`, back: 'x', reverse: false }, basicA1),
      note(B, 'basic', { front: `![](media:${M_B})`, back: 'y', reverse: false }, basicB),
      note(A, 'basic', { front: 'weg', back: 'weg', reverse: false }, deletedNote),
    ]),
    store.importWriter,
    opts,
  );
  const cards = (await store.importWriter.listCardsByNotes([cloze])).sort(
    (a, b) => a.ordinal - b.ordinal,
  );
  const logs: ReviewLog[] = [];
  for (const [i, c] of cards.entries())
    logs.push(await rate(store, c.id, `2030-02-0${String(i + 1)}T09:00:00.000Z`));
  await undo(store, logs[0] as ReviewLog, '2030-02-05T09:00:00.000Z');
  // third cloze removed: its card is soft deleted, its log stays
  const twoClozes = note(A, 'cloze', { text: '{{c1::A}} {{c2::B}}', mode: 'perCloze' }, cloze);
  twoClozes.note.updatedAt = '2030-02-20T00:00:00.000Z';
  await applyImport(bundle(decks, [twoClozes]), store.importWriter, opts);
  await store.notes.softDelete(deletedNote);
  await store.settings.updateUser({ dayStartHour: 3 });
  return { store, cloze, basicA1, basicB, deletedNote };
}

async function exportBytes(
  store: KarteiStore,
  kind: 'share' | 'backup',
  over = {},
): Promise<Uint8Array> {
  const parts: Uint8Array[] = [];
  for await (const chunk of exportLernpaket(store, {
    kind,
    includeProgress: kind === 'backup',
    createdBy: 'test',
    now: () => NOW,
    ...over,
  }))
    parts.push(chunk);
  const all = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    all.set(p, at);
    at += p.length;
  }
  return all;
}

const readOpts: ReadLernpaketOptions = { registry };

/** Reads, stores the media and applies, like the import flow of the app. */
async function restore(
  store: KarteiStore,
  bytes: Uint8Array,
  now: Date,
  o: Partial<ReadLernpaketOptions> = {},
) {
  const read = await readLernpaket(bytes, { ...readOpts, ...o });
  for (const item of read.media.items) {
    await store.media.put(item.meta, blob(item.bytes(), item.meta.mime));
  }
  const report = await applyImport(read, store.importWriter, {
    ...applyOpts(now),
    applySettings: true,
  });
  return { read, report };
}

/** Everything a restore must reproduce, in a comparable order. */
async function snapshot(store: KarteiStore) {
  const r = store.exportReader;
  const byId = <T extends { id: string }>(l: T[]): T[] =>
    [...l].sort((a, b) => (a.id < b.id ? -1 : 1));
  const notes = (await r.pageNotes(null, 1000)).filter((n) => n.deletedAt === null);
  const media = await Promise.all(
    (await r.listMedia()).map(async (m) => {
      const b = await store.media.getBlob(m.id);
      return {
        id: m.id,
        mime: m.mime,
        hash: m.hash,
        bytes: b ? [...new Uint8Array(await b.arrayBuffer())] : null,
      };
    }),
  );
  const { updatedAt: _u, ...settings } = await store.settings.getUser();
  void _u;
  return {
    decks: byId(await r.listDecks()),
    presets: byId(await r.listPresets()),
    sources: byId(await r.listSources()),
    notes: byId(notes),
    cards: byId(await r.listCardsByNotes(notes.map((n) => n.id))),
    logs: await r.pageLogs(null, 1000),
    media: byId(media),
    settings,
  };
}

describe('readLernpaket: round trip of a backup (ADR 0016 section 6)', () => {
  it('backup into an empty database restores every record, soft-deleted cards and undo logs included, and learning goes on', async () => {
    const s = await seeded();
    const bytes = await exportBytes(s.store, 'backup');
    const target = createMemoryStore(() => LATER);
    const { read, report } = await restore(target, bytes, LATER);

    expect(read).toMatchObject({ origin: 'lernpaket', kind: 'backup' });
    expect(read.notes.every((n) => n.update === 'ifNewer')).toBe(true);
    expect(read.media.counts).toMatchObject({ verified: 2, discardedHash: 0, discardedType: 0 });
    expect(report.notes).toMatchObject({ created: 3, skippedInvalid: 0 });
    expect(report.logs).toMatchObject({ added: 4, discarded: 0 });
    expect(await snapshot(target)).toEqual(await snapshot(s.store));

    // the soft-deleted third cloze card is back, deleted, with its log
    const cards = await target.exportReader.listCardsByNotes([s.cloze]);
    const gone = cards.find((c) => c.ordinal === 3);
    expect(gone?.deletedAt).not.toBeNull();
    expect((await target.reviews.listByCard(gone?.id as Id)).length).toBe(1);

    // learning works on the restored data: logs and schedule agree and a new review is recorded
    const live = cards.find((c) => c.ordinal === 2) as Card;
    const log = await rate(target, live.id, '2031-06-02T09:00:00.000Z');
    const after = (await target.cards.get(live.id)) as Card;
    expect(after.schedule).toEqual(log.fsrsAfter);
    expect(after.schedule).toEqual(
      await recomputeSchedule(live.id, await target.reviews.listByCard(live.id)),
    );
  });

  it('restoring over a changed database deletes nothing, keeps what is newer locally and unites the logs', async () => {
    const s = await seeded();
    const bytes = await exportBytes(s.store, 'backup');
    // local changes after the backup: a new note, a newer text, one more review
    const extra = note(A, 'basic', { front: 'neu', back: 'neu', reverse: false });
    const edited = note(
      B,
      'basic',
      { front: `lokal neu ![](media:${M_B})`, back: 'y', reverse: false },
      s.basicB,
    );
    edited.note.updatedAt = '2030-04-01T00:00:00.000Z';
    await applyImport(
      bundle([deck(A, 'Pharma'), deck(B, 'Anatomie')], [extra, edited]),
      s.store.importWriter,
      { ...applyOpts(NOW), now: () => new Date('2030-04-01T00:00:00.000Z') },
    );
    const clozeCards = await s.store.importWriter.listCardsByNotes([s.cloze]);
    const c2 = clozeCards.find((c) => c.ordinal === 2) as Card;
    await rate(s.store, c2.id, '2030-04-02T09:00:00.000Z');
    const before = await snapshot(s.store);

    const { report } = await restore(s.store, bytes, LATER);

    expect(report.notes).toMatchObject({ created: 0, updated: 0, unchanged: 3 });
    expect(report.logs).toMatchObject({ added: 0, discarded: 0 });
    expect(report.logs.existing).toBe(4);
    const after = await snapshot(s.store);
    // notes, decks, logs and states are exactly as before the restore (nothing deleted, newer text stays)
    expect({ ...after, settings: null }).toEqual({ ...before, settings: null });
    expect(after.notes.map((n) => n.id)).toContain(extra.note.id);
    expect(after.logs).toHaveLength(5);
    const restored = (await s.store.cards.get(c2.id)) as Card;
    expect(restored.schedule).toEqual(
      await recomputeSchedule(c2.id, await s.store.reviews.listByCard(c2.id)),
    );
  });

  it('a share package with progress leaves the learning state of an existing note untouched', async () => {
    const s = await seeded();
    const plain = await exportBytes(s.store, 'share', { includeProgress: false });
    const withProgress = await exportBytes(s.store, 'share', { includeProgress: true });
    const foreign = createMemoryStore(() => LATER);
    await restore(foreign, plain, LATER);
    const card = (await foreign.importWriter.listCardsByNotes([s.cloze])).find(
      (c) => c.ordinal === 1,
    ) as Card;
    await rate(foreign, card.id, '2031-06-02T09:00:00.000Z');
    const before = await snapshot(foreign);

    const { read, report } = await restore(foreign, withProgress, LATER);

    expect(read).toMatchObject({ kind: 'share' });
    expect(read.notes.every((n) => n.update === 'always')).toBe(true);
    expect(report.logs.added).toBe(0);
    expect(report.logs.discarded).toBeGreaterThan(0);
    expect(await snapshot(foreign)).toEqual(before);
  });

  it('a newer share package with "keep local changes" (ifNewer) still never touches suspended, flags or position of existing cards', async () => {
    const s = await seeded();
    const plain = await exportBytes(s.store, 'share', { includeProgress: false });
    const withProgress = await exportBytes(s.store, 'share', { includeProgress: true });
    const foreign = createMemoryStore(() => NOW);
    await restore(foreign, plain, NOW);
    const before = await snapshot(foreign);

    const read = await readLernpaket(withProgress, { ...readOpts, update: 'ifNewer' });
    // the file claims to be newer than everything here, and wants every card suspended
    const future = '2099-01-01T00:00:00.000Z';
    for (const bn of read.notes) {
      bn.note.updatedAt = future;
      for (const c of bn.cards ?? []) Object.assign(c, { updatedAt: future, suspended: true });
    }
    await applyImport(read, foreign.importWriter, applyOpts(LATER));

    const cards = (await snapshot(foreign)).cards;
    expect(cards.map((c) => c.suspended)).toEqual(before.cards.map((c) => c.suspended));
  });

  it('the update rule can be overridden', async () => {
    const s = await seeded();
    const r = await readLernpaket(await exportBytes(s.store, 'backup'), {
      ...readOpts,
      update: 'always',
    });
    expect(r.notes.every((n) => n.update === 'always')).toBe(true);
    expect(r.structureUpdate).toBe('always');
  });
});

const fixtureDir = fileURLToPath(new URL('../fixtures/v1/beispiel/', import.meta.url));

function fixtureZip(extra: Record<string, Uint8Array> = {}): Uint8Array {
  return zipSync({
    'manifest.json': readFileSync(fixtureDir + 'manifest.json'),
    'content.json': readFileSync(fixtureDir + 'content.json'),
    ...extra,
  });
}

describe('readLernpaket: example of format version 1 (ADR 0016 section 4)', () => {
  it('imports; the path image goes through ingestPath and is rewritten, unknown fields survive', async () => {
    const calls: string[] = [];
    const mediaId = newId();
    const store = createMemoryStore(() => NOW);
    const { read, report } = await restore(store, fixtureZip({ 'media/herz.webp': WEBP }), NOW, {
      ingestPath: (path, bytes) => {
        calls.push(`${path}:${String(bytes.length)}`);
        return Promise.resolve({ id: mediaId, width: 640, height: 480 });
      },
    });

    expect(calls).toEqual([`media/herz.webp:${String(WEBP.length)}`]);
    expect(read.media.counts).toMatchObject({ pathsResolved: 1, pathsDiscarded: 0 });
    expect(read.unsupported).toEqual({});
    expect(read.glossaryEntries).toHaveLength(1);
    expect(read.links).toHaveLength(1);
    expect(read.manifest).toMatchObject({ zukunft: { bleibt: 'erhalten' } });
    const io = read.notes.find((n) => n.note.type === 'image-occlusion');
    expect(io?.note.fields['image']).toEqual({ mediaId, width: 640, height: 480 });
    expect(io?.media).toEqual([mediaId]);
    expect(
      read.notes.find((n) => n.note.externalId === 'beispiel/ass/dosis-iv')?.note,
    ).toMatchObject({
      pipelineHinweis: 42,
    });
    expect(report.notes).toMatchObject({ created: 3, skippedInvalid: 0 });
    expect(report.decks.created).toBe(3);

    // same file again: nothing changes
    const again = await restore(store, fixtureZip({ 'media/herz.webp': WEBP }), NOW, {
      ingestPath: () => Promise.resolve({ id: mediaId, width: 640, height: 480 }),
    });
    expect(again.report.notes).toMatchObject({ created: 0, updated: 0, unchanged: 3 });
  });

  it('without ingestPath the path image is discarded and the occlusion note is left out and counted, the rest imports', async () => {
    const store = createMemoryStore(() => NOW);
    const { read, report } = await restore(store, fixtureZip({ 'media/herz.webp': WEBP }), NOW);
    expect(read.media.counts).toMatchObject({ pathsResolved: 0, pathsDiscarded: 1 });
    expect(report.notes).toMatchObject({ created: 2, skippedInvalid: 0 });
    expect(report.unsupported).toMatchObject({ notesWithoutImage: 1 });
    expect(read.lostNotes).toHaveLength(1);
  });
});

/** The package parts as JSON, for tampering tests. */
function pkg(
  over: { manifest?: object; content?: object; files?: Record<string, Uint8Array | string> } = {},
): Uint8Array {
  const files: Record<string, Uint8Array> = {
    'manifest.json': strToU8(JSON.stringify({ format: 'lernpaket', version: 1, ...over.manifest })),
    'content.json': strToU8(
      JSON.stringify({
        decks: [{ id: 'd1', name: 'Stapel' }],
        notes: [
          { id: 'n1', deckId: 'd1', type: 'basic', fields: { front: 'SECRET-F', back: 'b' } },
        ],
        ...over.content,
      }),
    ),
  };
  for (const [k, v] of Object.entries(over.files ?? {}))
    files[k] = typeof v === 'string' ? strToU8(v) : v;
  return zipSync(files);
}

async function readError(
  bytes: Uint8Array,
  o: Partial<ReadLernpaketOptions> = {},
): Promise<FormatError> {
  const store = createMemoryStore(() => NOW);
  const commit = vi.spyOn(store.importWriter, 'commit');
  try {
    await restore(store, bytes, NOW, o);
  } catch (e) {
    expect(commit).not.toHaveBeenCalled(); // nothing is written when the read fails
    expect(e).toBeInstanceOf(FormatError);
    expect((e as Error).message).not.toContain('SECRET');
    return e as FormatError;
  }
  throw new Error('expected the read to fail');
}

describe('readLernpaket: damaged and manipulated files are refused before any write (ADR 0016 section 3)', () => {
  it.each<[string, () => Uint8Array, FormatErrorCode, string | undefined]>([
    [
      'not a zip',
      () => strToU8('this is plain text, not a zip file at all'),
      'NOT_A_ZIP',
      undefined,
    ],
    ['empty input', () => new Uint8Array(0), 'NOT_A_ZIP', undefined],
    [
      'no manifest',
      () => zipSync({ 'content.json': strToU8('{}') }),
      'NOT_A_LERNPAKET',
      'manifest.json',
    ],
    [
      'other format',
      () => pkg({ manifest: { format: 'etwas-anderes' } }),
      'NOT_A_LERNPAKET',
      'format',
    ],
    [
      'no content',
      () => zipSync({ 'manifest.json': strToU8('{"format":"lernpaket","version":1}') }),
      'NOT_A_LERNPAKET',
      'content.json',
    ],
    [
      'broken manifest JSON',
      () => zipSync({ 'manifest.json': strToU8('{SECRET'), 'content.json': strToU8('{}') }),
      'BAD_JSON',
      'manifest.json',
    ],
    [
      'broken content JSON',
      () => pkg({ files: { 'content.json': '{"notes": [SECRET' } }),
      'BAD_JSON',
      'content.json',
    ],
    ['version 99', () => pkg({ manifest: { version: 99 } }), 'UNSUPPORTED_VERSION', 'version'],
    [
      'version 99 wins over a broken logs file',
      () => pkg({ manifest: { version: 99 }, files: { 'progress/logs-0001.jsonl': 'SECRET{' } }),
      'UNSUPPORTED_VERSION',
      'version',
    ],
    [
      'broken line in a logs file',
      () => pkg({ files: { 'progress/logs-0001.jsonl': '{}\nSECRET{not json\n' } }),
      'BAD_JSON',
      'progress/logs-0001.jsonl:2',
    ],
    [
      'invalid log in a logs file',
      () => pkg({ files: { 'progress/logs-0001.jsonl': '{"id":"SECRET"}\n' } }),
      'INVALID',
      'logs[0].id',
    ],
    [
      'note fields do not fit the type',
      () =>
        pkg({
          content: {
            notes: [{ id: 'n1', deckId: 'd1', type: 'basic', fields: { back: 'SECRET' } }],
          },
        }),
      'INVALID',
      'content.notes[0].fields.front',
    ],
    [
      'deck with unknown parent',
      () => pkg({ content: { decks: [{ id: 'd1', parentId: 'SECRET', name: 'x' }] } }),
      'INVALID',
      'content.decks[0].parentId',
    ],
  ])('%s', async (_name, make, code, path) => {
    const e = await readError(make());
    expect(e.code).toBe(code);
    if (path !== undefined) expect(e.path).toContain(path);
  });

  it('zip bomb: entries over the limits are refused by their declared size, and a lying header cannot expand', async () => {
    const zeros = new Uint8Array(200_000);
    const big = (name: string) => pkg({ files: { [name]: zeros } });
    expect((await readError(big('media/x.bin'), { limits: { maxEntryBytes: 100_000 } })).code).toBe(
      'TOO_LARGE',
    );
    expect(
      (
        await readError(pkg({ files: { 'content.json': strToU8(' '.repeat(5000) + '{}') } }), {
          limits: { maxContentBytes: 1000 },
        })
      ).code,
    ).toBe('TOO_LARGE');
    expect(
      (
        await readError(pkg({ files: { a: zeros, b: zeros, c: zeros } }), {
          limits: { maxTotalBytes: 500_000 },
        })
      ).code,
    ).toBe('TOO_LARGE');
    expect(
      (await readError(pkg({ files: { a: zeros } }), { limits: { maxEntries: 2 } })).code,
    ).toBe('TOO_LARGE');

    // content.json inflates to 1 MB but its headers say 1000 bytes: cut off at 1000, so it is no JSON
    const lie = pkg({
      files: { 'content.json': strToU8('{"notes":[' + '0,'.repeat(500_000) + '0]}') },
    });
    const dv = new DataView(lie.buffer, lie.byteOffset, lie.byteLength);
    for (let i = 0; i < lie.length - 30; i++) {
      const sig = dv.getUint32(i, true);
      const name = new TextDecoder().decode(
        lie.subarray(i + (sig === 0x02014b50 ? 46 : 30), i + (sig === 0x02014b50 ? 46 : 30) + 12),
      );
      if (name === 'content.json' && sig === 0x02014b50) dv.setUint32(i + 24, 1000, true);
      if (name === 'content.json' && sig === 0x04034b50) dv.setUint32(i + 22, 1000, true);
    }
    expect((await readError(lie)).code).toBe('BAD_JSON');
  });

  it('a newer card type version is kept without checking its fields, like a synced note', async () => {
    const r = await readLernpaket(
      pkg({
        content: {
          notes: [{ id: 'n1', deckId: 'd1', type: 'basic', typeVersion: 99, fields: { neu: 1 } }],
        },
      }),
      readOpts,
    );
    expect(r.notes[0]?.note).toMatchObject({ typeVersion: 99, fields: { neu: 1 } });
  });

  it('the path callback is not called when the deck tree is invalid (missing parent)', async () => {
    const ingest = vi.fn(() => Promise.resolve(null));
    const e = await readError(
      pkg({
        content: {
          decks: [{ id: 'd1', name: 'Stapel', parentId: 'fehlt' }],
          notes: [
            {
              id: 'n1',
              deckId: 'd1',
              type: 'basic',
              fields: { front: '![](media/a.webp)', back: 'b' },
            },
          ],
        },
        files: { 'media/a.webp': WEBP },
      }),
      { ingestPath: ingest },
    );
    expect(e.code).toBe('INVALID');
    expect(ingest).not.toHaveBeenCalled();
  });

  it('the path callback is not called when the file is invalid', async () => {
    const ingest = vi.fn(() => Promise.resolve(null));
    const e = await readError(
      pkg({
        content: {
          notes: [
            {
              id: 'n1',
              deckId: 'd1',
              type: 'basic',
              fields: { front: '![](media/a.webp)', back: 'b' },
            },
            { id: 'n2', deckId: 'd1', type: 'basic', fields: { back: 'b' } },
          ],
        },
        files: { 'media/a.webp': WEBP },
      }),
      { ingestPath: ingest },
    );
    expect(e.code).toBe('INVALID');
    expect(ingest).not.toHaveBeenCalled();
  });
});

describe('readLernpaket: media checks (ADR 0016 section 3)', () => {
  const entry = (id: string, hash: string, file: string, mime = 'image/png') => ({
    id,
    mime,
    hash,
    file,
  });

  it('keeps media whose hash and type match, unchanged; discards wrong hash, disguised SVG and missing files, and counts them', async () => {
    const bytes = pkg({
      content: {
        media: [
          entry(M_A1, await sha256(PNG), `media/${M_A1}.png`),
          entry(M_B, 'f'.repeat(64), `media/${M_B}.png`),
          entry('aaaaaaaa-0000-4000-8000-000000000003', await sha256(SVG), 'media/svg.png'),
          entry('aaaaaaaa-0000-4000-8000-000000000004', await sha256(PNG), 'media/gone.png'),
          entry('aaaaaaaa-0000-4000-8000-000000000005', await sha256(WEBP), 'media/w.png'),
        ],
      },
      files: {
        [`media/${M_A1}.png`]: PNG,
        [`media/${M_B}.png`]: PNG,
        'media/svg.png': SVG,
        'media/w.png': WEBP,
      },
    });
    const r = await readLernpaket(bytes, readOpts);
    expect(r.media.counts).toMatchObject({
      verified: 2,
      discardedHash: 1,
      discardedType: 1,
      discardedMissing: 1,
    });
    expect(r.media.items.map((i) => i.meta.id)).toEqual([
      M_A1,
      'aaaaaaaa-0000-4000-8000-000000000005',
    ]);
    expect([...(r.media.items[0]?.bytes() ?? [])]).toEqual([...PNG]);
    // a webp file declared as PNG is stored with the type its bytes have
    expect(r.media.items[1]?.meta).toMatchObject({ mime: 'image/webp', size: WEBP.length });
    expect(r.notes).toHaveLength(1); // the notes stay
  });

  it('path images that are SVG, unsafe or not in the file never reach ingestPath', async () => {
    const ingest = vi.fn(() => Promise.resolve({ id: newId(), width: 1, height: 1 }));
    const front = '![a](media/x.svg) ![b](media/../secret.png) ![c](media/missing.png)';
    const r = await readLernpaket(
      pkg({
        content: {
          notes: [{ id: 'n1', deckId: 'd1', type: 'basic', fields: { front, back: 'b' } }],
        },
        files: { 'media/x.svg': SVG },
      }),
      { ...readOpts, ingestPath: ingest },
    );
    expect(ingest).not.toHaveBeenCalled();
    expect(r.media.counts).toMatchObject({ pathsResolved: 0, pathsDiscarded: 3 });
    expect(r.notes[0]?.note.fields['front']).not.toContain('media/');
  });

  it('readable media ids become local ids and references follow', async () => {
    const r = await readLernpaket(
      pkg({
        content: {
          media: [entry('bild-1', await sha256(PNG), 'media/bild-1.png')],
          notes: [
            {
              id: 'n1',
              deckId: 'd1',
              type: 'basic',
              fields: { front: '![](media:bild-1)', back: 'b' },
            },
          ],
        },
        files: { 'media/bild-1.png': PNG },
      }),
      readOpts,
    );
    const id = r.media.items[0]?.meta.id as string;
    expect(id).toMatch(/^[0-9a-f-]{36}$/);
    expect(r.notes[0]?.note.fields['front']).toBe(`![](media:${id})`);
    expect(r.notes[0]?.media).toEqual([id]);
  });
});
