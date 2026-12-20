import {
  type Card,
  type Deck,
  type Id,
  type KarteiStore,
  type PartialPresetSettings,
} from '@kartei/core';
import { createMemoryStore } from '@kartei/core/testing';
import { describe, expect, it } from 'vitest';
import { createSessionController, type ControllerState, type SessionController } from '../index.js';

/** ADR 0019 sections 3, 6 and 7: linked failure rounds, card list from outside, Pomodoro. */
const START = Date.parse('2030-06-15T10:00:00.000Z');

interface Env {
  store: KarteiStore;
  setNow(ms: number): void;
  now(): number;
  clock: () => Date;
}

function makeEnv(): Env {
  let ms = START;
  const clock = () => new Date(ms);
  return {
    store: createMemoryStore(clock),
    setNow: (v) => {
      ms = v;
    },
    now: () => ms,
    clock,
  };
}

const baseSettings: PartialPresetSettings = {
  selection: 'all',
  order: 'fixed',
  subdeckMode: 'sequential',
  failedHandling: 'endOfRun',
  ratingScheme: 'binary',
  offScheduleRunsAffectFsrs: true,
  resumeInterrupted: true,
};

async function makeDeck(
  store: KarteiStore,
  name: string,
  fronts: readonly string[],
  overrides: PartialPresetSettings = {},
): Promise<{ deck: Deck; cards: Card[] }> {
  const deck = await store.decks.create({
    parentId: null,
    name,
    overrides: { ...baseSettings, ...overrides },
  });
  const cards: Card[] = [];
  for (const front of fronts) {
    const { cards: made } = await store.notes.create(
      {
        deckId: deck.id,
        type: 'basic',
        typeVersion: 1,
        fields: { front, back: 'x' },
        tags: [],
        tier: 'kern',
        sources: [],
      },
      [{ ordinal: 1, key: 'fwd' }],
    );
    cards.push(made[0] as Card);
  }
  return { deck, cards };
}

function front(state: ControllerState): string {
  if (state.status !== 'active') throw new Error(`not active: ${state.status}`);
  return String(state.entry.note.fields['front']);
}

async function rate(env: Env, c: SessionController, value: number, ms = 1000): Promise<void> {
  env.setNow(env.now() + ms);
  c.reveal();
  await c.rate(value);
  if (c.getState().status === 'roundBreak') await c.continueRound();
}

/** Rates with the given values and returns the fronts in the order they were shown. */
async function play(env: Env, c: SessionController, values: readonly number[]): Promise<string[]> {
  const seen: string[] = [];
  for (const v of values) {
    seen.push(front(c.getState()));
    await rate(env, c, v);
  }
  return seen;
}

describe('ADR 0019 section 3: linked cards in the failure round', () => {
  async function setup(over: PartialPresetSettings, linkedOf: (id: Id) => Id[]) {
    const env = makeEnv();
    const { deck, cards } = await makeDeck(env.store, 'Main', ['A', 'B'], over);
    const other = await makeDeck(env.store, 'Other', ['X1', 'X2', 'X3', 'X4']);
    const [a, b] = cards as [Card, Card];
    const [x1, x2, x3, x4] = other.cards as [Card, Card, Card, Card];
    const make = (opts: { linked?: (id: Id) => Promise<readonly Id[]> } = {}) =>
      createSessionController({
        store: env.store,
        rootDeckId: deck.id,
        clock: env.clock,
        linkedCards: opts.linked ?? ((id) => Promise.resolve(linkedOf(id))),
      });
    return { env, deck, a, b, x1, x2, x3, x4, make };
  }

  it('a failure with two linked notes brings their cards into the failure round without FSRS', async () => {
    const t = await setup({ studyLinkedOnFail: true }, () => []);
    const c = t.make({ linked: (id) => Promise.resolve(id === t.a.id ? [t.x1.id, t.x2.id] : []) });
    await c.open();
    const seen = await play(t.env, c, [1, 2, 2, 2, 2]);
    expect(seen).toEqual(['A', 'B', 'A', 'X1', 'X2']);
    expect(c.getState()).toMatchObject({ status: 'finished' });
    for (const x of [t.x1, t.x2]) {
      const logs = await t.env.store.reviews.listByCard(x.id);
      expect(logs).toHaveLength(1);
      expect(logs[0]).toMatchObject({ mode: 'retryRound', countedForFsrs: false });
      expect(logs[0]!.fsrsAfter).toEqual(logs[0]!.fsrsBefore);
      expect((await t.env.store.cards.get(x.id))!.schedule).toEqual(x.schedule);
    }
    // the failed card itself keeps counting as before
    const own = await t.env.store.reviews.listByCard(t.a.id);
    expect(own.every((l) => l.countedForFsrs)).toBe(true);
    c.dispose();
  });

  it('takes at most 3, skips duplicates, suspended, session members and repeats nothing', async () => {
    const t = await setup({ studyLinkedOnFail: true }, () => []);
    await t.env.store.cards.update(t.x3.id, { suspended: true });
    const c = t.make({
      linked: () => Promise.resolve([t.b.id, t.x1.id, t.x1.id, t.x3.id, t.x2.id, t.x4.id, t.a.id]),
    });
    await c.open();
    // B is in the plan, X3 is suspended; X1, X2, X4 are the three taken
    const seen = await play(t.env, c, [1, 2, 2, 2, 2, 2]);
    expect(seen).toEqual(['A', 'B', 'A', 'X1', 'X2', 'X4']);
    c.dispose();
  });

  it('a failed linked card does not pull in more linked cards', async () => {
    const t = await setup({ studyLinkedOnFail: true }, () => []);
    const c = t.make({ linked: (id) => Promise.resolve(id === t.a.id ? [t.x1.id] : [t.x2.id]) });
    await c.open();
    // A fails -> X1 joins; X1 fails in round 1 -> no X2, but X1 itself repeats
    const seen = await play(t.env, c, [1, 2, 2, 1, 2]);
    expect(seen).toEqual(['A', 'B', 'A', 'X1', 'X1']);
    expect(c.getState().status).toBe('finished');
    c.dispose();
  });

  it('with the setting off, or without the dependency, nothing changes', async () => {
    const off = await setup({ studyLinkedOnFail: false }, () => []);
    const c1 = off.make({ linked: () => Promise.resolve([off.x1.id]) });
    await c1.open();
    expect(await play(off.env, c1, [1, 2, 2])).toEqual(['A', 'B', 'A']);
    expect(c1.getState().status).toBe('finished');
    c1.dispose();

    const on = await setup({ studyLinkedOnFail: true }, () => []);
    const c2 = createSessionController({
      store: on.env.store,
      rootDeckId: on.deck.id,
      clock: on.env.clock,
    });
    await c2.open();
    expect(await play(on.env, c2, [1, 2, 2])).toEqual(['A', 'B', 'A']);
    c2.dispose();
  });

  it('adds no linked cards when failed cards are not repeated', async () => {
    const t = await setup({ studyLinkedOnFail: true, failedHandling: 'none' }, () => []);
    const c = t.make({ linked: () => Promise.resolve([t.x1.id]) });
    await c.open();
    expect(await play(t.env, c, [1, 2])).toEqual(['A', 'B']);
    expect(c.getState().status).toBe('finished');
    c.dispose();
  });

  it('a failing lookup never stops the session', async () => {
    const t = await setup({ studyLinkedOnFail: true }, () => []);
    const c = t.make({
      linked: () => Promise.reject(new Error('boom')),
    });
    await c.open();
    expect(await play(t.env, c, [1, 2, 2])).toEqual(['A', 'B', 'A']);
    c.dispose();
  });

  it('resuming keeps the added cards; undo withdraws them with the rating', async () => {
    const t = await setup({ studyLinkedOnFail: true }, () => []);
    const linked = (id: Id) => Promise.resolve(id === t.a.id ? [t.x1.id, t.x2.id] : []);
    const first = t.make({ linked });
    await first.open();
    await play(t.env, first, [1, 2]);
    first.dispose();

    const again = t.make({ linked });
    await again.open();
    expect(again.getState().status).toBe('resumeOffer');
    await again.resume();
    expect(await play(t.env, again, [2, 2, 2])).toEqual(['A', 'X1', 'X2']);
    again.dispose();

    // undo of the failing rating removes the linked cards again
    const u = t.make({ linked });
    await u.open();
    await u.restart();
    await play(t.env, u, [1]);
    expect(await u.undo()).toBe(true);
    expect(front(u.getState())).toBe('A');
    expect(await play(t.env, u, [2, 2])).toEqual(['A', 'B']);
    expect(u.getState().status).toBe('finished');
    u.dispose();
  });
});

describe('ADR 0019 section 6: card list from outside', () => {
  it('studies the given order across decks, off schedule, counting as the preset says', async () => {
    const env = makeEnv();
    const a = await makeDeck(env.store, 'A', ['a1', 'a2'], { selection: 'due' });
    const b = await makeDeck(env.store, 'B', ['b1']);
    const [a1, a2] = a.cards as [Card, Card];
    const [b1] = b.cards as [Card];
    const list = [b1.id, a2.id, 'unknown-id', a1.id, b1.id];
    const c = createSessionController({
      store: env.store,
      rootDeckId: a.deck.id,
      clock: env.clock,
      cardList: list,
    });
    await c.open();
    expect(await play(env, c, [2, 2, 2])).toEqual(['b1', 'a2', 'a1']);
    const logs = await env.store.reviews.listByCard(b1.id);
    expect(logs[0]).toMatchObject({ mode: 'offSchedule', countedForFsrs: true });
    c.dispose();

    const off = makeEnv();
    const d = await makeDeck(off.store, 'D', ['p', 'q'], { offScheduleRunsAffectFsrs: false });
    const c2 = createSessionController({
      store: off.store,
      rootDeckId: d.deck.id,
      clock: off.clock,
      cardList: [d.cards[1]!.id, d.cards[0]!.id],
    });
    await c2.open();
    expect(await play(off, c2, [2, 2])).toEqual(['q', 'p']);
    const l2 = await off.store.reviews.listByCard(d.cards[1]!.id);
    expect(l2[0]).toMatchObject({ mode: 'offSchedule', countedForFsrs: false });
    c2.dispose();
  });

  it('a normal stored session is not offered to a card list start', async () => {
    const env = makeEnv();
    const d = await makeDeck(env.store, 'D', ['p', 'q']);
    const normal = createSessionController({
      store: env.store,
      rootDeckId: d.deck.id,
      clock: env.clock,
    });
    await normal.open();
    await play(env, normal, [2]);
    normal.dispose();
    const list = createSessionController({
      store: env.store,
      rootDeckId: d.deck.id,
      clock: env.clock,
      cardList: [d.cards[1]!.id],
    });
    await list.open();
    expect(list.getState().status).toBe('active');
    expect(front(list.getState())).toBe('q');
    list.dispose();
  });

  it('a card list session does not replace the interrupted normal session', async () => {
    const env = makeEnv();
    const d = await makeDeck(env.store, 'D', ['p', 'q', 'r']);
    const make = (cardList?: readonly Id[]) =>
      createSessionController({
        store: env.store,
        rootDeckId: d.deck.id,
        clock: env.clock,
        ...(cardList ? { cardList } : {}),
      });
    const normal = make();
    await normal.open();
    await play(env, normal, [2]);
    normal.dispose();
    const list = make([d.cards[2]!.id]);
    await list.open();
    await play(env, list, [2]);
    list.dispose();
    const again = make();
    await again.open();
    expect(again.getState().status).toBe('resumeOffer');
    again.dispose();
  });
});

describe('ADR 0019 section 7: Pomodoro in the session', () => {
  const timer = { timer: { pomodoroWork: 1, pomodoroBreak: 2 } };
  const open = async (env: Env, deck: Deck) => {
    const c = createSessionController({
      store: env.store,
      rootDeckId: deck.id,
      clock: env.clock,
      pomodoro: true,
    });
    await c.open();
    return c;
  };

  it('break after the card that ends the work time; break time is not in durationMs', async () => {
    const env = makeEnv();
    const { deck, cards } = await makeDeck(env.store, 'D', ['A', 'B', 'C'], timer);
    const c = await open(env, deck);
    await rate(env, c, 2, 90_000); // work time (60 s) is over after this card
    const s = c.getState();
    expect(s).toMatchObject({ status: 'break', remainingMs: 120_000 });
    env.setNow(env.now() + 10 * 60_000); // user stays away for 10 minutes
    await c.skipBreak();
    expect(c.getState().status).toBe('active');
    await rate(env, c, 2, 3000);
    const [la] = await env.store.reviews.listByCard(cards[0]!.id);
    const [lb] = await env.store.reviews.listByCard(cards[1]!.id);
    expect(la!.durationMs).toBe(90_000);
    expect(lb!.durationMs).toBe(3000);
    expect(c.getTimer()).toMatchObject({ phase: 'work' });
    c.dispose();
  });

  it('extending the break adds 5 minutes; the timer survives resuming', async () => {
    const env = makeEnv();
    const { deck } = await makeDeck(env.store, 'D', ['A', 'B', 'C'], timer);
    const c = await open(env, deck);
    await rate(env, c, 2, 61_000);
    await c.extendBreak();
    expect(c.getState()).toMatchObject({ status: 'break', remainingMs: 7 * 60_000 });
    c.dispose();

    env.setNow(env.now() + 60_000);
    const again = await open(env, deck);
    expect(again.getState().status).toBe('resumeOffer');
    await again.resume();
    expect(again.getState()).toMatchObject({ status: 'break', remainingMs: 6 * 60_000 });
    expect(again.getTimer()).toMatchObject({ phase: 'break', lengthMs: 7 * 60_000 });
    again.dispose();
  });

  it('a break that ran out while closed resumes into work', async () => {
    const env = makeEnv();
    const { deck } = await makeDeck(env.store, 'D', ['A', 'B', 'C'], timer);
    const c = await open(env, deck);
    await rate(env, c, 2, 61_000);
    c.dispose();
    env.setNow(env.now() + 3 * 60_000);
    const again = await open(env, deck);
    await again.resume();
    expect(again.getState().status).toBe('active');
    expect(again.getTimer()).toMatchObject({ phase: 'work' });
    again.dispose();
  });

  it('without the pomodoro option the preset timer changes nothing', async () => {
    const env = makeEnv();
    const { deck } = await makeDeck(env.store, 'D', ['A', 'B'], timer);
    const c = createSessionController({ store: env.store, rootDeckId: deck.id, clock: env.clock });
    await c.open();
    await rate(env, c, 2, 300_000);
    expect(c.getState().status).toBe('active');
    expect(c.getTimer()).toBeNull();
    c.dispose();
  });
});

describe('stored sessions of older versions', () => {
  it('a snapshot without ADR 0019 fields still opens and resumes', async () => {
    const env = makeEnv();
    const { deck } = await makeDeck(env.store, 'D', ['A', 'B', 'C']);
    const c = createSessionController({ store: env.store, rootDeckId: deck.id, clock: env.clock });
    await c.open();
    await play(env, c, [2]);
    c.dispose();
    const stored = { ...(await env.store.sessions.get(deck.id)) } as Record<string, unknown>;
    delete stored['timer'];
    delete stored['origin'];
    const config = { ...(stored['config'] as Record<string, unknown>) };
    delete config['studyLinkedOnFail'];
    stored['config'] = config;
    await env.store.sessions.put(stored as never);
    const again = createSessionController({
      store: env.store,
      rootDeckId: deck.id,
      clock: env.clock,
    });
    await again.open();
    expect(again.getState().status).toBe('resumeOffer');
    await again.resume();
    expect(front(again.getState())).toBe('B');
    again.dispose();
  });
});
