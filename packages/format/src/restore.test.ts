import { builtinCardTypes, createRegistry } from '@kartei/card-types';
import { DEFAULT_SETTINGS, type Deck, type Id, type KarteiStore, type Link } from '@kartei/core';
import { createMemoryStore } from '@kartei/core/testing';
import { initialSchedule, recomputeSchedule } from '@kartei/scheduler';
import { describe, expect, it } from 'vitest';
import {
  applyImport,
  noteRef,
  previewDeleted,
  type ApplyImportOptions,
  type BundleNote,
  type ImportBundle,
} from './index.js';

// ADR 0032: importing what was deleted here before.

const T0 = '2030-01-01T10:00:00.000Z';
const uuid = (n: number): Id => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const [ROOT, PART, A, B, OWN] = [1, 2, 3, 4, 5].map(uuid) as [Id, Id, Id, Id, Id];
const DEVICE = uuid(900);

let importTick = Date.parse('2030-04-01T08:00:00.000Z');
const importClock = () => new Date((importTick += 1000));

function newStore(): KarteiStore {
  let tick = Date.parse('2030-03-01T08:00:00.000Z');
  return createMemoryStore(() => new Date((tick += 1000)));
}

const deck = (id: Id, name: string, parentId: Id | null = null): Deck => ({
  id,
  parentId,
  name,
  archived: false,
  position: 'a0',
  presetId: null,
  createdAt: T0,
  updatedAt: T0,
  deletedAt: null,
});

const note = (n: number, deckId: Id, front = `Frage ${String(n)}`): BundleNote => ({
  update: 'always',
  media: [],
  note: {
    id: uuid(100 + n),
    deckId,
    type: 'basic',
    typeVersion: 1,
    fields: { front, back: 'Antwort', reverse: false },
    tags: [],
    tier: 'kern',
    sources: [],
    externalId: `n${String(n)}`,
    createdAt: T0,
    updatedAt: T0,
  },
});

const bundle = (
  decks: Deck[],
  notes: BundleNote[],
  over: Partial<ImportBundle> = {},
): ImportBundle => ({
  origin: 'lernpaket',
  kind: 'share',
  presets: [],
  sources: [],
  decks,
  structureUpdate: 'always',
  notes,
  unsupported: {},
  ...over,
});

const TREE = [deck(ROOT, 'Paket'), deck(PART, 'Teil', ROOT), deck(A, 'A', PART)];
const FIRST = bundle(TREE, [note(1, A), note(2, A)]);
/** A later version: one more note in the old deck, and a new deck. */
const SECOND = bundle(
  [...TREE, deck(B, 'B', PART)],
  [note(1, A, 'korrigiert'), note(2, A), note(3, A), note(4, B)],
);

const run = (
  s: KarteiStore,
  b: ImportBundle,
  progress?: 'keep' | 'discard',
  over: Partial<ApplyImportOptions> = {},
) =>
  applyImport(b, s.importWriter, {
    dayFrame: { timezone: 'Europe/Berlin', dayStartHour: 4 },
    registry: createRegistry(builtinCardTypes()),
    settingsFor: () => DEFAULT_SETTINGS,
    now: importClock,
    batchSize: 1,
    ...(progress ? { restore: { progress, deviceId: DEVICE } } : {}),
    ...over,
  });

const preview = (s: KarteiStore, b: ImportBundle) =>
  previewDeleted({ decks: b.decks, notes: b.notes.map(noteRef) }, s.importWriter);

/** Live decks as paths with the external ids of their notes. */
async function content(s: KarteiStore): Promise<Record<string, string[]>> {
  const decks = await s.decks.list();
  const path = (d: Deck): string => {
    if (d.parentId === null) return d.name;
    const p = decks.find((x) => x.id === d.parentId);
    return `${p ? path(p) : '?'}/${d.name}`;
  };
  const out: Record<string, string[]> = {};
  for (const d of decks)
    out[path(d)] = (await s.notes.listByDecks([d.id])).map((n) => n.externalId ?? '?').sort();
  return out;
}

const cardOf = async (s: KarteiStore, n: number) =>
  (await s.cards.listByNotes([uuid(100 + n)]))[0]!;

/** The first review of a card as the app records it. */
async function learn(s: KarteiStore, n: number) {
  const card = await cardOf(s, n);
  const reviewed = await run(
    s,
    bundle(
      TREE,
      [
        {
          ...note(n, A),
          update: 'ifNewer',
          cards: [{ id: card.id, key: 'fwd', ordinal: 1 }],
          logs: [
            {
              id: uuid(500 + n),
              cardId: card.id,
              at: '2030-02-01T08:00:00.000Z',
              rating: 3,
              durationMs: 1000,
              mode: 'scheduled',
              countedForFsrs: true,
              kind: 'review',
              deviceId: DEVICE,
            },
          ],
        },
      ],
      { kind: 'backup' },
    ),
  );
  expect(reviewed.logs.added).toBe(1);
  return (await cardOf(s, n)).schedule;
}

/** The first version was imported, one card learned, and everything deleted. */
async function deleted() {
  const s = newStore();
  await run(s, FIRST);
  const schedule = await learn(s, 1);
  expect(schedule.reps).toBe(1);
  await s.decks.softDelete(ROOT);
  return { s, schedule };
}

describe('importing what was deleted here (ADR 0032)', () => {
  it('without restoring, a new deck keeps its place below its deleted parents', async () => {
    const { s } = await deleted();
    expect(await preview(s, SECOND)).toEqual({
      notes: 3,
      decks: ['Paket', 'Teil', 'A'],
      learned: 1,
      parents: ['Paket', 'Teil'],
    });
    const report = await run(s, SECOND);
    expect(await content(s)).toEqual({ Paket: [], 'Paket/Teil': [], 'Paket/Teil/B': ['n4'] });
    expect(report.notes.skippedDeleted + report.notes.skippedDeckDeleted).toBe(3);
    expect(report.decks).toMatchObject({ created: 1, restored: 2 });
  });

  it('restoring brings decks and notes back with the learning state and the content of the file', async () => {
    const { s, schedule } = await deleted();
    const report = await run(s, SECOND, 'keep');
    expect(await content(s)).toEqual({
      Paket: [],
      'Paket/Teil': [],
      'Paket/Teil/A': ['n1', 'n2', 'n3'],
      'Paket/Teil/B': ['n4'],
    });
    expect((await cardOf(s, 1)).schedule).toEqual(schedule);
    expect((await s.notes.get(uuid(101)))?.fields).toMatchObject({ front: 'korrigiert' });
    expect(report.notes).toMatchObject({ restored: 2, created: 2, skippedDeleted: 0 });
    expect(report.decks.restored).toBe(3);
    expect((await preview(s, SECOND)).notes).toBe(0);
  });

  it('starting over makes the cards new, also after the next recomputation from the logs', async () => {
    const { s } = await deleted();
    const report = await run(s, SECOND, 'discard');
    const card = await cardOf(s, 1);
    expect(card.schedule).toEqual(initialSchedule());
    const logs = await s.reviews.listByCard(card.id);
    expect(logs.map((l) => l.kind).sort()).toEqual(['reset', 'review']);
    expect(await recomputeSchedule(card.id, logs)).toEqual(initialSchedule());
    expect(report.cards.reset).toBe(1);
  });

  it('starting over leaves the learning state of notes that were not deleted alone', async () => {
    const s = newStore();
    await run(s, FIRST);
    const schedule = await learn(s, 1);
    await s.notes.softDelete(uuid(102));
    expect(await preview(s, FIRST)).toEqual({ notes: 1, decks: [], learned: 0, parents: [] });
    await run(s, FIRST, 'discard');
    expect(await content(s)).toMatchObject({ 'Paket/Teil/A': ['n1', 'n2'] });
    expect((await cardOf(s, 1)).schedule).toEqual(schedule);
  });

  it('decks come back where the user had put them; a deleted deck of their own stays away', async () => {
    const s = newStore();
    await run(s, FIRST);
    await s.decks.create({ id: OWN, parentId: null, name: 'Mein Ordner' });
    await s.decks.move(PART, OWN, 'a0');
    await s.decks.softDelete(PART);
    await run(s, FIRST, 'keep');
    expect(await content(s)).toEqual({
      Paket: [],
      'Mein Ordner': [],
      'Mein Ordner/Teil': [],
      'Mein Ordner/Teil/A': ['n1', 'n2'],
    });
    await s.decks.softDelete(OWN);
    await run(s, FIRST, 'keep');
    expect(await content(s)).toEqual({
      Paket: [],
      'Paket/Teil': [],
      'Paket/Teil/A': ['n1', 'n2'],
    });
  });

  it('links deleted with a note come back, links deleted before do not', async () => {
    const s = newStore();
    await run(s, FIRST);
    const link = (to: number): Promise<Link> =>
      s.links.create({ fromNoteId: uuid(101), to: { noteId: uuid(to) }, kind: 'related' });
    const [mine, removed] = [await link(102), await link(103)];
    await s.links.softDelete(removed.id);
    await s.notes.softDelete(uuid(101));
    await run(s, FIRST, 'keep');
    expect(await s.links.get(mine.id)).toBeDefined();
    expect(await s.links.get(removed.id)).toBeUndefined();
  });

  it('an aborted run is completed by the next one and discards nothing twice', async () => {
    const { s } = await deleted();
    const ctl = new AbortController();
    const stopped = await run(s, SECOND, 'discard', {
      signal: ctl.signal,
      onProgress: (p) => p.done === 1 && ctl.abort(),
    });
    expect(stopped.aborted).toBe(true);
    expect(await content(s)).toMatchObject({ 'Paket/Teil/A': ['n1'] });
    await run(s, SECOND, 'discard');
    expect(await content(s)).toMatchObject({ 'Paket/Teil/A': ['n1', 'n2', 'n3'] });
    expect(await s.reviews.listByCard((await cardOf(s, 1)).id)).toHaveLength(2);
  });

  it('a note our Anki export had to split comes back once, as the original', async () => {
    const s = newStore();
    await run(s, FIRST);
    await s.notes.softDelete(uuid(101));
    const part = (n: number): BundleNote => {
      const p = note(n, A);
      return { ...p, partOf: uuid(101), note: { ...p.note, externalId: `part-${String(n)}` } };
    };
    const file = bundle(TREE, [part(7), part(8)], { origin: 'anki', structureUpdate: 'never' });
    expect((await preview(s, file)).notes).toBe(1);
    const report = await run(s, file, 'keep', { batchSize: 100 });
    expect(await content(s)).toMatchObject({ 'Paket/Teil/A': ['n1', 'n2'] });
    expect(report.notes.restored).toBe(1);
  });

  it('an Anki note edited here before it was deleted still counts as edited', async () => {
    const s = newStore();
    const anki = (front: string, ankiModified: number) => {
      const n = note(1, A, front);
      return bundle(
        TREE,
        [{ ...n, update: 'ifSourceChanged', note: { ...n.note, import: { ankiModified } } }],
        { origin: 'anki', structureUpdate: 'never' },
      );
    };
    await run(s, anki('alt', 1));
    await s.notes.update(
      uuid(101),
      { fields: { front: 'meins', back: 'Antwort', reverse: false } },
      [{ ordinal: 1, key: 'fwd' }],
    );
    await s.notes.softDelete(uuid(101));
    await run(s, anki('alt', 1), 'keep');
    const report = await run(s, anki('neu', 2));
    expect(report.notes.conflicts).toBe(1);
    expect((await s.notes.get(uuid(101)))?.fields).toMatchObject({ front: 'meins' });
  });

  it('an unedited Anki note comes back with the changed text, and later versions still arrive', async () => {
    const s = newStore();
    const anki = (front: string, ankiModified: number) => {
      const n = note(1, A, front);
      return bundle(
        TREE,
        [{ ...n, update: 'ifSourceChanged', note: { ...n.note, import: { ankiModified } } }],
        { origin: 'anki', structureUpdate: 'never' },
      );
    };
    await run(s, anki('eins', 1));
    await s.decks.softDelete(ROOT);
    expect((await run(s, anki('zwei', 2), 'keep')).notes.conflicts).toBe(0);
    expect((await s.notes.get(uuid(101)))?.fields).toMatchObject({ front: 'zwei' });
    await run(s, anki('drei', 3));
    expect((await s.notes.get(uuid(101)))?.fields).toMatchObject({ front: 'drei' });
  });

  it('an edit another device made after the deletion is not overwritten silently', async () => {
    const s = newStore();
    const anki = (front: string, ankiModified: number) => {
      const n = note(1, A, front);
      return bundle(
        TREE,
        [{ ...n, update: 'ifSourceChanged', note: { ...n.note, import: { ankiModified } } }],
        { origin: 'anki', structureUpdate: 'never' },
      );
    };
    await run(s, anki('eins', 1));
    await s.notes.softDelete(uuid(101));
    // as the sync merges it: the edit wins per field, the note stays deleted
    const [gone] = await s.importWriter.findNotes({ externalIds: [], ids: [uuid(101)] });
    const fields = { front: 'meins', back: 'Antwort', reverse: false };
    await s.importWriter.commit({
      notes: [{ ...gone!, fields, updatedAt: '2030-06-01T00:00:00.000Z' }],
    });
    expect((await run(s, anki('zwei', 2), 'keep')).notes.conflicts).toBe(1);
    const back = await s.notes.get(uuid(101));
    expect(back?.fields).toMatchObject({ front: 'meins' });
    expect(back).not.toHaveProperty('updatedBeforeDelete');
  });

  it('with "keep local changes" the file wins if it is newer than the last edit, not than the deletion', async () => {
    const s = newStore();
    await run(s, FIRST);
    await s.notes.softDelete(uuid(101));
    const newer = (front: string, updatedAt: string): ImportBundle => {
      const n = note(1, A, front);
      return bundle(TREE, [{ ...n, update: 'ifNewer', note: { ...n.note, updatedAt } }]);
    };
    // edited after the import (T0), before the deletion (March)
    await run(s, newer('neuer', '2030-02-01T00:00:00.000Z'), 'keep');
    expect((await s.notes.get(uuid(101)))?.fields).toMatchObject({ front: 'neuer' });
    await s.notes.softDelete(uuid(101));
    await run(s, newer('veraltet', T0), 'keep');
    expect((await s.notes.get(uuid(101)))?.fields).toMatchObject({ front: 'neuer' });
  });

  it('decks nested the other way round than in the file do not end up inside each other', async () => {
    const s = newStore();
    await run(s, FIRST);
    await s.decks.create({ id: OWN, parentId: null, name: 'Mein Ordner' });
    await s.decks.move(A, OWN, 'a0');
    await s.decks.move(PART, A, 'a0');
    await s.decks.softDelete(OWN);
    await run(s, bundle(TREE, [note(1, A), note(2, A), note(3, PART)]), 'keep');
    expect(await content(s)).toEqual({
      Paket: [],
      'Paket/Teil': ['n3'],
      'Paket/Teil/A': ['n1', 'n2'],
    });
  });
});
