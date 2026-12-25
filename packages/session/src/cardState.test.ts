import { isLeech, LEECH_LAPSES, type Card, type Deck, type KarteiStore } from '@kartei/core';
import { createMemoryStore } from '@kartei/core/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  buildQueue,
  createSessionController,
  deckCounts,
  loadStudyContext,
  planFromCardList,
  type ControllerState,
  type SessionController,
} from './index.js';

const NOW = new Date('2030-06-15T10:00:00.000Z');
// Start of the next study day (4:00, UTC is pinned in the user settings).
const TOMORROW = '2030-06-16T04:00:00.000Z';
let now = NOW;
let store: KarteiStore;

beforeEach(async () => {
  now = NOW;
  store = createMemoryStore(() => now);
  await store.settings.updateUser({ timezone: 'UTC', dayStartHour: 4 });
});

async function mkDeck(
  settings: Record<string, unknown> = {},
  parent: Deck | null = null,
): Promise<Deck> {
  const deck = await store.decks.create({ parentId: parent?.id ?? null, name: 'Stapel' });
  return store.decks.update(deck.id, {
    overrides: { order: 'fixed', ratingScheme: 'binary', ...settings },
  });
}

/** A basic note; `reverse` gives two sibling cards. */
async function add(deck: Deck, front: string, reverse = false): Promise<Card[]> {
  const { cards } = await store.notes.create(
    {
      deckId: deck.id,
      type: 'basic',
      typeVersion: 1,
      fields: { front, back: 'x', reverse },
      tags: [],
      tier: 'kern',
      sources: [],
    },
    reverse
      ? [
          { ordinal: 1, key: 'fwd' },
          { ordinal: 2, key: 'rev' },
        ]
      : [{ ordinal: 1, key: 'fwd' }],
  );
  return cards;
}

async function start(deck: Deck): Promise<SessionController> {
  const c = createSessionController({
    store,
    rootDeckId: deck.id,
    clock: () => now,
    random: () => 0.5,
  });
  await c.open();
  return c;
}

type Active = Extract<ControllerState, { status: 'active' }>;
function active(c: SessionController): Active {
  const s = c.getState();
  if (s.status !== 'active') throw new Error(`not active: ${s.status}`);
  return s;
}
const current = (c: SessionController) => active(c).entry.card.id;
async function rate(c: SessionController, value: number): Promise<void> {
  c.reveal();
  await c.rate(value);
}
const card = async (id: string) => (await store.cards.get(id))!;
const logCount = async (id: string) => (await store.reviews.listByCard(id)).length;

describe('suspend and bury during a session', () => {
  async function three(settings: Record<string, unknown> = {}) {
    const deck = await mkDeck(settings);
    const [a] = await add(deck, 'A');
    const [b] = await add(deck, 'B');
    const [c] = await add(deck, 'C');
    return { deck, a: a!, b: b!, c: c! };
  }

  it('suspends the shown card without a log and moves on', async () => {
    const { deck, a, b } = await three();
    const c = await start(deck);
    await c.suspendCurrent();
    expect((await card(a.id)).suspended).toBe(true);
    expect(await logCount(a.id)).toBe(0);
    expect(current(c)).toBe(b.id);
    expect(active(c).progress).toEqual({ done: 0, total: 2 });
    expect(active(c).canUndo).toBe(true);
  });

  it('buries until the start of the next study day', async () => {
    const { deck, a } = await three();
    // 2:00 still belongs to the study day of the 14th: the next one starts today at 4:00.
    now = new Date('2030-06-15T02:00:00.000Z');
    const c = await start(deck);
    await c.buryCurrent();
    expect((await card(a.id)).buriedUntil).toBe('2030-06-15T04:00:00.000Z');
    now = NOW;
    const ctx = await loadStudyContext(store, now);
    expect(buildQueue(deck.id, ctx).new.map((x) => x.id)).toContain(a.id);
  });

  it('takes the card out of an open failure round', async () => {
    // All cards without FSRS influence: only the failure comes back.
    const { deck, a, b, c: third } = await three({ selection: 'all' });
    const c = await start(deck);
    await rate(c, 1);
    await rate(c, 2);
    await rate(c, 2);
    await c.continueRound();
    expect(current(c)).toBe(a.id);
    await c.buryCurrent();
    expect(c.getState().status).toBe('finished');
    expect((await card(a.id)).buriedUntil).toBe(TOMORROW);
    expect([await logCount(b.id), await logCount(third.id)]).toEqual([1, 1]);
  });

  it('takes a waiting learning step card out for good', async () => {
    const deck = await mkDeck({ failedHandling: 'none' });
    const [a] = await add(deck, 'A');
    const [b] = await add(deck, 'B');
    const c = await start(deck);
    await rate(c, 1);
    await rate(c, 2);
    if (c.getState().status === 'waiting') await c.pull();
    expect(current(c)).toBe(a!.id);
    await c.suspendCurrent();
    if (c.getState().status === 'waiting') await c.pull();
    expect(current(c)).toBe(b!.id);
    expect(active(c).progress.total).toBe(1);
  });

  it('undo takes suspend and bury back, then the rating before', async () => {
    const { deck, a, b } = await three();
    const c = await start(deck);
    await rate(c, 2);
    await c.suspendCurrent();
    expect(await c.undo()).toBe(true);
    expect(c.getLastUndo()).toBe('cardAction');
    expect((await card(b.id)).suspended).toBe(false);
    expect(current(c)).toBe(b.id);
    expect(active(c).progress.total).toBe(3);
    await c.buryCurrent();
    expect(await c.undo()).toBe(true);
    expect((await card(b.id)).buriedUntil).toBeUndefined();
    expect(current(c)).toBe(b.id);
    expect(await c.undo()).toBe(true);
    expect(c.getLastUndo()).toBe('rating');
    expect(current(c)).toBe(a.id);
  });

  it('stays out after closing and resuming', async () => {
    const { deck, c: third } = await three();
    const first = await start(deck);
    await rate(first, 2);
    await first.suspendCurrent();
    first.dispose();
    const second = await start(deck);
    expect(second.getState()).toMatchObject({ status: 'resumeOffer', total: 2 });
    await second.resume();
    expect(current(second)).toBe(third.id);
    expect(await second.undo()).toBe(true);
    expect(active(second).progress.total).toBe(3);
  });

  it('keeps the card on a failed save and repeats it with retrySave', async () => {
    const { deck, a, b } = await three();
    const c = await start(deck);
    const update = vi.spyOn(store.cards, 'update').mockRejectedValueOnce(new Error('full'));
    await c.suspendCurrent();
    expect(active(c).saveError).not.toBeNull();
    expect(current(c)).toBe(a.id);
    expect((await card(a.id)).suspended).toBe(false);
    // Everything else waits for the pending save.
    await c.buryCurrent();
    expect(update).toHaveBeenCalledTimes(1);
    await c.retrySave();
    expect((await card(a.id)).suspended).toBe(true);
    expect(current(c)).toBe(b.id);
    expect(active(c).saveError).toBeNull();
  });
});

describe('buryRelated', () => {
  async function siblings(on: boolean, settings: Record<string, unknown> = {}) {
    const deck = await mkDeck({ buryRelated: on, ...settings });
    const [fwd, rev] = await add(deck, 'A', true);
    const [other] = await add(deck, 'B');
    return { deck, fwd: fwd!, rev: rev!, other: other! };
  }

  it('plans one card per note and counts the same', async () => {
    const { deck, fwd, other } = await siblings(true);
    const ctx = await loadStudyContext(store, now);
    expect(buildQueue(deck.id, ctx).new.map((x) => x.id)).toEqual([fwd.id, other.id]);
    expect(deckCounts(ctx).get(deck.id)).toEqual({ due: 0, new: 2 });
    const c = await start(deck);
    expect(active(c).progress.total).toBe(2);
  });

  it('buries the sibling with the first rating, undo restores it', async () => {
    const { deck, rev } = await siblings(true);
    const c = await start(deck);
    await rate(c, 2);
    expect((await card(rev.id)).buriedUntil).toBe(TOMORROW);
    expect(deckCounts(await loadStudyContext(store, now)).get(deck.id)!.new).toBe(1);
    expect(await c.undo()).toBe(true);
    expect((await card(rev.id)).buriedUntil).toBeUndefined();
  });

  it('removes a sibling that joined the session and brings it back on undo', async () => {
    const { deck, fwd, rev } = await siblings(false);
    const c = await start(deck);
    expect(active(c).progress.total).toBe(3);
    // Switched on for the next session start: settings of the running one come from `open`.
    c.dispose();
    await store.decks.update(deck.id, {
      overrides: { order: 'fixed', ratingScheme: 'binary', buryRelated: true },
    });
    // The sibling is learning now: learning steps are planned and never buried.
    await store.cards.setSchedule(rev.id, {
      ...rev.schedule,
      state: 1,
      status: 'learning',
      due: '2030-06-15T09:00:00.000Z',
      lastReview: '2030-06-15T08:50:00.000Z',
      reps: 1,
    });
    const next = await start(deck);
    expect(current(next)).toBe(rev.id);
    expect(active(next).progress.total).toBe(2);
    await rate(next, 2);
    // Rating the learning card buries the new sibling.
    expect((await card(fwd.id)).buriedUntil).toBe(TOMORROW);
    expect((await card(rev.id)).buriedUntil).toBeUndefined();
  });

  it('keeps the rating pending until the sibling is buried', async () => {
    const { deck, fwd, rev } = await siblings(true);
    const c = await start(deck);
    vi.spyOn(store.cards, 'update').mockRejectedValueOnce(new Error('full'));
    await rate(c, 2);
    expect(active(c).saveError).not.toBeNull();
    await c.retrySave();
    expect((await card(rev.id)).buriedUntil).toBe(TOMORROW);
    expect(await logCount(fwd.id)).toBe(1);
    expect(current(c)).not.toBe(fwd.id);
  });

  it('leaves siblings alone when off or when all cards are studied', async () => {
    const off = await siblings(false);
    const c = await start(off.deck);
    await rate(c, 2);
    expect((await card(off.rev.id)).buriedUntil).toBeUndefined();

    const all = await siblings(true, { selection: 'all', offScheduleRunsAffectFsrs: true });
    const d = await start(all.deck);
    expect(active(d).progress.total).toBe(3);
    await rate(d, 2);
    expect((await card(all.rev.id)).buriedUntil).toBeUndefined();
  });
});

describe('archived decks', () => {
  it('count neither in parents nor in sub-decks nor in card lists', async () => {
    const root = await mkDeck();
    const child = await mkDeck({}, root);
    const grandChild = await mkDeck({}, child);
    const [a] = await add(root, 'A');
    const [b] = await add(grandChild, 'B');
    await store.decks.update(child.id, { archived: true });
    const ctx = await loadStudyContext(store, now);
    const counts = deckCounts(ctx);
    expect(counts.get(root.id)!.new).toBe(1);
    expect(counts.get(child.id)!.new).toBe(0);
    expect(counts.get(grandChild.id)!.new).toBe(0);
    expect(planFromCardList([a!.id, b!.id], ctx, 1).cardIds).toEqual([a!.id]);
  });
});

describe('isLeech', () => {
  it('starts at LEECH_LAPSES', async () => {
    const [a] = await add(await mkDeck(), 'A');
    const at = (lapses: number) => isLeech({ schedule: { ...a!.schedule, lapses } });
    expect([at(LEECH_LAPSES - 1), at(LEECH_LAPSES)]).toEqual([false, true]);
  });
});
