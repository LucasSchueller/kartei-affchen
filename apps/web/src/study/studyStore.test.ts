import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import type { KarteiStore } from '@kartei/core';
import { recomputeSchedule } from '@kartei/scheduler';
import { openDexieStore, useIndexedDbGlobals } from '@kartei/storage-dexie';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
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

  it('brings a card in a learning step back once due, and shows the wait before', async () => {
    const deck = await store.decks.create({ parentId: null, name: 'A' });
    const { cards } = await addBasicNote(store, deck, 'F', 'B');
    let t = Date.parse('2030-06-15T10:00:00.000Z');
    const session = createStudyStore({ store, rootId: deck.id, now: () => new Date(t) });
    await session.start();
    session.reveal();
    await session.rate(3); // new card, Good: next learning step (10 min)
    const waiting = session.getState();
    expect(waiting.status).toBe('waiting');
    if (waiting.status === 'waiting') {
      expect(waiting.nextDue).toBe(t + 10 * 60_000);
    }
    t += 5 * 60_000;
    session.tick();
    expect(session.getState().status).toBe('waiting');
    t += 5 * 60_000;
    session.tick();
    const back = session.getState();
    expect(back.status).toBe('active');
    if (back.status === 'active') expect(back.entries[back.index]!.card.id).toBe(cards[0]!.id);
    session.reveal();
    await session.rate(3); // graduates to review
    expect(session.getState().status).toBe('done');
  });

  it('ignores a second tap while a rating is being saved', async () => {
    const deck = await store.decks.create({ parentId: null, name: 'A' });
    const { cards } = await addBasicNote(store, deck, 'F', 'B');
    const session = createStudyStore({ store, rootId: deck.id });
    await session.start();
    session.reveal();
    await Promise.all([session.rate(3), session.rate(3)]);
    expect(await store.reviews.listByCard(cards[0]!.id)).toHaveLength(1);
  });

  it('keeps the card after a failed save and succeeds on retry', async () => {
    const deck = await store.decks.create({ parentId: null, name: 'A' });
    const { cards } = await addBasicNote(store, deck, 'F', 'B');
    const record = vi.spyOn(store.reviews, 'record').mockRejectedValueOnce(new Error('disk'));
    const session = createStudyStore({ store, rootId: deck.id });
    await session.start();
    session.reveal();
    await session.rate(3);
    const failed = session.getState();
    expect(failed.status === 'active' && failed.saveFailed && failed.revealed).toBe(true);
    expect(await store.reviews.listByCard(cards[0]!.id)).toHaveLength(0);
    await session.rate(3);
    expect(record).toHaveBeenCalledTimes(2);
    expect(await store.reviews.listByCard(cards[0]!.id)).toHaveLength(1);
    expect(session.getState().status).toBe('waiting');
  });

  it('retries only the repair after stale, without a second log', async () => {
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
    const setSchedule = vi
      .spyOn(second.cards, 'setSchedule')
      .mockRejectedValueOnce(new Error('disk'));
    await b.rate(4);
    expect(await store.reviews.listByCard(cards[0]!.id)).toHaveLength(2);
    const failed = b.getState();
    expect(failed.status === 'active' && failed.saveFailed).toBe(true);
    await b.rate(4);
    expect(setSchedule).toHaveBeenCalledTimes(2);
    const logs = await store.reviews.listByCard(cards[0]!.id);
    expect(logs).toHaveLength(2);
    expect((await store.cards.get(cards[0]!.id))!.schedule).toEqual(
      await recomputeSchedule(cards[0]!.id, logs),
    );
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
