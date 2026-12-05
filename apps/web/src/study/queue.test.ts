import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import type { KarteiStore } from '@kartei/core';
import { openDexieStore, useIndexedDbGlobals } from '@kartei/storage-dexie';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildQueue, deckCounts, loadStudyContext } from './queue';
import { formatInterval } from './interval';
import { addBasicNote } from './testUtils';

let restore: () => void;
let store: KarteiStore;
const NOW = new Date('2030-06-15T10:00:00.000Z');

beforeEach(async () => {
  restore = useIndexedDbGlobals(new IDBFactory(), IDBKeyRange);
  store = await openDexieStore();
});
afterEach(() => {
  store.close();
  restore();
});

describe('buildQueue', () => {
  it('orders learning, then reviews, then new cards by position', async () => {
    const deck = await store.decks.create({ parentId: null, name: 'A' });
    const learning = await addBasicNote(store, deck, 'l', 'l');
    const review = await addBasicNote(store, deck, 'r', 'r');
    const fresh1 = await addBasicNote(store, deck, 'n1', 'n1');
    const fresh2 = await addBasicNote(store, deck, 'n2', 'n2');
    const base = learning.cards[0]!.schedule;
    await store.cards.setSchedule(learning.cards[0]!.id, {
      ...base,
      state: 1,
      status: 'learning',
      due: '2030-06-15T09:59:00.000Z',
      lastReview: '2030-06-15T09:49:00.000Z',
      reps: 1,
    });
    await store.cards.setSchedule(review.cards[0]!.id, {
      ...base,
      state: 2,
      status: 'review',
      due: '2030-06-10T10:00:00.000Z',
      lastReview: '2030-06-01T10:00:00.000Z',
      scheduledDays: 9,
      reps: 3,
    });
    const q = buildQueue(deck.id, await loadStudyContext(store, NOW));
    expect(q.learning.map((c) => c.id)).toEqual([learning.cards[0]!.id]);
    expect(q.review.map((c) => c.id)).toEqual([review.cards[0]!.id]);
    expect(q.new.map((c) => c.id)).toEqual([fresh1.cards[0]!.id, fresh2.cards[0]!.id]);
  });

  it('applies the daily limit for new cards across the subtree', async () => {
    const parent = await store.decks.create({ parentId: null, name: 'P' });
    await store.decks.update(parent.id, { overrides: { newPerDay: 2 } });
    const child = await store.decks.create({ parentId: parent.id, name: 'C' });
    for (let i = 0; i < 3; i++) await addBasicNote(store, child, `c${i}`, 'x');
    await addBasicNote(store, parent, 'p', 'x');
    const ctx = await loadStudyContext(store, NOW);
    expect(buildQueue(parent.id, ctx).new).toHaveLength(2);
    expect(buildQueue(child.id, ctx).new).toHaveLength(2);
    expect(deckCounts(ctx).get(parent.id)).toEqual({ due: 0, new: 2 });
  });

  it('applies the parent limit when studying the parent over cards in a child', async () => {
    const parent = await store.decks.create({ parentId: null, name: 'P' });
    await store.decks.update(parent.id, { overrides: { newPerDay: 2 } });
    const child = await store.decks.create({ parentId: parent.id, name: 'C' });
    await store.decks.update(child.id, { overrides: { newPerDay: 10 } });
    for (let i = 0; i < 4; i++) await addBasicNote(store, child, `c${i}`, 'x');
    const ctx = await loadStudyContext(store, NOW);
    expect(buildQueue(parent.id, ctx).new).toHaveLength(2);
    expect(buildQueue(child.id, ctx).new).toHaveLength(4);
  });

  it('decides due-ness of day-based cards by the study day (dayStartHour)', async () => {
    const deck = await store.decks.create({ parentId: null, name: 'A' });
    await store.settings.updateUser({ timezone: 'UTC', dayStartHour: 4 });
    const n = await addBasicNote(store, deck, 'r', 'r');
    const card = n.cards[0]!;
    await store.cards.setSchedule(card.id, {
      ...card.schedule,
      state: 2,
      status: 'review',
      due: '2030-06-15T05:00:00.000Z',
      lastReview: '2030-06-12T05:00:00.000Z',
      scheduledDays: 3,
      reps: 2,
    });
    const before = await loadStudyContext(store, new Date('2030-06-15T03:00:00.000Z'));
    expect(buildQueue(deck.id, before).review).toHaveLength(0); // still study day 06-14
    const after = await loadStudyContext(store, new Date('2030-06-15T04:00:00.000Z'));
    expect(buildQueue(deck.id, after).review).toHaveLength(1); // study day 06-15 starts
  });

  it('skips suspended cards', async () => {
    const deck = await store.decks.create({ parentId: null, name: 'A' });
    const n = await addBasicNote(store, deck, 'a', 'b', true);
    const rev = n.cards.find((c) => c.ordinal === 2)!;
    const fwd = n.cards.find((c) => c.ordinal === 1)!;
    await store.cards.update(rev.id, { suspended: true });
    const q = buildQueue(deck.id, await loadStudyContext(store, NOW));
    expect(q.new.map((c) => c.id)).toEqual([fwd.id]);
  });
});

describe('formatInterval', () => {
  it('picks a readable unit', () => {
    expect(formatInterval(30_000)).toEqual({ unit: 'minutes', count: 1 });
    expect(formatInterval(10 * 60_000)).toEqual({ unit: 'minutes', count: 10 });
    expect(formatInterval(3 * 3_600_000)).toEqual({ unit: 'hours', count: 3 });
    expect(formatInterval(4 * 86_400_000)).toEqual({ unit: 'days', count: 4 });
    expect(formatInterval(90 * 86_400_000)).toEqual({ unit: 'months', count: 3 });
    expect(formatInterval(730 * 86_400_000)).toEqual({ unit: 'years', count: 2 });
  });
});
