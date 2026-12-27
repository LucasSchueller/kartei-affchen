import { builtinCardTypes, createRegistry } from '@kartei/card-types';
import {
  DEFAULT_SETTINGS,
  DEFAULT_USER_SETTINGS,
  cardIdFor,
  newId,
  type Deck,
  type Id,
  type KarteiStore,
  type ReviewLog,
} from '@kartei/core';
import { createMemoryStore } from '@kartei/core/testing';
import {
  applyReview,
  initialSchedule,
  recomputeSchedule,
  snapshotFromSettings,
} from '@kartei/scheduler';
import { describe, expect, it } from 'vitest';
import {
  applyImport,
  type ApplyImportOptions,
  type BundleCard,
  type BundleLog,
  type BundleNote,
  type ImportBundle,
  type UpdateRule,
} from './index.js';

const T0 = '2030-01-01T10:00:00.000Z';
const DAY = { timezone: 'Europe/Berlin', dayStartHour: 4 };
const SNAP = snapshotFromSettings(DEFAULT_SETTINGS, null, DAY);
const DECK = '11111111-1111-4111-8111-111111111111';
const EXT = 'pipeline:note-1';

function newStore(): KarteiStore {
  return createMemoryStore(() => new Date('2030-03-01T08:00:00.000Z'));
}

function opts(extra: Partial<ApplyImportOptions> = {}): ApplyImportOptions {
  return {
    dayFrame: DAY,
    registry: createRegistry(builtinCardTypes()),
    settingsFor: () => DEFAULT_SETTINGS,
    now: () => new Date('2030-03-01T08:00:00.000Z'),
    ...extra,
  };
}

function deck(over: Partial<Deck> = {}): Deck {
  return {
    id: DECK,
    parentId: null,
    archived: false,
    name: 'Pharma',
    position: 'a0',
    presetId: null,
    createdAt: T0,
    updatedAt: T0,
    deletedAt: null,
    ...over,
  };
}

function clozeNote(
  id: Id,
  text: string,
  update: UpdateRule = 'always',
  extra: Partial<BundleNote['note']> = {},
): BundleNote {
  return {
    update,
    media: [],
    note: {
      id,
      deckId: DECK,
      type: 'cloze',
      typeVersion: 1,
      fields: { text, mode: 'perCloze' },
      tags: [],
      tier: 'kern',
      sources: [],
      externalId: EXT,
      createdAt: T0,
      updatedAt: T0,
      ...extra,
    },
  };
}

function bundle(notes: BundleNote[], over: Partial<ImportBundle> = {}): ImportBundle {
  return {
    origin: 'lernpaket',
    kind: 'share',
    presets: [],
    sources: [],
    decks: [deck()],
    structureUpdate: 'always',
    notes,
    unsupported: {},
    ...over,
  };
}

const THREE = '{{c1::A}} {{c2::B}} {{c3::C}}';
const TWO = '{{c1::A}} {{c2::B}}';

async function rate(store: KarteiStore, cardId: Id, at: string, rating: 1 | 2 | 3 | 4) {
  const card = await store.cards.get(cardId);
  if (!card) throw new Error('card missing');
  const after = await applyReview({
    cardId,
    before: card.schedule,
    grade: rating,
    at,
    snapshot: SNAP,
  });
  const log: ReviewLog = {
    id: newId(),
    cardId,
    at,
    rating,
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
}

async function dump(store: KarteiStore): Promise<string> {
  const r = store.exportReader;
  const notes = await r.pageNotes(null, 1000);
  const cards = await r.listCardsByNotes(notes.map((n) => n.id));
  const logs = await r.pageLogs(null, 10000);
  return JSON.stringify({ notes, cards, logs, decks: await r.listDecks() });
}

async function cardsOf(store: KarteiStore, noteId: Id) {
  return (await store.importWriter.listCardsByNotes([noteId])).sort((a, b) =>
    a.ordinal < b.ordinal ? -1 : 1,
  );
}

/** Imports a 3-cloze note and rates every card once. */
async function seeded(): Promise<{ store: KarteiStore; noteId: Id }> {
  const store = newStore();
  const noteId = newId();
  await applyImport(bundle([clozeNote(noteId, THREE)]), store.importWriter, opts());
  for (const [i, c] of (await cardsOf(store, noteId)).entries()) {
    await rate(store, c.id, `2030-02-0${i + 1}T09:00:00.000Z`, 3);
  }
  return { store, noteId };
}

describe('applyImport (ADR 0016 section 5)', () => {
  it('links of a note found by externalId point at the local note id', async () => {
    const { store, noteId } = await seeded();
    const fileId = newId();
    const t = '2030-02-20T00:00:00.000Z';
    const report = await applyImport(
      bundle([clozeNote(fileId, TWO, 'always', { updatedAt: t })], {
        links: [
          {
            id: newId(),
            fromNoteId: fileId,
            to: { noteId: fileId },
            kind: 'see',
            createdAt: t,
            updatedAt: t,
            deletedAt: null,
          },
        ],
      }),
      store.importWriter,
      opts(),
    );
    expect(report.links).toMatchObject({ created: 1, discarded: 0 });
    const [link] = await store.links.list();
    expect(link).toMatchObject({ fromNoteId: noteId, to: { noteId } });
  });

  it('an exam the local schema rejects is discarded and counted, the rest is imported', async () => {
    const store = createMemoryStore();
    const t = T0;
    const exam = (name: string, targetRetention: number) => ({
      id: newId(),
      name,
      date: '2030-06-01',
      scope: { deckIds: [DECK] },
      targetRetention,
      createdAt: t,
      updatedAt: t,
      deletedAt: null,
    });
    const report = await applyImport(
      bundle([], { exams: [exam('ok', 0.9), exam('bad', 0.2)] }),
      store.importWriter,
      opts(),
    );
    expect(report.exams).toEqual({ created: 1, updated: 0, discarded: 1 });
    expect((await store.exams.list()).map((x) => x.name)).toEqual(['ok']);
  });

  it('Szenario 7: corrected package with the same externalId changes the text, keeps the learning state', async () => {
    const { store, noteId } = await seeded();
    const before = await cardsOf(store, noteId);
    const logsBefore = await store.importWriter.listLogsByCards(before.map((c) => c.id));
    expect(before.every((c) => c.schedule.reps === 1)).toBe(true);

    // same card keys, another id in the file and changed text
    const fileId = newId();
    const text = '{{c1::A2}} {{c2::B2}} {{c3::C2}}';
    const report = await applyImport(
      bundle([clozeNote(fileId, text, 'always', { updatedAt: '2030-02-20T00:00:00.000Z' })]),
      store.importWriter,
      opts(),
    );

    expect(report.notes).toMatchObject({ created: 0, updated: 1, unchanged: 0 });
    expect(report.updatedNoteIds).toEqual([noteId]);
    const note = (await store.importWriter.findNotes({ externalIds: [EXT], ids: [fileId] }))[0];
    expect(await store.importWriter.findNotes({ externalIds: [EXT], ids: [fileId] })).toHaveLength(
      1,
    );
    expect(note?.id).toBe(noteId);
    expect(note?.fields).toEqual({ text, mode: 'perCloze' });
    const after = await cardsOf(store, noteId);
    expect(after.map((c) => c.id)).toEqual(before.map((c) => c.id));
    expect(after.map((c) => c.schedule)).toEqual(before.map((c) => c.schedule));
    expect(await store.importWriter.listLogsByCards(before.map((c) => c.id))).toEqual(logsBefore);
  });

  it('Szenario 7, same id variant, and a removed cloze: card soft deleted, logs stay, card comes back with its state', async () => {
    const { store, noteId } = await seeded();
    const before = await cardsOf(store, noteId);
    const c3 = before[2]!;

    await applyImport(
      bundle([clozeNote(noteId, TWO, 'always', { updatedAt: '2030-02-20T00:00:00.000Z' })]),
      store.importWriter,
      opts(),
    );
    const gone = await cardsOf(store, noteId);
    expect(gone.find((c) => c.id === c3.id)?.deletedAt).not.toBeNull();
    expect(await store.importWriter.listLogsByCards([c3.id])).toHaveLength(1);

    await applyImport(bundle([clozeNote(noteId, THREE)]), store.importWriter, opts());
    const back = (await cardsOf(store, noteId)).find((c) => c.id === c3.id);
    expect(back?.deletedAt).toBeNull();
    expect(back?.schedule).toEqual(c3.schedule);
  });

  it('importing the same file twice reports only unchanged and leaves the database identical', async () => {
    const store = newStore();
    const b = bundle([
      clozeNote(newId(), THREE),
      { ...clozeNote(newId(), TWO), note: { ...clozeNote(newId(), TWO).note, externalId: 'x2' } },
    ]);
    await applyImport(b, store.importWriter, opts());
    const first = await dump(store);
    const report = await applyImport(b, store.importWriter, opts());
    expect(report.notes).toMatchObject({ created: 0, updated: 0, unchanged: 2, conflicts: 0 });
    expect(report.cards).toEqual({ created: 0, restored: 0, removed: 0 });
    expect(await dump(store)).toBe(first);
  });

  it('ifNewer keeps a newer local note; ifSourceChanged keeps local edits and counts a conflict', async () => {
    const store = newStore();
    const id = newId();
    await applyImport(
      bundle([clozeNote(id, TWO, 'ifNewer', { updatedAt: '2030-02-01T00:00:00.000Z' })]),
      store.importWriter,
      opts(),
    );
    // local edit stamps updatedAt with the store clock (2030-03-01)
    await store.notes.update(id, { fields: { text: '{{c1::lokal}}', mode: 'perCloze' } }, [
      { ordinal: 1, key: 'c1' },
    ]);
    const older = clozeNote(id, '{{c1::Datei}}', 'ifNewer', {
      updatedAt: '2030-02-15T00:00:00.000Z',
    });
    const r1 = await applyImport(bundle([older]), store.importWriter, opts());
    expect(r1.notes.updated).toBe(0);
    expect((await store.notes.get(id))?.fields).toEqual({
      text: '{{c1::lokal}}',
      mode: 'perCloze',
    });
    const newer = clozeNote(id, '{{c1::Datei}}', 'ifNewer', {
      updatedAt: '2030-04-01T00:00:00.000Z',
    });
    expect((await applyImport(bundle([newer]), store.importWriter, opts())).notes.updated).toBe(1);

    // Anki: first import, then a local edit, then a changed source
    const a = newId();
    const anki = (modified: number, text: string): BundleNote =>
      clozeNote(a, text, 'ifSourceChanged', {
        externalId: 'anki:1',
        import: { origin: 'anki', ankiModified: modified },
      });
    await applyImport(bundle([anki(1, TWO)], { origin: 'anki' }), store.importWriter, opts());
    // untouched locally: a changed source is taken
    const r2 = await applyImport(
      bundle([anki(2, '{{c1::neu}}')], { origin: 'anki' }),
      store.importWriter,
      opts(),
    );
    expect(r2.notes.updated).toBe(1);
    // same source again: nothing
    const r3 = await applyImport(
      bundle([anki(2, '{{c1::neu}}')], { origin: 'anki' }),
      store.importWriter,
      opts(),
    );
    expect(r3.notes).toMatchObject({ updated: 0, unchanged: 1 });
    // local edit later, then the source changes too: local stays
    await store.notes.update(a, { tags: ['meins'] }, [{ ordinal: 1, key: 'c1' }]);
    const local = await store.notes.get(a);
    const r4 = await applyImport(
      bundle([anki(3, '{{c1::wieder}}')], { origin: 'anki' }),
      store.importWriter,
      opts(),
    );
    expect(r4.notes).toMatchObject({ updated: 0, conflicts: 1 });
    expect(await store.notes.get(a)).toEqual(local);
  });

  it('a better conversion adds highlights to notes that are already there, never over local edits', async () => {
    // Local edits happen later than the import.
    const store = createMemoryStore(() => new Date('2030-03-02T08:00:00.000Z'));
    const [plain, edited, moved] = [newId(), newId(), newId()];
    const anki = (id: Id, text: string, converter?: number): BundleNote =>
      clozeNote(id, text, 'ifSourceChanged', {
        externalId: `anki:${id}`,
        ...(id === edited ? {} : { extra: converter ? ':blau[Zusatz]' : 'Zusatz' }),
        import: { origin: 'anki', ankiModified: 1, ...(converter ? { converter } : {}) },
      });
    const old = [plain, edited, moved].map((id) => anki(id, '{{c1::Herz}} \\> 5'));
    const now = [plain, edited, moved].map((id) => anki(id, '{{c1:::rot[Herz]}} :gelb[> 5]', 2));
    const run = (notes: BundleNote[]) =>
      applyImport(bundle(notes, { origin: 'anki' }), store.importWriter, opts());
    await run(old);
    const cardsBefore = (await Promise.all([plain, edited, moved].map((id) => cardsOf(store, id))))
      .flat()
      .map((c) => [c.id, c.schedule]);
    const spec = [{ ordinal: 1, key: 'c1' }];
    await store.notes.update(
      edited,
      { fields: { text: '{{c1::Herz}} mein Text', mode: 'perCloze' } },
      spec,
    );
    await store.notes.update(moved, { tags: ['meins'] }, spec);

    expect((await run(now)).notes).toMatchObject({
      created: 0,
      updated: 2,
      unchanged: 1,
      conflicts: 0,
    });
    const text = async (id: Id) => (await store.notes.get(id))?.fields.text;
    expect(await text(plain)).toBe('{{c1:::rot[Herz]}} :gelb[> 5]');
    expect(await text(edited)).toBe('{{c1::Herz}} mein Text');
    expect((await store.notes.get(moved))?.extra).toBe(':blau[Zusatz]');
    expect(await text(moved)).toBe('{{c1:::rot[Herz]}} :gelb[> 5]');
    expect((await store.notes.get(moved))?.tags).toEqual(['meins']);
    const cardsAfter = (await Promise.all([plain, edited, moved].map((id) => cardsOf(store, id))))
      .flat()
      .map((c) => [c.id, c.schedule]);
    expect(cardsAfter).toEqual(cardsBefore);

    // Highlights removed later do not come back with the same file, nor does an edited note that
    // got nothing the first time take them when its text matches again.
    await store.notes.update(
      edited,
      { fields: { text: '{{c1::Herz}} \\> 5', mode: 'perCloze' } },
      spec,
    );
    await store.notes.update(
      moved,
      { fields: { text: '{{c1::Herz}} \\> 5', mode: 'perCloze' } },
      spec,
    );
    expect((await run(now)).notes).toMatchObject({ updated: 0, unchanged: 3 });
    expect(await text(moved)).toBe('{{c1::Herz}} \\> 5');
    expect(await text(edited)).toBe('{{c1::Herz}} \\> 5');
  });

  it('a note deleted locally stays deleted, a re-sorted deck stays re-sorted', async () => {
    const store = newStore();
    const id = newId();
    await applyImport(bundle([clozeNote(id, TWO)]), store.importWriter, opts());
    await store.decks.move(DECK, null, 'a5');
    await store.notes.softDelete(id);
    const report = await applyImport(
      bundle([clozeNote(id, '{{c1::neu}}')]),
      store.importWriter,
      opts(),
    );
    expect(report.notes).toMatchObject({ created: 0, updated: 0, skippedDeleted: 1 });
    expect(await store.notes.get(id)).toBeUndefined();
    expect((await store.decks.get(DECK))?.position).toBe('a5');
  });

  it('merges app logs with imported logs: every card state equals recomputeSchedule(all), imported logs get fsrsBefore/After', async () => {
    const { store, noteId } = await seeded();
    const cards = await cardsOf(store, noteId);
    const file: BundleCard[] = cards.map((c, i) => ({
      id: c.id,
      key: `c${i + 1}`,
      ordinal: c.ordinal,
    }));
    const mk = (cardId: Id, at: string, rating: 1 | 2 | 3 | 4): BundleLog => ({
      id: newId(),
      cardId,
      at,
      rating,
      durationMs: 0,
      mode: 'scheduled',
      countedForFsrs: true,
      kind: 'review',
      deviceId: '99999999-9999-4999-8999-999999999999',
    });
    const logs = cards.flatMap((c) => [
      mk(c.id, '2030-01-10T09:00:00.000Z', 2),
      mk(c.id, '2030-02-20T09:00:00.000Z', 4),
    ]);
    const b = bundle([{ ...clozeNote(noteId, THREE), cards: file, logs }], { kind: 'backup' });
    const report = await applyImport(b, store.importWriter, opts());
    expect(report.logs).toEqual({ added: 6, existing: 0, discarded: 0 });
    for (const c of await cardsOf(store, noteId)) {
      const all = await store.importWriter.listLogsByCards([c.id]);
      expect(all).toHaveLength(3);
      expect(c.schedule).toEqual(await recomputeSchedule(c.id, all));
    }
    const imported = (await store.importWriter.listLogsByCards([cards[0]!.id])).filter(
      (l) => l.deviceId === '99999999-9999-4999-8999-999999999999',
    );
    const first = imported.find((l) => l.at.startsWith('2030-01-10'))!;
    expect(first.fsrsBefore).toEqual(initialSchedule());
    expect(first.fsrsAfter.reps).toBe(1);
    const second = imported.find((l) => l.at.startsWith('2030-02-20'))!;
    expect(second.fsrsBefore.reps).toBe(2);
    expect(second.fsrsAfter.reps).toBe(3);

    // the same file again adds nothing
    const again = await applyImport(b, store.importWriter, opts());
    expect(again.logs).toEqual({ added: 0, existing: 6, discarded: 0 });
  });

  it('an abort after block 2 keeps blocks 1 and 2 complete; running again ends like an uninterrupted run', async () => {
    const mkNotes = (): BundleNote[] =>
      Array.from({ length: 5 }, (_, i) => {
        const id = `00000000-0000-4000-8000-00000000000${i}`;
        const key = 'c1';
        const cardId = cardIdFor(id, key);
        const n = clozeNote(id, '{{c1::x}}', 'always', { externalId: `ext-${i}` });
        return {
          ...n,
          cards: [{ id: cardId, key, ordinal: 1, ...(i === 1 ? { position: 'a5' } : {}) }],
          logs: [
            {
              id: `00000000-0000-4000-9000-00000000000${i}`,
              cardId,
              at: '2030-01-05T09:00:00.000Z',
              rating: 3,
              durationMs: 0,
              mode: 'scheduled',
              countedForFsrs: true,
              kind: 'review',
              deviceId: '99999999-9999-4999-8999-999999999999',
            },
          ],
        };
      });

    const full = newStore();
    await applyImport(bundle(mkNotes()), full.importWriter, opts({ batchSize: 2 }));

    const store = newStore();
    const ctl = new AbortController();
    const partial = await applyImport(
      bundle(mkNotes()),
      store.importWriter,
      opts({
        batchSize: 2,
        signal: ctl.signal,
        onProgress: (p) => {
          if (p.done === 4) ctl.abort();
        },
      }),
    );
    expect(partial.aborted).toBe(true);
    const notes = await store.exportReader.pageNotes(null, 100);
    expect(notes).toHaveLength(4);
    for (const n of notes) {
      const [card] = await cardsOf(store, n.id);
      expect(card?.schedule.reps).toBe(1);
      expect(await store.importWriter.listLogsByCards([card!.id])).toHaveLength(1);
    }

    const rest = await applyImport(bundle(mkNotes()), store.importWriter, opts({ batchSize: 2 }));
    expect(rest.aborted).toBe(false);
    expect(rest.notes).toMatchObject({ created: 1, unchanged: 4 });
    expect(await dump(store)).toBe(await dump(full));
    const positions = async (st: KarteiStore) =>
      (await st.exportReader.pageNotes(null, 100)).length === 5
        ? (
            await st.exportReader.listCardsByNotes(
              (await st.exportReader.pageNotes(null, 100)).map((n) => n.id),
            )
          )
            .map((c) => [c.id, c.position])
            .sort()
        : [];
    expect(await positions(store)).toEqual(await positions(full));
    expect(new Set((await positions(full)).map((p) => p[1])).size).toBe(5);
  });

  it('a local preset survives a reimport; new cards come after the existing ones', async () => {
    const store = newStore();
    const preset = {
      id: '22222222-2222-4222-8222-222222222222',
      name: 'Lokal',
      settings: {},
      createdAt: T0,
      updatedAt: T0,
      deletedAt: null,
    };
    const noteA = newId();
    const b1 = bundle([clozeNote(noteA, TWO)], { presets: [preset], structureUpdate: 'never' });
    await applyImport(b1, store.importWriter, opts());
    await store.presets.update(preset.id, { name: 'Meine Fassung' });
    const noteB = newId();
    const b2 = bundle(
      [clozeNote(noteA, TWO), clozeNote(noteB, TWO, 'always', { externalId: 'other' })],
      {
        presets: [{ ...preset, name: 'Datei', updatedAt: '2031-01-01T00:00:00.000Z' }],
        structureUpdate: 'never',
      },
    );
    await applyImport(b2, store.importWriter, opts());
    expect((await store.presets.get(preset.id))?.name).toBe('Meine Fassung');
    const oldMax = (await cardsOf(store, noteA))
      .map((c) => c.position)
      .sort()
      .pop()!;
    for (const c of await cardsOf(store, noteB)) expect(c.position > oldMax).toBe(true);
  });

  it('a share never touches the learning state of existing cards; a note in a deleted deck is skipped', async () => {
    const { store, noteId } = await seeded();
    const cards = await cardsOf(store, noteId);
    const stateBefore = await dump(store);
    const log: BundleLog = {
      id: newId(),
      cardId: cards[0]!.id,
      at: '2030-02-25T09:00:00.000Z',
      rating: 1,
      durationMs: 0,
      mode: 'scheduled',
      countedForFsrs: true,
      kind: 'review',
      deviceId: '99999999-9999-4999-8999-999999999999',
    };
    const file: BundleCard[] = [{ id: cards[0]!.id, key: 'c1', ordinal: 1 }];
    const r = await applyImport(
      bundle([{ ...clozeNote(noteId, THREE), cards: file, logs: [log] }]),
      store.importWriter,
      opts(),
    );
    expect(r.logs).toEqual({ added: 0, existing: 0, discarded: 1 });
    expect(await dump(store)).toBe(stateBefore);

    // Kardio: the deck was deleted locally, new notes for it are skipped
    await store.decks.softDelete(DECK);
    const r2 = await applyImport(
      bundle([clozeNote(newId(), TWO, 'always', { externalId: 'kardio' })], { decks: [] }),
      store.importWriter,
      opts(),
    );
    expect(r2.notes).toMatchObject({ created: 0, skippedDeckDeleted: 1 });
    expect(await store.exportReader.pageNotes(null, 100)).toHaveLength(1);
    expect((await store.exportReader.listDecks())[0]?.deletedAt).not.toBeNull();
  });

  it('a log id that exists for another card is discarded, so schedule equals recompute of the stored logs', async () => {
    const { store, noteId } = await seeded();
    const [c1, c2] = await cardsOf(store, noteId);
    const other = (await store.importWriter.listLogsByCards([c2!.id]))[0]!;
    const colliding: BundleLog = {
      id: other.id,
      cardId: c1!.id,
      at: '2030-02-25T09:00:00.000Z',
      rating: 4,
      durationMs: 0,
      mode: 'scheduled',
      countedForFsrs: true,
      kind: 'review',
      deviceId: '99999999-9999-4999-8999-999999999999',
    };
    const foreign: BundleLog = { ...colliding, id: newId(), cardId: newId() };
    const file: BundleCard[] = [{ id: c1!.id, key: 'c1', ordinal: 1 }];
    const r = await applyImport(
      bundle([{ ...clozeNote(noteId, THREE), cards: file, logs: [colliding, foreign] }], {
        kind: 'backup',
      }),
      store.importWriter,
      opts(),
    );
    expect(r.logs).toEqual({ added: 0, existing: 0, discarded: 2 });
    const card = (await cardsOf(store, noteId))[0]!;
    expect(card.schedule).toEqual(
      await recomputeSchedule(card.id, await store.importWriter.listLogsByCards([card.id])),
    );
  });

  it('a note id twice in one bundle is processed once, the copy counts as invalid', async () => {
    const store = newStore();
    const id = newId();
    const r = await applyImport(
      bundle([clozeNote(id, TWO), clozeNote(id, THREE), clozeNote(newId(), TWO)]),
      store.importWriter,
      opts(),
    );
    expect(r.notes).toMatchObject({ created: 1, skippedInvalid: 2 });
    expect(await cardsOf(store, id)).toHaveLength(2);
  });

  it('structureUpdate ifNewer takes a newer preset and keeps an older one', async () => {
    const store = newStore();
    const preset = {
      id: '22222222-2222-4222-8222-222222222222',
      name: 'v1',
      settings: {},
      createdAt: T0,
      updatedAt: '2030-02-01T00:00:00.000Z',
      deletedAt: null,
    };
    await applyImport(bundle([], { presets: [preset] }), store.importWriter, opts());
    const older = { ...preset, name: 'alt', updatedAt: '2030-01-01T00:00:00.000Z' };
    await applyImport(
      bundle([], { presets: [older], structureUpdate: 'ifNewer' }),
      store.importWriter,
      opts(),
    );
    expect((await store.presets.get(preset.id))?.name).toBe('v1');
    const newer = { ...preset, name: 'neu', updatedAt: '2030-04-01T00:00:00.000Z' };
    await applyImport(
      bundle([], { presets: [newer], structureUpdate: 'ifNewer' }),
      store.importWriter,
      opts(),
    );
    expect((await store.presets.get(preset.id))?.name).toBe('neu');
  });

  it('applies settings only on request', async () => {
    const store = newStore();
    const b = bundle([], { settings: { dayStartHour: 7 } });
    await applyImport(b, store.importWriter, opts());
    expect((await store.settings.getUser()).dayStartHour).toBe(DEFAULT_USER_SETTINGS.dayStartHour);
    await applyImport(b, store.importWriter, opts({ applySettings: true }));
    expect((await store.settings.getUser()).dayStartHour).toBe(7);
  });
});
