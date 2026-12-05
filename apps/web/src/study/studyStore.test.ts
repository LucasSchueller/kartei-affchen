import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import type { KarteiStore } from '@kartei/core';
import { recomputeSchedule } from '@kartei/scheduler';
import { openDexieStore, useIndexedDbGlobals } from '@kartei/storage-dexie';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createStudyStore } from './studyStore';
import { addBasicNote } from './testUtils';

let restore: () => void;
let store: KarteiStore;
let second: KarteiStore;

beforeEach(async () => {
  restore = useIndexedDbGlobals(new IDBFactory(), IDBKeyRange);
  store = await openDexieStore();
  second = await openDexieStore();
});
afterEach(() => {
  store.close();
  second.close();
  restore();
});

describe('study session', () => {
  it('writes the log and a schedule equal to recomputeSchedule', async () => {
    const deck = await store.decks.create({ parentId: null, name: 'A' });
    const { cards } = await addBasicNote(store, deck, 'Front', 'Back');
    const session = createStudyStore({
      store,
      rootId: deck.id,
      now: () => new Date('2030-06-15T10:00:00.000Z'),
    });
    await session.start();
    expect(session.getState().status).toBe('active');
    session.reveal();
    await session.rate(3);

    const logs = await store.reviews.listByCard(cards[0]!.id);
    expect(logs).toHaveLength(1);
    expect(logs[0]).toMatchObject({
      rating: 3,
      countedForFsrs: true,
      kind: 'review',
      mode: 'scheduled',
    });
    const stored = await store.cards.get(cards[0]!.id);
    expect(stored!.schedule).toEqual(await recomputeSchedule(cards[0]!.id, logs));
    expect(stored!.schedule.reps).toBe(1);
  });

  it('does not rate before the card is revealed', async () => {
    const deck = await store.decks.create({ parentId: null, name: 'A' });
    const { cards } = await addBasicNote(store, deck, 'F', 'B');
    const session = createStudyStore({ store, rootId: deck.id });
    await session.start();
    await session.rate(3);
    expect(await store.reviews.listByCard(cards[0]!.id)).toHaveLength(0);
  });

  it('stops at the daily limit of new cards', async () => {
    const deck = await store.decks.create({ parentId: null, name: 'A' });
    await store.decks.update(deck.id, { overrides: { newPerDay: 1 } });
    await addBasicNote(store, deck, '1', '1');
    await addBasicNote(store, deck, '2', '2');
    const now = () => new Date();
    const session = createStudyStore({ store, rootId: deck.id, now });
    await session.start();
    session.reveal();
    await session.rate(4);
    expect(session.getState().status).toBe('done');
    const again = createStudyStore({ store, rootId: deck.id, now });
    await again.start();
    expect(again.getState().status).toBe('done');
  });

  it('keeps a failed card in the run until it leaves the learning step', async () => {
    const deck = await store.decks.create({ parentId: null, name: 'A' });
    await addBasicNote(store, deck, 'F', 'B');
    const session = createStudyStore({ store, rootId: deck.id });
    await session.start();
    session.reveal();
    await session.rate(1);
    const state = session.getState();
    expect(state.status).toBe('active');
    if (state.status === 'active') expect(state.entries).toHaveLength(2);
  });

  it('recomputes from all logs when another tab changed the card (stale)', async () => {
    const deck = await store.decks.create({ parentId: null, name: 'A' });
    const { cards } = await addBasicNote(store, deck, 'F', 'B');
    const a = createStudyStore({
      store,
      rootId: deck.id,
      now: () => new Date('2030-06-15T10:00:00.000Z'),
    });
    const b = createStudyStore({
      store: second,
      rootId: deck.id,
      now: () => new Date('2030-06-15T10:05:00.000Z'),
    });
    await a.start();
    await b.start();
    a.reveal();
    b.reveal();
    await a.rate(3);
    await b.rate(4);

    const logs = await store.reviews.listByCard(cards[0]!.id);
    expect(logs).toHaveLength(2);
    const stored = await store.cards.get(cards[0]!.id);
    expect(stored!.schedule).toEqual(await recomputeSchedule(cards[0]!.id, logs));
    expect(stored!.schedule.reps).toBe(2);
  });
});
