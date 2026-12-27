import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { describe, expect, it } from 'vitest';
import { builtinCardTypes, createRegistry } from '@kartei/card-types';
import { DEFAULT_SETTINGS, type Deck, type Id } from '@kartei/core';
import { applyImport, type BundleNote, type ImportBundle } from '@kartei/format';
import { recomputeSchedule } from '@kartei/scheduler';
import { openDexieStore } from '@kartei/storage-dexie';
import { createSyncEngine } from '@kartei/sync-client';
import { ManualTimers, createMemoryTransport } from '@kartei/sync-client/testing';
import { MemorySyncServer } from '@kartei/sync-protocol/testing';

/*
 * Importing on a device that has not heard of the account's changes yet (offline, signed out):
 * the file brings its content in, but never beats what another device changed since.
 */

const DAY = 86_400_000;
const DECK = '00000000-0000-4000-8000-000000000001';
const NOTE = '00000000-0000-4000-8000-000000000101';
const FILE_TIME = '2026-01-01T10:00:00.000Z';
const registry = createRegistry(builtinCardTypes());

class World {
  t = Date.UTC(2026, 11, 1, 8);
  server = new MemorySyncServer(() => this.t);

  async device() {
    const store = await openDexieStore({
      indexedDB: new IDBFactory(),
      IDBKeyRange,
      now: () => new Date(this.t),
    });
    const engine = createSyncEngine({
      store,
      transport: createMemoryTransport(this.server),
      clock: () => this.t,
      recompute: recomputeSchedule,
      accountId: 'account',
      timers: new ManualTimers(),
    });
    return {
      store,
      sync: async () => {
        this.t += 60_000;
        expect((await engine.syncNow()).kind).toBe('ok');
      },
      import: (bundle: ImportBundle) =>
        applyImport(bundle, store.importWriter, {
          dayFrame: { timezone: 'Europe/Berlin', dayStartHour: 4 },
          registry,
          settingsFor: () => DEFAULT_SETTINGS,
          now: () => new Date(this.t),
          applySettings: true,
        }),
      note: async () => (await store.notes.get(NOTE))?.fields['front'],
      deck: async () => (await store.decks.get(DECK))?.name,
      card: async () => (await store.cards.listByNotes([NOTE]))[0]!,
    };
  }
}

function file(front: string, at: string | undefined = FILE_TIME): ImportBundle {
  const stamp = at ?? '2026-12-05T00:00:00.000Z';
  const deck: Deck = {
    id: DECK,
    parentId: null,
    name: 'Paket',
    archived: false,
    position: 'a0',
    presetId: null,
    createdAt: stamp,
    updatedAt: stamp,
    deletedAt: null,
  };
  const note: BundleNote = {
    update: 'always',
    media: [],
    note: {
      id: NOTE,
      deckId: DECK,
      type: 'basic',
      typeVersion: 1,
      fields: { front, back: 'b', reverse: false },
      tags: [],
      tier: 'kern',
      sources: [],
      externalId: 'n1',
      ...(at === undefined ? {} : { createdAt: at, updatedAt: at }),
    },
  };
  return {
    origin: 'lernpaket',
    kind: 'share',
    ...(at === undefined ? { undatedStamp: stamp } : { madeAt: at }),
    presets: [],
    sources: [],
    decks: [deck],
    structureUpdate: 'always',
    notes: [note],
    unsupported: {},
  };
}

describe('import on a device that is behind the account', () => {
  it.each([
    ['dated', FILE_TIME],
    ['undated', undefined],
  ])('keeps edits made on another device (%s file)', async (_name, at) => {
    const w = new World();
    const a = await w.device();
    const b = await w.device();
    await a.import(file('Datei', at));
    w.t += DAY;
    await a.store.notes.update(NOTE, { fields: { front: 'Meine', back: 'b', reverse: false } }, [
      { ordinal: 1, key: 'fwd' },
    ]);
    await a.store.cards.update((await a.card()).id, { suspended: true });
    await a.store.decks.update(DECK, { name: 'Umbenannt' });
    await a.sync();

    w.t += DAY;
    await b.import(file('Datei', at));
    expect(await b.note()).toBe('Datei');
    await b.sync();
    await a.sync();
    for (const d of [a, b]) {
      expect(await d.note()).toBe('Meine');
      expect(await d.deck()).toBe('Umbenannt');
      expect((await d.card()).suspended).toBe(true);
    }
  });

  it('a newer file still updates content nobody touched', async () => {
    const w = new World();
    const a = await w.device();
    const b = await w.device();
    await a.import(file('Version 1'));
    await a.sync();
    await b.import(file('Version 2', '2026-06-01T10:00:00.000Z'));
    await b.sync();
    await a.sync();
    expect(await a.note()).toBe('Version 2');
  });

  it('edits made after the import count as made now', async () => {
    const w = new World();
    const a = await w.device();
    const b = await w.device();
    await a.import(file('Datei'));
    await a.sync();
    await b.import(file('Datei'));
    w.t += DAY;
    await b.store.decks.update(DECK, { name: 'Später' });
    await b.sync();
    await a.sync();
    expect(await a.deck()).toBe('Später');
  });

  it('brings back a deck that was deleted on another device', async () => {
    const w = new World();
    const a = await w.device();
    const b = await w.device();
    await a.import(file('Datei'));
    w.t += DAY;
    await a.store.decks.softDelete(DECK);
    await a.sync();
    w.t += DAY;
    await b.import(file('Datei'));
    await b.sync();
    await a.sync();
    expect(await a.deck()).toBe('Paket');
    expect(await a.note()).toBe('Datei');
  });

  it('settings from a backup do not replace newer ones of the account', async () => {
    const w = new World();
    const a = await w.device();
    const b = await w.device();
    await a.store.settings.updateUser({ dayStartHour: 6 });
    await a.sync();
    w.t += DAY;
    await b.import({ ...file('Datei'), kind: 'backup', settings: { dayStartHour: 2 } });
    expect((await b.store.settings.getUser()).dayStartHour).toBe(2);
    await b.sync();
    await a.sync();
    for (const d of [a, b]) expect((await d.store.settings.getUser()).dayStartHour).toBe(6);
  });
});
