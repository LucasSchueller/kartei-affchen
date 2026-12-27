import { builtinCardTypes, createRegistry } from '@kartei/card-types';
import {
  DEFAULT_SETTINGS,
  newId,
  resolveSettings,
  type Deck,
  type Id,
  type KarteiStore,
  type ReviewLog,
} from '@kartei/core';
import { createMemoryStore } from '@kartei/core/testing';
import { applyReview, snapshotFromSettings } from '@kartei/scheduler';
import { strFromU8, unzipSync, zipSync } from 'fflate';
import { describe, expect, it, vi } from 'vitest';
import {
  applyImport,
  checkNoteFields,
  exportLernpaket,
  parsePackage,
  readLernpaket,
  type BundleNote,
  type ExportOptions,
  type ImportBundle,
} from './index.js';

const T0 = '2030-01-01T10:00:00.000Z';
const NOW = new Date('2030-03-01T08:00:00.000Z');
const DAY = { timezone: 'Europe/Berlin', dayStartHour: 4 };
const SNAP = snapshotFromSettings(DEFAULT_SETTINGS, null, DAY);
const A = '11111111-1111-4111-8111-111111111111';
const A1 = '22222222-2222-4222-8222-222222222222';
const B = '33333333-3333-4333-8333-333333333333';
const OLD = '44444444-4444-4444-8444-444444444444';
const M_A1 = 'aaaaaaaa-0000-4000-8000-000000000001';
const M_B = 'aaaaaaaa-0000-4000-8000-000000000002';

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

const importOpts = {
  dayFrame: DAY,
  registry: createRegistry(builtinCardTypes()),
  settingsFor: () => DEFAULT_SETTINGS,
  now: () => NOW,
};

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

function fakeBlob(bytes: number[], type = 'image/webp') {
  const data = new Uint8Array(bytes);
  return { size: data.length, type, arrayBuffer: () => Promise.resolve(data.buffer) };
}

interface Seeded {
  store: KarteiStore;
  cloze: Id;
  basicA1: Id;
  basicB: Id;
  deletedNote: Id;
  presetId: Id;
}

/**
 * Deck A (preset) with sub-deck A1, deck B, archived deck OLD. A has a cloze note whose third
 * card is soft deleted after being rated, A1 and B a basic note with an image each, A one deleted
 * note. One undo log withdraws the first review.
 */
async function seeded(): Promise<Seeded> {
  const store = createMemoryStore(() => NOW);
  const preset = await store.presets.create({ name: 'Prüfung', settings: { newPerDay: 5 } });
  await store.media.put({ id: M_A1, mime: 'image/webp', hash: 'h1' }, fakeBlob([1, 2, 3]));
  await store.media.put({ id: M_B, mime: 'image/png', hash: 'h2' }, fakeBlob([4, 5], 'image/png'));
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
  await applyImport(
    bundle(decks, [
      note(A, 'cloze', { text: '{{c1::A}} {{c2::B}} {{c3::C}}', mode: 'perCloze' }, cloze),
      note(A1, 'basic', { front: `Bild ![](media:${M_A1})`, back: 'x', reverse: false }, basicA1),
      note(B, 'basic', { front: `![](media:${M_B})`, back: 'y', reverse: false }, basicB),
      note(A, 'basic', { front: 'weg', back: 'weg', reverse: false }, deletedNote),
    ]),
    store.importWriter,
    importOpts,
  );
  const cards = (await store.importWriter.listCardsByNotes([cloze])).sort(
    (a, b) => a.ordinal - b.ordinal,
  );
  const logs: ReviewLog[] = [];
  for (const [i, c] of cards.entries())
    logs.push(await rate(store, c.id, `2030-02-0${i + 1}T09:00:00.000Z`));
  const first = logs[0] as ReviewLog;
  await store.importWriter.commit({
    logs: [
      { ...first, id: newId(), at: '2030-02-05T09:00:00.000Z', kind: 'undo', undoes: first.id },
    ],
  });
  // third cloze removed: its card is soft deleted, its log stays
  const twoClozes = note(A, 'cloze', { text: '{{c1::A}} {{c2::B}}', mode: 'perCloze' }, cloze);
  twoClozes.note.updatedAt = '2030-02-20T00:00:00.000Z';
  await applyImport(bundle(decks, [twoClozes]), store.importWriter, importOpts);
  await store.notes.softDelete(deletedNote);
  await store.settings.updateUser({ dayStartHour: 3 });
  return { store, cloze, basicA1, basicB, deletedNote, presetId: preset.id };
}

const base: Pick<ExportOptions, 'createdBy' | 'now'> = { createdBy: 'test', now: () => NOW };

async function run(store: KarteiStore, o: ExportOptions): Promise<Record<string, Uint8Array>> {
  const parts: Uint8Array[] = [];
  for await (const chunk of exportLernpaket(store, o)) parts.push(chunk);
  const all = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    all.set(p, at);
    at += p.length;
  }
  return unzipSync(all);
}

const decoder = new TextDecoder();
const json = (b: Uint8Array | undefined): unknown => JSON.parse(decoder.decode(b));
const lines = (b: Uint8Array | undefined): unknown[] =>
  decoder
    .decode(b)
    .split('\n')
    .filter((l) => l.length > 0)
    .map((l) => JSON.parse(l) as unknown);

/** Reads the files like a `.lernpaket` reader and validates them with the F2 schemas. */
function parsed(files: Record<string, Uint8Array>) {
  const logFiles = Object.keys(files)
    .filter((f) => f.startsWith('progress/logs-'))
    .sort();
  return parsePackage({
    manifest: json(files['manifest.json']),
    content: json(files['content.json']),
    ...(files['progress/cards.jsonl'] ? { cards: lines(files['progress/cards.jsonl']) } : {}),
    ...(logFiles.length > 0 ? { logs: logFiles.flatMap((f) => lines(files[f])) } : {}),
  });
}

/** Shares decks and imports the package into an empty store, like a recipient. */
async function shareInto(store: KarteiStore, deckIds: Id[] | undefined): Promise<KarteiStore> {
  const files = await run(store, {
    ...base,
    kind: 'share',
    ...(deckIds ? { deckIds } : {}),
    includeProgress: false,
  });
  const target = createMemoryStore(() => NOW);
  const read = await readLernpaket(zipSync(files), { registry: importOpts.registry });
  await applyImport(read, target.importWriter, importOpts);
  return target;
}

async function settingsOf(store: KarteiStore, deckId: Id) {
  const byId = <T extends { id: Id }>(l: T[]) => new Map(l.map((x) => [x.id, x]));
  const user = await store.settings.getUser();
  return resolveSettings(
    deckId,
    byId(await store.decks.list()),
    byId(await store.presets.list()),
    user.defaultPresetId,
  );
}

describe('exportLernpaket (ADR 0016 sections 1 and 6)', () => {
  it('share without progress: chosen deck with sub-decks, no cards or logs, only their media', async () => {
    const s = await seeded();
    const files = await run(s.store, {
      ...base,
      kind: 'share',
      deckIds: [A],
      includeProgress: false,
    });
    const p = parsed(files);

    expect(Object.keys(files).filter((f) => f.startsWith('progress/'))).toEqual([]);
    expect(p.manifest).toMatchObject({ kind: 'share', includesProgress: false });
    expect(p.content.decks.map((d) => d.id)).toEqual([A, A1]);
    expect(p.content.notes.map((n) => n.id).sort()).toEqual([s.cloze, s.basicA1].sort());
    expect(p.content.media.map((m) => m.id)).toEqual([M_A1]);
    expect(Object.keys(files).filter((f) => f.startsWith('media/'))).toEqual([
      `media/${M_A1}.webp`,
    ]);
    expect([...(files[`media/${M_A1}.webp`] ?? [])]).toEqual([1, 2, 3]);
    expect(p.content.presets.map((x) => x.id)).toEqual([s.presetId]);
    expect(p.content.decks[0]).toMatchObject({ presetId: s.presetId, settings: { newPerDay: 7 } });
    expect(p.content.settings).toBeUndefined();
    expect(p.manifest.counts).toEqual({ decks: 2, notes: 2, cards: 0, logs: 0, media: 1 });
    for (const n of p.content.notes) expect(checkNoteFields(n)).toEqual([]);
  });

  it('a chosen sub-deck becomes a root in the package', async () => {
    const s = await seeded();
    const p = parsed(
      await run(s.store, { ...base, kind: 'share', deckIds: [A1], includeProgress: true }),
    );
    expect(p.content.decks).toHaveLength(1);
    expect(p.content.decks[0]).toMatchObject({ id: A1, parentId: null });
    expect(p.content.notes.map((n) => n.id)).toEqual([s.basicA1]);
    expect(p.cards.map((c) => c.noteId)).toEqual([s.basicA1]);
  });

  it('a shared sub-deck keeps the settings it inherits from decks outside the package', async () => {
    const store = createMemoryStore(() => NOW);
    const preset = await store.presets.create({
      name: 'Prüfung',
      settings: { newPerDay: 5, desiredRetention: 0.95 },
    });
    const root = await store.decks.create({ parentId: null, name: 'Weit oben' });
    await store.decks.update(root.id, { overrides: { buryRelated: true } });
    const top = await store.decks.create({ parentId: root.id, name: 'Pharma' });
    await store.decks.update(top.id, {
      presetId: preset.id,
      overrides: { newPerDay: 7, order: 'random' },
    });
    const mid = await store.decks.create({ parentId: top.id, name: 'Analgetika' });
    await store.decks.update(mid.id, { overrides: { newPerDay: 9 } });
    const leaf = await store.decks.create({ parentId: mid.id, name: 'Opioide' });

    const target = await shareInto(store, [mid.id]);

    // same effective settings on both sides, for the chosen deck and the deck below it
    for (const id of [mid.id, leaf.id])
      expect(await settingsOf(target, id)).toEqual(await settingsOf(store, id));
    expect((await settingsOf(target, mid.id)).newPerDay).toBe(9);
    expect((await settingsOf(target, mid.id)).order).toBe('random');
    // the preset replaces what lies above it, so the topmost deck's override is not taken along
    expect((await target.decks.get(mid.id))?.overrides).toEqual({ newPerDay: 9, order: 'random' });
    expect((await target.presets.list()).map((p) => p.name)).toEqual(['Prüfung']);
    // the deck below still inherits instead of carrying a copy
    expect(await target.decks.get(leaf.id)).toMatchObject({ parentId: mid.id, presetId: null });
  });

  it('a shared deck that only follows the default preset takes it along', async () => {
    const store = createMemoryStore(() => NOW);
    const preset = await store.presets.create({ name: 'Standard', settings: { newPerDay: 3 } });
    await store.settings.updateUser({ defaultPresetId: preset.id });
    const d = await store.decks.create({ parentId: null, name: 'Pharma' });

    for (const deckIds of [[d.id], undefined]) {
      const target = await shareInto(store, deckIds);
      expect(await settingsOf(target, d.id)).toEqual(await settingsOf(store, d.id));
      expect((await target.settings.getUser()).defaultPresetId).toBeNull();
    }
    // a backup restores the default preset itself and leaves the deck as it is
    const p = parsed(await run(store, { ...base, kind: 'backup', includeProgress: true }));
    expect(p.content.decks[0]?.presetId).toBeNull();
  });

  it('share with progress leaves out soft-deleted cards and their logs', async () => {
    const s = await seeded();
    const p = parsed(
      await run(s.store, { ...base, kind: 'share', deckIds: [A], includeProgress: true }),
    );
    const cloze = p.cards.filter((c) => c.noteId === s.cloze);
    expect(cloze.map((c) => c.key).sort()).toEqual(['c1', 'c2']);
    expect(p.cards.every((c) => c.deletedAt === null)).toBe(true);
    const ids = new Set(p.cards.map((c) => c.id));
    expect(p.logs.every((l) => ids.has(l.cardId))).toBe(true);
    expect(p.logs).toHaveLength(3); // c1 review + undo, c2 review
  });

  it('share carries notes on marked cards only on request; importing it again keeps the own note', async () => {
    const s = await seeded();
    const store = s.store;
    const [marked, unmarked] = (await store.cards.listByNotes([s.cloze])).sort(
      (x, y) => x.ordinal - y.ordinal,
    );
    await store.cards.update(marked!.id, { flags: ['marked'], markNote: 'Stimmt die Zahl?' });
    await store.cards.update(unmarked!.id, { flags: [], markNote: 'Erledigt' });
    const o = { ...base, kind: 'share', includeProgress: true } as const;

    const without = await run(store, o);
    for (const file of ['content.json', 'progress/cards.jsonl'])
      expect(strFromU8(without[file]!)).not.toMatch(/Stimmt die Zahl|Erledigt|markNote/);

    const files = await run(store, { ...o, includeMarkNotes: true });
    const content = JSON.parse(strFromU8(files['content.json']!)) as Record<string, unknown>;
    expect(content['feedback']).toEqual([
      { noteId: s.cloze, cardId: marked!.id, cardKey: 'c1', text: 'Stimmt die Zahl?' },
    ]);
    expect(strFromU8(files['progress/cards.jsonl']!)).not.toContain('markNote');

    const read = await readLernpaket(zipSync(files), { registry: importOpts.registry });
    await applyImport(read, store.importWriter, importOpts);
    expect(await store.cards.get(marked!.id)).toMatchObject({
      flags: ['marked'],
      markNote: 'Stimmt die Zahl?',
    });
    const other = createMemoryStore(() => NOW);
    await applyImport(read, other.importWriter, importOpts);
    expect((await other.cards.get(marked!.id))?.markNote).toBeUndefined();
  });

  it('backup restores the notes on marked cards', async () => {
    const s = await seeded();
    const [card] = await s.store.cards.listByNotes([s.cloze]);
    await s.store.cards.update(card!.id, { flags: ['marked'], markNote: 'Stimmt die Zahl?' });
    const files = await run(s.store, { ...base, kind: 'backup', includeProgress: true });
    const target = createMemoryStore(() => NOW);
    const read = await readLernpaket(zipSync(files), { registry: importOpts.registry });
    await applyImport(read, target.importWriter, importOpts);
    expect(await target.cards.get(card!.id)).toMatchObject({
      flags: ['marked'],
      markNote: 'Stimmt die Zahl?',
    });
  });

  it('backup holds everything to restore: archived decks, soft-deleted cards of live notes, undo logs, presets, settings', async () => {
    const s = await seeded();
    const files = await run(s.store, { ...base, kind: 'backup', includeProgress: false });
    const p = parsed(files);
    const r = s.store.exportReader;

    expect(p.manifest).toMatchObject({
      format: 'lernpaket',
      version: 1,
      kind: 'backup',
      includesProgress: true,
      createdAt: NOW.toISOString(),
      createdBy: 'test',
    });
    expect(p.content.decks.map((d) => d.id)).toEqual([A, A1, B, OLD]);
    expect(p.content.decks.find((d) => d.id === OLD)?.archived).toBe(true);
    expect(p.content.notes.map((n) => n.id)).not.toContain(s.deletedNote);
    expect(p.content.notes).toHaveLength(3);
    expect(p.content.presets.map((x) => x.id)).toEqual([s.presetId]);
    expect(p.content.settings).toMatchObject({ dayStartHour: 3 });
    expect(p.content.settings).not.toHaveProperty('updatedAt');
    expect(p.content.media.map((m) => m.id).sort()).toEqual([M_A1, M_B]);

    // cards: every card of the live notes, the soft-deleted third cloze included, nothing else
    const liveNotes = p.content.notes.map((n) => n.id);
    const stored = await r.listCardsByNotes(liveNotes);
    expect(p.cards.map((c) => c.id).sort()).toEqual(stored.map((c) => c.id).sort());
    const third = p.cards.find((c) => c.noteId === s.cloze && c.deletedAt !== null);
    // its key is no longer derivable from the fields; restoring keeps it by card id
    expect(third).toMatchObject({ ordinal: 3 });
    expect(third?.key).toBeUndefined();

    // logs: all kinds, verbatim, in (at, id) order
    const allLogs = await r.pageLogs(null, 1000);
    expect(p.logs).toEqual(allLogs);
    expect(p.logs.some((l) => l.kind === 'undo')).toBe(true);

    // records are written verbatim (timestamps, unknown fields)
    const notes = await r.pageNotes(null, 100);
    for (const n of p.content.notes) expect(n).toEqual(notes.find((x) => x.id === n.id));
    expect(p.manifest.counts).toEqual({
      decks: 4,
      notes: 3,
      cards: stored.length,
      logs: allLogs.length,
      media: 2,
    });
  });

  it('a medium without stored bytes is left out of the list, so no entry points to a missing file', async () => {
    const s = await seeded();
    vi.spyOn(s.store.media, 'getBlob').mockImplementation((id) =>
      Promise.resolve(id === M_B ? undefined : fakeBlob([9])),
    );
    const p = parsed(await run(s.store, { ...base, kind: 'backup', includeProgress: true }));
    expect(p.content.media.map((m) => m.id)).toEqual([M_A1]);
    expect(p.manifest.counts?.media).toBe(1);
    // the backup view tells the person, the file alone would look complete
    expect(p.manifest.counts).toMatchObject({ missingMedia: 1 });
  });

  it('stops with the abort reason and reads nothing more', async () => {
    const s = await seeded();
    const ctl = new AbortController();
    const spy = vi.spyOn(s.store.exportReader, 'pageLogs');
    const it = exportLernpaket(s.store, {
      ...base,
      kind: 'backup',
      includeProgress: true,
      signal: ctl.signal,
      onProgress: (p) => {
        if (p.phase === 'media') ctl.abort(new Error('stop'));
      },
    });
    await expect(
      (async () => {
        for await (const chunk of it) void chunk;
      })(),
    ).rejects.toThrow('stop');
    expect(spy).not.toHaveBeenCalled();
  });

  it('50,000 logs: read in pages, never all at once, written in files of 5,000', async () => {
    const store = createMemoryStore(() => NOW);
    const id = newId();
    await applyImport(
      bundle(
        [deck(A, 'Pharma')],
        [note(A, 'basic', { front: 'f', back: 'b', reverse: false }, id)],
      ),
      store.importWriter,
      importOpts,
    );
    const [card] = await store.importWriter.listCardsByNotes([id]);
    const proto = await rate(store, card!.id, '2030-02-01T09:00:00.000Z');
    const start = Date.parse('2030-02-02T00:00:00.000Z');
    for (let b = 0; b < 50; b++) {
      const logs: ReviewLog[] = [];
      for (let i = 0; i < 1000; i++) {
        const at = new Date(start + (b * 1000 + i) * 1000).toISOString();
        logs.push({ ...proto, id: newId(), at, kind: 'manual' });
      }
      await store.importWriter.commit({ logs });
    }
    const spy = vi.spyOn(store.exportReader, 'pageLogs');

    const files = await run(store, { ...base, kind: 'backup', includeProgress: true });

    const limits = spy.mock.calls.map((c) => c[1]);
    expect(Math.max(...limits)).toBeLessThanOrEqual(5000);
    expect(
      Math.max(
        ...(await Promise.all(spy.mock.results.map((r) => r.value as Promise<ReviewLog[]>))).map(
          (p) => p.length,
        ),
      ),
    ).toBeLessThanOrEqual(5000);
    const logFiles = Object.keys(files)
      .filter((f) => f.startsWith('progress/logs-'))
      .sort();
    expect(logFiles).toHaveLength(11);
    expect(logFiles[0]).toBe('progress/logs-0001.jsonl');
    expect(lines(files[logFiles[0]!])).toHaveLength(5000);
    const manifest = json(files['manifest.json']) as { counts: { logs: number } };
    expect(manifest.counts.logs).toBe(50_001);
  }, 60_000);
});
