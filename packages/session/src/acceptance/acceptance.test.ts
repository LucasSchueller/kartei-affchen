import {
  KarteiError,
  positionBetween,
  type Card,
  type Deck,
  type Id,
  type KarteiStore,
  type PartialPresetSettings,
  type ReviewLog,
} from '@kartei/core';
import { createMemoryStore } from '@kartei/core/testing';
import type { Fields, Logger } from '@kartei/log';
import { effectiveLogs, initialSchedule, recomputeSchedule } from '@kartei/scheduler';
import { openDexieStore, useIndexedDbGlobals } from '@kartei/storage-dexie';
import { IDBFactory, IDBKeyRange as FakeKeyRange } from 'fake-indexeddb';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  createSessionController,
  deckCounts,
  loadStudyContext,
  selectCards,
  sessionConfigFrom,
  settingsOf,
  type ControllerState,
  type RateDetail,
  type SessionController,
} from '../index.js';

let restoreGlobals: () => void;
beforeAll(() => {
  restoreGlobals = useIndexedDbGlobals(new IDBFactory(), FakeKeyRange);
});
afterAll(() => restoreGlobals());

const START = Date.parse('2030-06-15T10:00:00.000Z');

interface Env {
  store: KarteiStore;
  /** Closes and reopens the same database (memory: same store). */
  reopen(): Promise<KarteiStore>;
  setNow(ms: number): void;
  now(): number;
  clock: () => Date;
}

type EnvKind = 'memory' | 'dexie';

async function makeEnv(kind: EnvKind): Promise<Env> {
  let ms = START;
  const clock = () => new Date(ms);
  const idb = new IDBFactory();
  const open = () =>
    kind === 'memory'
      ? Promise.resolve(createMemoryStore(clock))
      : openDexieStore({ indexedDB: idb, IDBKeyRange: FakeKeyRange, now: clock });
  let store = await open();
  return {
    get store() {
      return store;
    },
    async reopen() {
      if (kind === 'memory') return store;
      store.close();
      store = await open();
      return store;
    },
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

async function addCards(
  store: KarteiStore,
  deck: Deck,
  fronts: readonly string[],
): Promise<Card[]> {
  const out: Card[] = [];
  for (const front of fronts) {
    const { cards } = await store.notes.create(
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
    out.push(cards[0] as Card);
  }
  return out;
}

async function makeDeck(
  store: KarteiStore,
  fronts: readonly string[],
  overrides: PartialPresetSettings = {},
): Promise<{ deck: Deck; cards: Card[] }> {
  const deck = await store.decks.create({
    parentId: null,
    name: 'Deck',
    overrides: { ...baseSettings, ...overrides },
  });
  return { deck, cards: await addCards(store, deck, fronts) };
}

/** Deterministic random numbers. */
const seq =
  (...values: number[]) =>
  () => {
    const v = values.shift();
    return v ?? 0.5;
  };

function controller(env: Env, root: Id, extra: { random?: () => number; logger?: Logger } = {}) {
  return createSessionController({
    store: env.store,
    rootDeckId: root,
    clock: env.clock,
    ...extra,
  });
}

function frontOf(state: ControllerState): string {
  if (state.status !== 'active') throw new Error(`not active: ${state.status}`);
  return String(state.entry.note.fields['front']);
}

/** Reveals, advances the clock and rates the current card; stops at a round break. */
async function rateRaw(env: Env, c: SessionController, value: number): Promise<void> {
  env.setNow(env.now() + 1000);
  c.reveal();
  await c.rate(value);
}

/** Like `rateRaw`, but confirms the break before a failure round (ADR 0013), as the scenarios expect. */
async function rateNow(env: Env, c: SessionController, value: number): Promise<void> {
  await rateRaw(env, c, value);
  if (c.getState().status === 'roundBreak') await c.continueRound();
}

/** Rates the shown cards with the given values (1 = failed with `binary`), returns the fronts. */
async function play(env: Env, c: SessionController, values: readonly number[]): Promise<string[]> {
  const seen: string[] = [];
  for (const v of values) {
    seen.push(frontOf(c.getState()));
    await rateNow(env, c, v);
  }
  return seen;
}

/** Rates everything with `ok` until finished, returns the fronts in order. */
async function drain(env: Env, c: SessionController, ok = 2): Promise<string[]> {
  const seen: string[] = [];
  while (c.getState().status === 'active') {
    seen.push(frontOf(c.getState()));
    await rateNow(env, c, ok);
  }
  return seen;
}

async function logsOf(store: KarteiStore, cards: readonly Card[]): Promise<ReviewLog[]> {
  const all = await Promise.all(cards.map((c) => store.reviews.listByCard(c.id)));
  return all.flat().sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
}

describe.each<EnvKind>(['memory', 'dexie'])('acceptance scenarios (%s store)', (kind) => {
  it('scenario 1: A..E, then the failed B and D, D again, reopening gives A..E', async () => {
    const env = await makeEnv(kind);
    const { deck, cards } = await makeDeck(env.store, ['A', 'B', 'C', 'D', 'E'], {
      resumeInterrupted: false,
    });
    const c = controller(env, deck.id);
    await c.open();
    // B and D fail; D fails again in the failure round
    const seen = await play(env, c, [2, 1, 2, 1, 2, 2, 1, 2]);
    expect(seen).toEqual(['A', 'B', 'C', 'D', 'E', 'B', 'D', 'D']);
    expect(c.getState()).toMatchObject({ status: 'finished', rated: 5, failed: 2 });
    const logs = await logsOf(env.store, cards);
    expect(logs.map((l) => l.mode)).toEqual([
      ...Array<string>(5).fill('offSchedule'),
      ...Array<string>(3).fill('retryRound'),
    ]);
    c.dispose();
  });

  it('scenario 1: closing mid-run (after C, or in the failure round) and reopening gives A..E', async () => {
    const env = await makeEnv(kind);
    const { deck } = await makeDeck(env.store, ['A', 'B', 'C', 'D', 'E'], {
      resumeInterrupted: false,
    });
    const afterC = controller(env, deck.id);
    await afterC.open();
    await play(env, afterC, [2, 1, 2]);
    afterC.dispose();
    const first = controller(env, deck.id);
    await first.open();
    expect(first.getState().status).toBe('active');
    expect(frontOf(first.getState())).toBe('A');
    // B and D failed in the first pass, B ok, D failed again: D is shown a third time
    const seen = await play(env, first, [2, 1, 2, 1, 2, 2, 1]);
    expect(seen).toEqual(['A', 'B', 'C', 'D', 'E', 'B', 'D']);
    expect(frontOf(first.getState())).toBe('D');
    first.dispose(); // closed in the middle of the failure round
    const again = controller(env, deck.id);
    await again.open();
    expect(again.getState().status).toBe('active');
    expect(await drain(env, again)).toEqual(['A', 'B', 'C', 'D', 'E']);
  });

  it('scenario 1: the maximum number of failure rounds ends the repetition', async () => {
    const env = await makeEnv(kind);
    const { deck } = await makeDeck(env.store, ['A', 'B', 'C', 'D', 'E'], {
      maxRetryRounds: 1,
    });
    const c = controller(env, deck.id);
    await c.open();
    const seen = await play(env, c, [2, 1, 2, 1, 2, 2, 1]);
    expect(seen).toEqual(['A', 'B', 'C', 'D', 'E', 'B', 'D']);
    expect(c.getState().status).toBe('finished');
  });

  it('scenario 2: random order differs per opening, failures come after N cards or at the end', async () => {
    const env = await makeEnv(kind);
    const { deck } = await makeDeck(env.store, ['A', 'B', 'C', 'D', 'E'], {
      order: 'random',
      resumeInterrupted: false,
      failedHandling: 'afterNCards',
      failedAfterN: 2,
    });
    const first = controller(env, deck.id, { random: seq(0.11) });
    await first.open();
    const orderA = await play(env, first, [1, 2, 2, 2, 2, 2]); // first card fails once
    const second = controller(env, deck.id, { random: seq(0.87) });
    await second.open();
    const orderB: string[] = [];
    while (second.getState().status === 'active') {
      orderB.push(frontOf(second.getState()));
      await rateNow(env, second, 2);
    }
    const firstPass = [...new Set(orderA)];
    expect(firstPass).not.toEqual(orderB);
    expect([...firstPass].sort()).toEqual(['A', 'B', 'C', 'D', 'E']);
    // the failed first card is repeated after two other cards
    expect(orderA[3]).toBe(orderA[0]);
    expect(orderA).toHaveLength(6);

    const { deck: end } = await makeDeck(env.store, ['A', 'B', 'C', 'D', 'E'], {
      order: 'random',
      resumeInterrupted: false,
    });
    const third = controller(env, end.id, { random: seq(0.42) });
    await third.open();
    const run = await play(env, third, [1, 2, 2, 2, 2, 2]);
    expect(run[5]).toBe(run[0]); // endOfRun: the failure returns at the end
    expect(run).toHaveLength(6);
  });

  it('scenario 3: parent deck with sub-decks, sequential and mixed', async () => {
    const env = await makeEnv(kind);
    const parent = await env.store.decks.create({
      parentId: null,
      name: 'Kardio',
      overrides: { ...baseSettings, resumeInterrupted: false },
    });
    const herz = await env.store.decks.create({ parentId: parent.id, name: 'Herz' });
    const kreislauf = await env.store.decks.create({ parentId: parent.id, name: 'Kreislauf' });
    await addCards(env.store, parent, ['K1']);
    await addCards(env.store, herz, ['H1', 'H2']);
    await addCards(env.store, kreislauf, ['L1', 'L2']);

    const sequential = controller(env, parent.id);
    await sequential.open();
    expect(await drain(env, sequential)).toEqual(['K1', 'H1', 'H2', 'L1', 'L2']);

    await env.store.decks.update(parent.id, {
      overrides: { ...baseSettings, resumeInterrupted: false, subdeckMode: 'mixed' },
    });
    const mixed = controller(env, parent.id);
    await mixed.open();
    expect(await drain(env, mixed)).toEqual(['K1', 'H1', 'L1', 'H2', 'L2']);
  });

  it('option selection replaces the configured selection for new plans only', async () => {
    const env = await makeEnv(kind);
    const { deck } = await makeDeck(env.store, ['A', 'B'], { resumeInterrupted: false });
    await env.store.decks.update(deck.id, {
      overrides: { ...baseSettings, resumeInterrupted: false, selection: 'mistakes' },
    });
    const preset = controller(env, deck.id);
    await preset.open();
    expect(preset.getState()).toMatchObject({ status: 'finished', rated: 0 });

    const quick = createSessionController({
      store: env.store,
      rootDeckId: deck.id,
      clock: env.clock,
      selection: 'all',
    });
    await quick.open();
    expect(frontOf(quick.getState())).toBe('A');
    expect(await env.store.decks.get(deck.id)).toMatchObject({
      overrides: { selection: 'mistakes' },
    });
  });

  it('scenario 4: interruption after C offers resuming at D with the failure list', async () => {
    const env = await makeEnv(kind);
    const { deck } = await makeDeck(env.store, ['A', 'B', 'C', 'D', 'E']);
    const c = controller(env, deck.id);
    await c.open();
    await play(env, c, [2, 1, 2]);
    c.dispose(); // no end

    const store = await env.reopen();
    const next = createSessionController({
      store,
      rootDeckId: deck.id,
      clock: env.clock,
    });
    await next.open();
    expect(next.getState()).toMatchObject({ status: 'resumeOffer', position: 4, total: 5 });
    await next.resume();
    const seen = await drain(env, next);
    // D, E, then the preserved failure B
    expect(seen).toEqual(['D', 'E', 'B']);
    const stored = await store.sessions.get(deck.id);
    expect(stored).toMatchObject({ status: 'finished', failedEver: [expect.any(String)] });
  });

  it('scenario 4: crash between log and snapshot still resumes at D', async () => {
    const env = await makeEnv(kind);
    const { deck } = await makeDeck(env.store, ['A', 'B', 'C', 'D', 'E']);
    let puts = 0;
    const real = env.store;
    // The snapshot write after the third rating "crashes": log is stored, snapshot is not.
    const faulty: KarteiStore = {
      ...real,
      sessions: {
        ...real.sessions,
        get: (id) => real.sessions.get(id),
        put: (rec) => {
          puts += 1;
          // 1 = start, 2..4 = ratings A, B, C
          if (puts === 4) return Promise.reject(new KarteiError('storage_unavailable', 'crash'));
          return real.sessions.put(rec);
        },
      },
    };
    const c = createSessionController({ store: faulty, rootDeckId: deck.id, clock: env.clock });
    await c.open();
    await play(env, c, [2, 1, 2]);
    expect(c.getState()).toMatchObject({ status: 'active', notice: 'snapshotFailed' });
    c.dispose();

    const store = await env.reopen();
    const next = createSessionController({ store, rootDeckId: deck.id, clock: env.clock });
    await next.open();
    expect(next.getState()).toMatchObject({ status: 'resumeOffer', position: 4 });
    await next.resume();
    expect(frontOf(next.getState())).toBe('D');
    expect(await drain(env, next)).toEqual(['D', 'E', 'B']);
  });

  it('scenario 4: cards deleted while interrupted drop out of the resumed session', async () => {
    const env = await makeEnv(kind);
    const { deck, cards } = await makeDeck(env.store, ['A', 'B', 'C', 'D', 'E']);
    const c = controller(env, deck.id);
    await c.open();
    await play(env, c, [2, 1, 2]);
    c.dispose();
    await env.store.notes.softDelete(cards[3]!.noteId); // D
    await env.store.notes.softDelete(cards[1]!.noteId); // B (failed)

    const next = controller(env, deck.id);
    await next.open();
    expect(next.getState()).toMatchObject({ status: 'resumeOffer', total: 3 });
    await next.resume();
    expect(await drain(env, next)).toEqual(['E']); // B is gone from the failure list too
  });

  it('scenario 4: restart ignores the interrupted session', async () => {
    const env = await makeEnv(kind);
    const { deck } = await makeDeck(env.store, ['A', 'B', 'C']);
    const c = controller(env, deck.id);
    await c.open();
    await play(env, c, [2, 2]);
    c.dispose();
    const next = controller(env, deck.id);
    await next.open();
    expect(next.getState().status).toBe('resumeOffer');
    await next.restart();
    expect(await drain(env, next)).toEqual(['A', 'B', 'C']);
  });

  it('scenario 4: an interrupted session counts for "only mistakes" (lastRun)', async () => {
    const env = await makeEnv(kind);
    const { deck } = await makeDeck(env.store, ['A', 'B', 'C', 'D', 'E']);
    const c = controller(env, deck.id);
    await c.open();
    await play(env, c, [2, 1, 2, 1]);
    c.dispose();
    await env.store.decks.update(deck.id, {
      overrides: { ...baseSettings, selection: 'mistakes', resumeInterrupted: false },
    });
    const m = controller(env, deck.id);
    await m.open();
    expect(m.getState().status).toBe('resumeOffer');
    await m.restart(); // "start anew" builds the plan from the interrupted run's failures
    expect(await drain(env, m)).toEqual(['B', 'D']);
  });

  it('scenario 4: opening and leaving a new session unrated keeps the previous failure list', async () => {
    const env = await makeEnv(kind);
    const { deck } = await makeDeck(env.store, ['A', 'B', 'C']);
    const c = controller(env, deck.id);
    await c.open();
    await play(env, c, [1, 2, 2, 2]); // A fails, finished
    c.dispose();
    const opened = controller(env, deck.id);
    await opened.open(); // nothing rated: no resume offer, new session
    opened.dispose();
    await env.store.decks.update(deck.id, {
      overrides: { ...baseSettings, selection: 'mistakes' },
    });
    const m = controller(env, deck.id);
    await m.open();
    expect(await drain(env, m)).toEqual(['A']);
  });

  it('scenario 5: off-schedule ratings without FSRS leave the state alone but are logged', async () => {
    const env = await makeEnv(kind);
    const { deck, cards } = await makeDeck(env.store, ['A', 'B', 'C'], {
      ratingScheme: 'four',
      offScheduleRunsAffectFsrs: false,
    });
    const before = await Promise.all(cards.map((card) => env.store.cards.get(card.id)));
    const c = controller(env, deck.id);
    await c.open();
    const state = c.getState();
    expect(state.status === 'active' && state.buttons.map((b) => b.preview)).toEqual([
      null,
      null,
      null,
      null,
    ]);
    await play(env, c, [1, 3, 3, 3]); // A fails once, so it repeats in a failure round
    expect(c.getState().status).toBe('finished');
    const after = await Promise.all(cards.map((card) => env.store.cards.get(card.id)));
    expect(after.map((x) => x?.schedule)).toEqual(before.map((x) => x?.schedule));
    const logs = await logsOf(env.store, cards);
    expect(logs).toHaveLength(4);
    expect(logs.every((l) => !l.countedForFsrs && l.kind === 'review')).toBe(true);
    expect(logs.map((l) => l.mode)).toEqual([
      'offSchedule',
      'offSchedule',
      'offSchedule',
      'retryRound',
    ]);
    for (const card of cards) {
      expect(await recomputeSchedule(card.id, await env.store.reviews.listByCard(card.id))).toEqual(
        initialSchedule(),
      );
    }
  });

  it('scenario 5 (counterpart): with the setting on, ratings change the state', async () => {
    const env = await makeEnv(kind);
    const { deck, cards } = await makeDeck(env.store, ['A'], { ratingScheme: 'four' });
    const c = controller(env, deck.id);
    await c.open();
    const s = c.getState();
    expect(s.status === 'active' && s.buttons.every((b) => b.preview !== null)).toBe(true);
    await rateNow(env, c, 3);
    const stored = await env.store.cards.get(cards[0]!.id);
    expect(stored?.schedule).not.toEqual(initialSchedule());
    expect(stored?.schedule).toEqual(
      await recomputeSchedule(cards[0]!.id, await env.store.reviews.listByCard(cards[0]!.id)),
    );
  });
});

describe.each<EnvKind>(['memory', 'dexie'])('controller behaviour (%s store)', (kind) => {
  it('undo writes an undo log, recomputes the state and shows the card again', async () => {
    const env = await makeEnv(kind);
    const { deck, cards } = await makeDeck(env.store, ['A', 'B'], { ratingScheme: 'four' });
    const c = controller(env, deck.id);
    await c.open();
    await rateNow(env, c, 3);
    expect(frontOf(c.getState())).toBe('B');
    expect((c.getState() as { canUndo: boolean }).canUndo).toBe(true);
    env.setNow(env.now() + 1000);
    await c.undo();
    expect(frontOf(c.getState())).toBe('A');
    expect((c.getState() as { canUndo: boolean }).canUndo).toBe(false);
    const logs = await env.store.reviews.listByCard(cards[0]!.id);
    expect(logs.map((l) => l.kind).sort()).toEqual(['review', 'undo']);
    const undoLog = logs.find((l) => l.kind === 'undo')!;
    const review = logs.find((l) => l.kind === 'review')!;
    expect(undoLog).toMatchObject({ undoes: review.id, countedForFsrs: false });
    expect(effectiveLogs(logs)).toEqual([]);
    const card = await env.store.cards.get(cards[0]!.id);
    expect(card?.schedule).toEqual(await recomputeSchedule(cards[0]!.id, logs));
    expect(card?.schedule).toEqual(initialSchedule());
    // the withdrawn rating can be given again
    await rateNow(env, c, 4);
    expect(frontOf(c.getState())).toBe('B');
  });

  it('undo works on the finish screen and reactivates the session', async () => {
    const env = await makeEnv(kind);
    const { deck } = await makeDeck(env.store, ['A'], { ratingScheme: 'four' });
    const c = controller(env, deck.id);
    await c.open();
    await rateNow(env, c, 3);
    expect(c.getState()).toMatchObject({ status: 'finished', canUndo: true });
    await c.undo();
    expect(frontOf(c.getState())).toBe('A');
    expect((await env.store.sessions.get(deck.id))?.['status']).toBe('active');
  });

  it('a failed save loses no rating and retrySave sends the same single log', async () => {
    const env = await makeEnv(kind);
    const { deck, cards } = await makeDeck(env.store, ['A', 'B'], { ratingScheme: 'four' });
    const real = env.store;
    const attempts: ReviewLog[] = [];
    let failures = 1;
    const faulty: KarteiStore = {
      ...real,
      reviews: {
        ...real.reviews,
        record: (log, after, before) => {
          attempts.push(log);
          if (failures-- > 0) return Promise.reject(new KarteiError('storage_quota', 'full'));
          return real.reviews.record(log, after, before);
        },
      },
    };
    const c = createSessionController({ store: faulty, rootDeckId: deck.id, clock: env.clock });
    await c.open();
    await rateNow(env, c, 3);
    expect(c.getState()).toMatchObject({ status: 'active', saveError: 'storage_quota' });
    expect(frontOf(c.getState())).toBe('A');
    expect(await real.reviews.listByCard(cards[0]!.id)).toHaveLength(0);
    // a key press does not touch the pending log; only retrySave repeats it
    env.setNow(env.now() + 5000);
    await c.rate(1);
    expect(attempts).toHaveLength(1);
    await c.retrySave();
    expect(attempts).toHaveLength(2);
    expect(attempts[1]).toBe(attempts[0]); // same object: same id, same time, same rating
    expect(frontOf(c.getState())).toBe('B');
    const logs = await real.reviews.listByCard(cards[0]!.id);
    expect(logs).toHaveLength(1);
    expect(logs[0]).toMatchObject({ id: attempts[0]!.id, rating: 3 });

    // explicit retrySave path
    failures = 1;
    await rateNow(env, c, 3);
    expect(c.getState()).toMatchObject({ saveError: 'storage_quota' });
    await c.retrySave();
    expect(c.getState().status).toBe('finished');
    expect(await real.reviews.listByCard(cards[1]!.id)).toHaveLength(1);
  });

  it('stale: the log is kept, the state recomputed; a failing repair is repeated without a new log', async () => {
    const env = await makeEnv(kind);
    const { deck, cards } = await makeDeck(env.store, ['A', 'B'], { ratingScheme: 'four' });
    const real = env.store;
    const id = cards[0]!.id;
    let recordCalls = 0;
    let setFailures = 1;
    const faulty: KarteiStore = {
      ...real,
      reviews: {
        ...real.reviews,
        record: async (log, after, before) => {
          recordCalls += 1;
          // another tab changes the card between read and write
          await real.cards.setSchedule(id, { ...before, reps: before.reps + 7 });
          return real.reviews.record(log, after, before);
        },
      },
      cards: {
        ...real.cards,
        setSchedule: (cid, schedule) => {
          if (schedule.reps !== 8 && setFailures-- > 0) {
            return Promise.reject(new KarteiError('storage_unavailable', 'x'));
          }
          return real.cards.setSchedule(cid, schedule);
        },
      },
    };
    const c = createSessionController({ store: faulty, rootDeckId: deck.id, clock: env.clock });
    await c.open();
    await rateNow(env, c, 3);
    expect(c.getState()).toMatchObject({ saveError: 'storage_unavailable' });
    expect(await real.reviews.listByCard(id)).toHaveLength(1);
    await c.retrySave();
    expect(recordCalls).toBe(1);
    expect(frontOf(c.getState())).toBe('B');
    const logs = await real.reviews.listByCard(id);
    expect(logs).toHaveLength(1);
    expect((await real.cards.get(id))?.schedule).toEqual(await recomputeSchedule(id, logs));
  });

  it('a card deleted between two ratings gives a notice and the session continues', async () => {
    const env = await makeEnv(kind);
    const { deck, cards } = await makeDeck(env.store, ['A', 'B', 'C']);
    const c = controller(env, deck.id);
    await c.open();
    await env.store.notes.softDelete(cards[1]!.noteId);
    await rateNow(env, c, 2);
    expect(c.getState()).toMatchObject({
      status: 'active',
      notice: 'removedCard',
      progress: { done: 1, total: 2 },
    });
    expect(frontOf(c.getState())).toBe('C');
    expect(await drain(env, c)).toEqual(['C']);
  });

  it('a card deleted while its rating is saved gives gone: log kept, card removed', async () => {
    const env = await makeEnv(kind);
    const { deck, cards } = await makeDeck(env.store, ['A', 'B']);
    const real = env.store;
    const faulty: KarteiStore = {
      ...real,
      reviews: {
        ...real.reviews,
        record: async (log, after, before) => {
          await real.notes.softDelete(cards[0]!.noteId);
          return real.reviews.record(log, after, before);
        },
      },
    };
    const c = createSessionController({ store: faulty, rootDeckId: deck.id, clock: env.clock });
    await c.open();
    await rateNow(env, c, 2);
    expect(c.getState()).toMatchObject({ status: 'active', notice: 'removedCard' });
    expect(frontOf(c.getState())).toBe('B');
    expect(await real.reviews.listByCard(cards[0]!.id)).toHaveLength(1);
  });

  it('reports the round and open failures for the progress display', async () => {
    const env = await makeEnv(kind);
    const { deck } = await makeDeck(env.store, ['A', 'B', 'C']);
    const c = controller(env, deck.id);
    await c.open();
    await play(env, c, [1, 2, 1]);
    expect(c.getState()).toMatchObject({
      round: 1,
      openFailures: 2,
      progress: { done: 3, total: 3 },
    });
    await rateNow(env, c, 2);
    expect(c.getState()).toMatchObject({ round: 1, openFailures: 1 });
  });

  it('learning steps: waits, then tick releases the card', async () => {
    const env = await makeEnv(kind);
    const { deck } = await makeDeck(env.store, ['A'], {
      failedHandling: 'learningSteps',
      learningSteps: ['1m'],
    });
    const c = controller(env, deck.id);
    await c.open();
    await rateNow(env, c, 1);
    expect(c.getState().status).toBe('waiting');
    c.tick(); // too early: stays waiting
    await Promise.resolve();
    expect(c.getState().status).toBe('waiting');
    env.setNow(env.now() + 61_000);
    c.tick();
    await vi.waitFor(() => expect(c.getState().status).toBe('active'));
    expect(frontOf(c.getState())).toBe('A');
  });

  it('a tick during another operation is caught up, not lost', async () => {
    const env = await makeEnv(kind);
    const { deck } = await makeDeck(env.store, ['A'], {
      failedHandling: 'learningSteps',
      learningSteps: ['1m'],
    });
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let gated = false;
    const slow: KarteiStore = {
      ...env.store,
      reviews: {
        ...env.store.reviews,
        listByCard: async (id) => {
          if (!gated) return env.store.reviews.listByCard(id);
          await gate;
          return []; // undo target log "missing": the undo ends without a state change
        },
      },
    };
    const c = createSessionController({ store: slow, rootDeckId: deck.id, clock: env.clock });
    await c.open();
    await rateNow(env, c, 1);
    expect(c.getState().status).toBe('waiting');
    gated = true;
    const undoing = c.undo(); // busy until the gate opens; leaves the waiting state as it was
    env.setNow(env.now() + 61_000);
    c.tick(); // arrives while busy
    release();
    expect(await undoing).toBe(false);
    // No further tick: the caught-up one must release the card.
    await vi.waitFor(() => expect(c.getState().status).toBe('active'));
    expect(frontOf(c.getState())).toBe('A');
  });

  it('undo reports false when nothing was undone', async () => {
    const env = await makeEnv(kind);
    const { deck } = await makeDeck(env.store, ['A', 'B']);
    const c = controller(env, deck.id);
    await c.open();
    expect(await c.undo()).toBe(false);
    await rateNow(env, c, 2);
    expect(await c.undo()).toBe(true);
  });

  it('dispose stops writing the snapshot, but an ongoing rating is finished', async () => {
    const env = await makeEnv(kind);
    const { deck, cards } = await makeDeck(env.store, ['A', 'B']);
    let puts = 0;
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let gated = false;
    const watched: KarteiStore = {
      ...env.store,
      sessions: {
        ...env.store.sessions,
        put: (rec) => {
          puts += 1;
          return env.store.sessions.put(rec);
        },
      },
      reviews: {
        ...env.store.reviews,
        record: async (log, after, before) => {
          if (gated) await gate;
          return env.store.reviews.record(log, after, before);
        },
      },
    };
    const c = createSessionController({ store: watched, rootDeckId: deck.id, clock: env.clock });
    const opening = c.open();
    c.dispose();
    await opening.catch((e: unknown) => expect(e).toBeDefined());
    expect(puts).toBe(0);

    const d = createSessionController({ store: watched, rootDeckId: deck.id, clock: env.clock });
    await d.open();
    const before = puts;
    gated = true;
    d.reveal();
    const rating = d.rate(2);
    d.dispose();
    release();
    await rating;
    expect(await env.store.reviews.listByCard(cards[0]!.id)).toHaveLength(1);
    expect(puts).toBe(before + 1);
  });

  it('end() finishes the session and marks the snapshot', async () => {
    const env = await makeEnv(kind);
    const { deck } = await makeDeck(env.store, ['A', 'B']);
    const c = controller(env, deck.id);
    await c.open();
    await play(env, c, [1]);
    await c.end();
    expect(c.getState()).toMatchObject({ status: 'finished', rated: 1, failed: 1 });
    expect((await env.store.sessions.get(deck.id))?.['status']).toBe('finished');
  });

  it('logs through the injected logger without learning content', async () => {
    const env = await makeEnv(kind);
    const { deck } = await makeDeck(env.store, ['SecretFront'], { ratingScheme: 'four' });
    const lines: { msg: string; f?: unknown }[] = [];
    const rec = (msg: string, f?: unknown) => void lines.push({ msg, f });
    const logger: Logger = {
      debug: rec,
      info: rec,
      warn: rec,
      error: rec,
      child: () => logger,
    };
    const c = controller(env, deck.id, { logger });
    await c.open();
    await env.store.notes.softDelete((await env.store.notes.listByDecks([deck.id]))[0]!.id);
    await rateNow(env, c, 3);
    expect(lines.length).toBeGreaterThan(0);
    expect(JSON.stringify(lines)).not.toContain('SecretFront');
    for (const l of lines) {
      for (const v of Object.values((l.f ?? {}) as Fields)) {
        expect(['string', 'number', 'boolean', 'object']).toContain(typeof v);
      }
    }
  });

  it('subscribers are notified and dispose stops notifications', async () => {
    const env = await makeEnv(kind);
    const { deck } = await makeDeck(env.store, ['A', 'B']);
    const c = controller(env, deck.id);
    let n = 0;
    c.subscribe(() => {
      n += 1;
    });
    await c.open();
    expect(n).toBeGreaterThan(0);
    c.dispose();
    const seen = n;
    await rateNow(env, c, 2);
    expect(n).toBe(seen);
  });

  it('an unknown root deck ends in a non-retryable error state', async () => {
    const env = await makeEnv(kind);
    const c = controller(env, '00000000-0000-7000-8000-000000000000');
    await c.open();
    expect(c.getState()).toMatchObject({ status: 'error', code: 'not_found' });
  });
});

describe.each<EnvKind>(['memory', 'dexie'])('review fixes (%s store)', (kind) => {
  /** Store whose `record` fails with storage_quota while `failing.on` and logs every attempt. */
  function quotaStore(real: KarteiStore, only?: (l: ReviewLog) => boolean) {
    const failing = { on: true };
    const attempts: ReviewLog[] = [];
    const store: KarteiStore = {
      ...real,
      reviews: {
        ...real.reviews,
        record: (log, after, before) => {
          attempts.push(log);
          if (failing.on && (!only || only(log))) {
            return Promise.reject(new KarteiError('storage_quota', 'full'));
          }
          return real.reviews.record(log, after, before);
        },
      },
    };
    return { store, failing, attempts };
  }

  it('restart and open are refused while a rating is pending', async () => {
    const env = await makeEnv(kind);
    const { deck, cards } = await makeDeck(env.store, ['A', 'B']);
    const q = quotaStore(env.store);
    const c = createSessionController({ store: q.store, rootDeckId: deck.id, clock: env.clock });
    await c.open();
    const sessionId = (await env.store.sessions.get(deck.id))?.['id'];
    await rateNow(env, c, 2);
    expect(c.getState()).toMatchObject({ saveError: 'storage_quota' });
    await c.restart();
    await c.open();
    expect(c.getState()).toMatchObject({ status: 'active', saveError: 'storage_quota' });
    expect(frontOf(c.getState())).toBe('A');
    expect((await env.store.sessions.get(deck.id))?.['id']).toBe(sessionId);
    q.failing.on = false;
    await c.retrySave();
    expect(frontOf(c.getState())).toBe('B');
    expect(await env.store.reviews.listByCard(cards[0]!.id)).toHaveLength(1);
  });

  it('rate does nothing while a save is pending; only retrySave saves', async () => {
    const env = await makeEnv(kind);
    const { deck } = await makeDeck(env.store, ['A', 'B']);
    const q = quotaStore(env.store);
    const c = createSessionController({ store: q.store, rootDeckId: deck.id, clock: env.clock });
    await c.open();
    await rateNow(env, c, 2);
    q.failing.on = false;
    await c.rate(1);
    await c.rate(2);
    expect(q.attempts).toHaveLength(1);
    expect(c.getState()).toMatchObject({ status: 'active', saveError: 'storage_quota' });
    await c.retrySave();
    expect(q.attempts).toHaveLength(2);
    expect(q.attempts[1]).toBe(q.attempts[0]);
    expect(frontOf(c.getState())).toBe('B');
  });

  it('a failed undo save stays pending: no key press confirms it, no restart drops it', async () => {
    const env = await makeEnv(kind);
    const { deck, cards } = await makeDeck(env.store, ['A', 'B'], { ratingScheme: 'four' });
    const q = quotaStore(env.store, (l) => l.kind === 'undo');
    q.failing.on = false;
    const c = createSessionController({ store: q.store, rootDeckId: deck.id, clock: env.clock });
    await c.open();
    await rateNow(env, c, 3);
    q.failing.on = true;
    env.setNow(env.now() + 1000);
    await c.undo();
    expect(c.getState()).toMatchObject({ saveError: 'storage_quota', canUndo: false });
    expect(frontOf(c.getState())).toBe('B'); // the engine undo is not applied yet
    c.reveal();
    await c.rate(3);
    await c.restart();
    await c.undo();
    const undoAttempts = () => q.attempts.filter((l) => l.kind === 'undo');
    expect(undoAttempts()).toHaveLength(1);
    q.failing.on = false;
    await c.retrySave();
    expect(frontOf(c.getState())).toBe('A');
    const stored = (await env.store.reviews.listByCard(cards[0]!.id)).filter(
      (l) => l.kind === 'undo',
    );
    expect(stored).toHaveLength(1);
    expect(undoAttempts()).toHaveLength(2);
    expect(undoAttempts().every((l) => l.id === stored[0]!.id)).toBe(true);
  });

  it('undo of a rating that did not count leaves the card state alone', async () => {
    const env = await makeEnv(kind);
    const { deck, cards } = await makeDeck(env.store, ['A', 'B'], {
      ratingScheme: 'four',
      offScheduleRunsAffectFsrs: false,
    });
    const c = controller(env, deck.id);
    await c.open();
    await rateNow(env, c, 3);
    env.setNow(env.now() + 1000);
    await c.undo();
    expect(frontOf(c.getState())).toBe('A');
    const logs = await env.store.reviews.listByCard(cards[0]!.id);
    expect(logs.map((l) => l.kind).sort()).toEqual(['review', 'undo']);
    expect(effectiveLogs(logs)).toEqual([]);
    expect((await env.store.cards.get(cards[0]!.id))?.schedule).toEqual(initialSchedule());
  });

  it('undo with a changed card (stale) recomputes from the logs, one undo log', async () => {
    const env = await makeEnv(kind);
    const { deck, cards } = await makeDeck(env.store, ['A', 'B'], { ratingScheme: 'four' });
    const real = env.store;
    const id = cards[0]!.id;
    const faulty: KarteiStore = {
      ...real,
      reviews: {
        ...real.reviews,
        record: async (log, after, before) => {
          // another tab changes the card between the controller's read and the write
          if (log.kind === 'undo') await real.cards.setSchedule(id, { ...before, reps: 99 });
          return real.reviews.record(log, after, before);
        },
      },
    };
    const c = createSessionController({ store: faulty, rootDeckId: deck.id, clock: env.clock });
    await c.open();
    await rateNow(env, c, 3);
    env.setNow(env.now() + 1000);
    await c.undo();
    expect(frontOf(c.getState())).toBe('A');
    const logs = await real.reviews.listByCard(id);
    expect(logs.filter((l) => l.kind === 'undo')).toHaveLength(1);
    expect((await real.cards.get(id))?.schedule).toEqual(initialSchedule());
  });

  it('after undoing every rating the previous failure list is kept, new and resumed', async () => {
    const env = await makeEnv(kind);
    const { deck, cards } = await makeDeck(env.store, ['A', 'B', 'C']);
    const c = controller(env, deck.id);
    await c.open();
    await play(env, c, [1, 2, 2, 2]); // A fails, run finished
    c.dispose();
    const failedStored = async () => (await env.store.sessions.get(deck.id))?.['failedEver'];

    const n = controller(env, deck.id);
    await n.open();
    await rateNow(env, n, 2);
    expect(await failedStored()).toEqual([]); // rated: the list is this run's own
    env.setNow(env.now() + 1000);
    await n.undo();
    expect(await failedStored()).toEqual([cards[0]!.id]);
    // interrupted with one rating, resumed, then undone: same result
    await rateNow(env, n, 2);
    n.dispose();
    const r = controller(env, deck.id);
    await r.open();
    expect(r.getState().status).toBe('resumeOffer');
    await r.resume();
    env.setNow(env.now() + 1000);
    await r.undo();
    expect(await failedStored()).toEqual([cards[0]!.id]);
  });

  it('restart from the resume offer plans "only mistakes" from the restored list', async () => {
    const env = await makeEnv(kind);
    const { deck } = await makeDeck(env.store, ['A', 'B', 'C', 'D', 'E']);
    const real = env.store;
    let puts = 0;
    const faulty: KarteiStore = {
      ...real,
      sessions: {
        ...real.sessions,
        get: (id) => real.sessions.get(id),
        // start, A, B, C ok; the snapshot after D "crashes"
        put: (rec) =>
          ++puts === 5
            ? Promise.reject(new KarteiError('storage_unavailable', 'crash'))
            : real.sessions.put(rec),
      },
    };
    const c = createSessionController({ store: faulty, rootDeckId: deck.id, clock: env.clock });
    await c.open();
    await play(env, c, [2, 1, 2, 1]);
    c.dispose();
    expect((await real.sessions.get(deck.id))?.['failedEver']).toHaveLength(1); // stale
    await real.decks.update(deck.id, {
      overrides: { ...baseSettings, selection: 'mistakes' },
    });
    const m = controller(env, deck.id);
    await m.open();
    expect(m.getState().status).toBe('resumeOffer');
    await m.restart();
    expect(await drain(env, m)).toEqual(['B', 'D']);
  });

  it('scenario 5 with learned cards: schedule, due date and stability stay unchanged', async () => {
    const env = await makeEnv(kind);
    const { deck, cards } = await makeDeck(env.store, ['A', 'B', 'C'], {
      ratingScheme: 'four',
      resumeInterrupted: false,
    });
    const learn = controller(env, deck.id);
    await learn.open();
    await play(env, learn, [3, 3, 3]);
    learn.dispose();
    const learned = await Promise.all(cards.map((card) => env.store.cards.get(card.id)));
    expect(learned.every((x) => x!.schedule.stability > 0)).toBe(true);
    await env.store.decks.update(deck.id, {
      overrides: {
        ...baseSettings,
        ratingScheme: 'four',
        resumeInterrupted: false,
        offScheduleRunsAffectFsrs: false,
      },
    });
    env.setNow(env.now() + 3 * 86_400_000);
    const c = controller(env, deck.id);
    await c.open();
    await play(env, c, [1, 4, 2, 3]); // A fails once and repeats
    expect(c.getState().status).toBe('finished');
    const after = await Promise.all(cards.map((card) => env.store.cards.get(card.id)));
    expect(after.map((x) => x!.schedule)).toEqual(learned.map((x) => x!.schedule));
    for (const card of cards) {
      const logs = await env.store.reviews.listByCard(card.id);
      expect(logs.filter((l) => !l.countedForFsrs).length).toBeGreaterThan(0);
      expect((await env.store.cards.get(card.id))?.schedule).toEqual(
        await recomputeSchedule(card.id, logs),
      );
    }
  });

  it('scenario 3: sub-decks ordered by position, not by creation order', async () => {
    const env = await makeEnv(kind);
    const parent = await env.store.decks.create({
      parentId: null,
      name: 'Kardio',
      overrides: { ...baseSettings, resumeInterrupted: false },
    });
    const herz = await env.store.decks.create({ parentId: parent.id, name: 'Herz' });
    const kreislauf = await env.store.decks.create({ parentId: parent.id, name: 'Kreislauf' });
    await env.store.decks.move(kreislauf.id, parent.id, positionBetween(null, herz.position));
    await addCards(env.store, herz, ['H1', 'H2']);
    await addCards(env.store, kreislauf, ['L1', 'L2']);
    const seq1 = controller(env, parent.id);
    await seq1.open();
    expect(await drain(env, seq1)).toEqual(['L1', 'L2', 'H1', 'H2']);
    await env.store.decks.update(parent.id, {
      overrides: { ...baseSettings, resumeInterrupted: false, subdeckMode: 'mixed' },
    });
    const mixed = controller(env, parent.id);
    await mixed.open();
    expect(await drain(env, mixed)).toEqual(['L1', 'H1', 'L2', 'H2']);
  });
});

const MASKS = ['m1', 'm2', 'm3', 'm4', 'm5', 'm6'];
const DAY_MS = 86_400_000;

async function addOcclusion(store: KarteiStore, deck: Deck): Promise<Card> {
  const { cards } = await store.notes.create(
    {
      deckId: deck.id,
      type: 'image-occlusion',
      typeVersion: 1,
      fields: {
        image: 'media:00000000-0000-4000-8000-000000000001',
        masks: MASKS.map((id, i) => ({ id, x: i / 6, y: 0, w: 0.1, h: 0.1, answer: `Feld ${i}` })),
      },
      tags: [],
      tier: 'kern',
      sources: [],
    },
    [{ ordinal: 1, key: 'all' }],
  );
  return cards[0] as Card;
}

function previousOf(state: ControllerState): readonly string[] {
  if (state.status !== 'active') throw new Error(`not active: ${state.status}`);
  return state.entry.previousFailedSubItems;
}

async function rateWith(
  env: Env,
  c: SessionController,
  value: number,
  detail?: RateDetail,
): Promise<void> {
  env.setNow(env.now() + 1000);
  c.reveal();
  await c.rate(value, detail);
}

describe.each<EnvKind>(['memory', 'dexie'])('M3 sub-items, details, tiers (%s store)', (kind) => {
  async function occlusionEnv(extra: PartialPresetSettings = {}) {
    const env = await makeEnv(kind);
    const deck = await env.store.decks.create({
      parentId: null,
      name: 'IO',
      overrides: { ...baseSettings, selection: 'due', ratingScheme: 'four', ...extra },
    });
    const card = await addOcclusion(env.store, deck);
    return { env, deck, card };
  }

  it('scenario 6: marked sub-items reach the log and the next session, undo takes them back', async () => {
    const { env, deck, card } = await occlusionEnv({ resumeInterrupted: false });
    const first = controller(env, deck.id);
    await first.open();
    expect(previousOf(first.getState())).toEqual([]);
    await rateWith(env, first, 3, { failedSubItems: ['m1', 'm1'], response: { selected: ['a'] } });
    first.dispose();
    const logs = await env.store.reviews.listByCard(card.id);
    expect(logs).toHaveLength(1);
    expect(logs[0]).toMatchObject({
      failedSubItems: ['m1'],
      response: { selected: ['a'] },
      kind: 'review',
    });

    // next due day, database reopened
    env.setNow(env.now() + 3 * DAY_MS);
    await env.reopen();
    const second = controller(env, deck.id);
    await second.open();
    expect(previousOf(second.getState())).toEqual(['m1']);

    // a second rating marks other parts; undoing it brings the older marks back
    await rateWith(env, second, 3, { failedSubItems: ['m2', 'm3'] });
    const third = controller(env, deck.id);
    env.setNow(env.now() + 60 * DAY_MS);
    await third.open();
    expect(previousOf(third.getState())).toEqual(['m2', 'm3']);
    third.dispose();
    expect(await second.undo()).toBe(true);
    expect(previousOf(second.getState())).toEqual(['m1']);
    second.dispose();
  });

  it('scenario 6: after undo of the only rating the new session has no marks', async () => {
    const { env, deck, card } = await occlusionEnv({ resumeInterrupted: false });
    const first = controller(env, deck.id);
    await first.open();
    await rateWith(env, first, 3, { failedSubItems: ['m1'] });
    expect(await first.undo()).toBe(true);
    expect(previousOf(first.getState())).toEqual([]);
    first.dispose();
    const logs = await env.store.reviews.listByCard(card.id);
    expect(logs.map((l) => l.kind).sort()).toEqual(['review', 'undo']);
    env.setNow(env.now() + 3 * DAY_MS);
    await env.reopen();
    const next = controller(env, deck.id);
    await next.open();
    expect(previousOf(next.getState())).toEqual([]);
  });

  it('uses the last effective log regardless of countedForFsrs', async () => {
    const { env, deck, card } = await occlusionEnv({
      resumeInterrupted: false,
      selection: 'all',
      offScheduleRunsAffectFsrs: false,
    });
    const first = controller(env, deck.id);
    await first.open();
    await rateWith(env, first, 1, { failedSubItems: ['m4'] });
    first.dispose();
    const [stored] = await env.store.reviews.listByCard(card.id);
    expect(stored?.countedForFsrs).toBe(false);
    const next = controller(env, deck.id);
    await next.open();
    expect(previousOf(next.getState())).toEqual(['m4']);
  });

  it('empty marks are not stored; response alone is', async () => {
    const { env, deck, card } = await occlusionEnv({ resumeInterrupted: false });
    const c = controller(env, deck.id);
    await c.open();
    await rateWith(env, c, 3, { failedSubItems: [], response: { revealed: 6 } });
    const [l] = await env.store.reviews.listByCard(card.id);
    expect(l).not.toHaveProperty('failedSubItems');
    expect(l).toMatchObject({ response: { revealed: 6 } });
  });

  it('a failing log read gives an empty list and a warning, the session goes on', async () => {
    const { env, deck } = await occlusionEnv({ resumeInterrupted: false });
    const warnings: string[] = [];
    const logger: Logger = {
      debug: () => undefined,
      info: () => undefined,
      warn: (m) => void warnings.push(m),
      error: () => undefined,
      child: () => logger,
    };
    const real = env.store;
    const faulty: KarteiStore = {
      ...real,
      reviews: {
        ...real.reviews,
        listByCard: () => Promise.reject(new KarteiError('storage_unavailable', 'x')),
      },
    };
    const c = createSessionController({
      store: faulty,
      rootDeckId: deck.id,
      clock: env.clock,
      logger,
    });
    await c.open();
    expect(previousOf(c.getState())).toEqual([]);
    expect(warnings.length).toBeGreaterThan(0);
  });

  it('a failed save and retrySave keep failedSubItems and response in the same log', async () => {
    const { env, deck, card } = await occlusionEnv({ resumeInterrupted: false });
    const real = env.store;
    const attempts: ReviewLog[] = [];
    let failures = 1;
    const faulty: KarteiStore = {
      ...real,
      reviews: {
        ...real.reviews,
        record: (log, after, before) => {
          attempts.push(log);
          if (failures-- > 0) return Promise.reject(new KarteiError('storage_quota', 'full'));
          return real.reviews.record(log, after, before);
        },
      },
    };
    const c = createSessionController({ store: faulty, rootDeckId: deck.id, clock: env.clock });
    await c.open();
    await rateWith(env, c, 3, { failedSubItems: ['m2'], response: { n: 1 } });
    expect(c.getState()).toMatchObject({ saveError: 'storage_quota' });
    // a repeated key press with other details does not replace the pending log
    await rateWith(env, c, 1, { failedSubItems: ['m5'] });
    await c.retrySave();
    expect(attempts).toHaveLength(2);
    expect(attempts[1]).toBe(attempts[0]);
    const logs = await real.reviews.listByCard(card.id);
    expect(logs).toHaveLength(1);
    expect(logs[0]).toMatchObject({ failedSubItems: ['m2'], response: { n: 1 } });
  });

  it('two ratings and two undos in one session restore the marks step by step', async () => {
    const { env, deck, card } = await occlusionEnv({ resumeInterrupted: false, selection: 'all' });
    const c = controller(env, deck.id);
    await c.open();
    await rateWith(env, c, 3, { failedSubItems: ['m1'] });
    expect(await c.undo()).toBe(true);
    expect(previousOf(c.getState())).toEqual([]);
    await rateWith(env, c, 3, { failedSubItems: ['m2'] });
    expect(await c.undo()).toBe(true);
    expect(previousOf(c.getState())).toEqual([]);
    await rateWith(env, c, 3, { failedSubItems: ['m3'] });
    c.dispose();
    const next = controller(env, deck.id);
    await next.open();
    expect(previousOf(next.getState())).toEqual(['m3']);
    const kinds = (await env.store.reviews.listByCard(card.id)).map((l) => l.kind);
    expect(kinds.filter((k) => k === 'undo')).toHaveLength(2);
  });

  it('the last log is picked by (at, id) with ids compared case-insensitively', async () => {
    const { env, deck, card } = await occlusionEnv({ resumeInterrupted: false, selection: 'all' });
    const c = controller(env, deck.id);
    await c.open();
    await rateWith(env, c, 3, { failedSubItems: ['m1'] });
    c.dispose();
    const [first] = await env.store.reviews.listByCard(card.id);
    const at = new Date(env.now() + 1000).toISOString();
    const extra = (id: string, mark: string): ReviewLog => ({
      ...(first as ReviewLog),
      id,
      at,
      countedForFsrs: false,
      failedSubItems: [mark],
    });
    const state = (first as ReviewLog).fsrsAfter;
    // same instant: case-insensitively 'B...' is after 'a...', raw comparison says the opposite
    await env.store.reviews.record(
      extra('aaaaaaaa-0000-4000-8000-000000000001', 'lower'),
      state,
      state,
    );
    await env.store.reviews.record(
      extra('BBBBBBBB-0000-4000-8000-000000000001', 'upper'),
      state,
      state,
    );
    env.setNow(env.now() + 5000);
    const next = controller(env, deck.id);
    await next.open();
    expect(previousOf(next.getState())).toEqual(['upper']);
  });

  describe('showTier', () => {
    type TierList = ('kern' | 'vertiefung')[];

    async function tierEnv(rootTiers: TierList) {
      const env = await makeEnv(kind);
      const deck = await env.store.decks.create({
        parentId: null,
        name: 'T',
        overrides: { ...baseSettings, resumeInterrupted: false, showTier: rootTiers },
      });
      const mk = async (front: string, tier: 'kern' | 'vertiefung') => {
        const { cards } = await env.store.notes.create(
          {
            deckId: deck.id,
            type: 'basic',
            typeVersion: 1,
            fields: { front, back: 'x' },
            tags: [],
            tier,
            sources: [],
          },
          [{ ordinal: 1, key: 'fwd' }],
        );
        return cards[0] as Card;
      };
      const core = await mk('core', 'kern');
      const deep = await mk('deep', 'vertiefung');
      return { env, deck, core, deep };
    }

    async function planFor(
      env: Env,
      deck: Deck,
      selection: 'due' | 'all' | 'filter' | 'mistakes',
    ): Promise<string[]> {
      const ctx = await loadStudyContext(env.store, env.clock(), {
        rootDeckId: deck.id,
        mistakesDays: 7,
      });
      const settings = settingsOf(ctx).get(deck.id)!;
      const config = sessionConfigFrom({
        ...settings,
        selection,
        mistakesScope: 'days',
        mistakesDays: 7,
        filter: { tags: [] },
      });
      return selectCards(deck.id, ctx, config).map((c) => c.id);
    }

    it('tiers: kern leaves vertiefung notes out of due, all, filter, mistakes and deckCounts', async () => {
      const { env, deck, core, deep } = await tierEnv(['kern', 'vertiefung']);
      // a failed run of both cards, so that `mistakes` has content
      const run = controller(env, deck.id);
      await run.open();
      await play(env, run, [1, 1]);
      run.dispose();
      env.setNow(env.now() + DAY_MS); // learning steps are over: both cards are due
      for (const selection of ['due', 'all', 'filter', 'mistakes'] as const) {
        expect((await planFor(env, deck, selection)).sort()).toEqual([core.id, deep.id].sort());
      }
      expect(deckCounts(await loadStudyContext(env.store, env.clock())).get(deck.id)).toEqual({
        due: 2,
        new: 0,
      });

      await env.store.decks.update(deck.id, {
        overrides: { ...baseSettings, resumeInterrupted: false, showTier: ['kern'] },
      });
      for (const selection of ['due', 'all', 'filter', 'mistakes'] as const) {
        expect(await planFor(env, deck, selection)).toEqual([core.id]);
      }
      expect(deckCounts(await loadStudyContext(env.store, env.clock())).get(deck.id)).toEqual({
        due: 1,
        new: 0,
      });
      // the controller takes the tiers from the root deck
      const c = controller(env, deck.id);
      await c.open();
      expect(await drain(env, c)).toEqual(['core']);
    });

    it('deckCounts uses the showTier of the counted deck', async () => {
      const { env, deck } = await tierEnv(['kern']);
      const child = await env.store.decks.create({
        parentId: deck.id,
        name: 'Child',
        overrides: { showTier: ['kern', 'vertiefung'] },
      });
      await addCards(env.store, child, ['c1']);
      const counts = deckCounts(await loadStudyContext(env.store, env.clock()));
      expect(counts.get(child.id)).toEqual({ due: 0, new: 1 });
      expect(counts.get(deck.id)).toEqual({ due: 0, new: 2 });
    });

    it('a resumed session keeps the tiers it started with when showTier changed meanwhile', async () => {
      const { env, deck } = await tierEnv(['kern', 'vertiefung']);
      await env.store.decks.update(deck.id, {
        overrides: { ...baseSettings, showTier: ['kern', 'vertiefung'], resumeInterrupted: true },
      });
      const c = controller(env, deck.id);
      await c.open();
      await play(env, c, [2]);
      c.dispose();
      await env.store.decks.update(deck.id, {
        overrides: { ...baseSettings, showTier: ['kern'], resumeInterrupted: true },
      });
      const again = controller(env, deck.id);
      await again.open();
      expect(again.getState().status).toBe('resumeOffer');
      await again.resume();
      expect(await drain(env, again)).toEqual(['deep']);
    });

    it('a snapshot from before M3 (no tiers) is resumed with both tiers', async () => {
      const { env, deck } = await tierEnv(['kern', 'vertiefung']);
      await env.store.decks.update(deck.id, {
        overrides: { ...baseSettings, showTier: ['kern', 'vertiefung'], resumeInterrupted: true },
      });
      const c = controller(env, deck.id);
      await c.open();
      await play(env, c, [2]);
      c.dispose();
      const stored = (await env.store.sessions.get(deck.id)) as unknown as {
        config: Record<string, unknown>;
      } & Record<string, unknown>;
      expect(stored.config['tiers']).toEqual(['kern', 'vertiefung']);
      delete stored.config['tiers'];
      await env.store.sessions.put(stored as never);
      const again = controller(env, deck.id);
      await again.open();
      expect(again.getState().status).toBe('resumeOffer');
      await again.resume();
      expect(again.getState().status).toBe('active');
      expect(await drain(env, again)).toEqual(['deep']);
      const after = (await env.store.sessions.get(deck.id)) as unknown as {
        config: { tiers?: string[] };
      };
      expect(after.config.tiers).toEqual(['kern', 'vertiefung']);
    });
  });
});

describe('loadStudyContext under live (Dexie zone rule)', () => {
  it('re-emits after session and log writes with rootDeckId and mistakesDays', async () => {
    const env = await makeEnv('dexie');
    const { deck, cards } = await makeDeck(env.store, ['A', 'B']);
    const emissions: Awaited<ReturnType<typeof loadStudyContext>>[] = [];
    const sub = env.store
      .live(() =>
        loadStudyContext(env.store, env.clock(), { rootDeckId: deck.id, mistakesDays: 3 }),
      )
      .subscribe({ next: (v) => void emissions.push(v) });
    const waitFor = (pred: (c: (typeof emissions)[number]) => boolean) =>
      vi.waitFor(() => expect(emissions.some(pred)).toBe(true), { timeout: 3000, interval: 20 });
    try {
      await waitFor((c) => c.lastRunFailed === null && c.logsRecent.length === 0);
      await env.store.sessions.put({
        rootDeckId: deck.id,
        schemaVersion: 1,
        updatedAt: env.clock().toISOString(),
        failedEver: [cards[0]!.id],
      });
      await waitFor((c) => c.lastRunFailed?.[0] === cards[0]!.id);

      // a failed rating through the controller shows up in logsRecent
      const c = createSessionController({
        store: env.store,
        rootDeckId: deck.id,
        clock: env.clock,
      });
      await c.open();
      await rateNow(env, c, 1);
      await waitFor((x) => x.logsRecent.some((l) => l.rating === 1));
      expect(emissions.at(-1)?.mistakesDays).toBe(3);
    } finally {
      sub.unsubscribe();
    }
  });
});

describe.each<EnvKind>(['memory', 'dexie'])('ADR 0013 learning flow (%s store)', (kind) => {
  const dueSettings: PartialPresetSettings = {
    selection: 'due',
    order: 'fixed',
    resumeInterrupted: true,
  };
  const MIN = 60_000;

  it('scenario 1b: with selection due, passed new cards come back after their FSRS step', async () => {
    const env = await makeEnv(kind);
    const { deck, cards } = await makeDeck(env.store, ['A', 'B', 'C', 'D', 'E'], {
      ...dueSettings,
      resumeInterrupted: false,
    });
    const c = controller(env, deck.id);
    await c.open();
    // First pass: B and D fail, A, C and E are known.
    const first: string[] = [];
    for (const v of [2, 1, 2, 1, 2]) {
      first.push(frontOf(c.getState()));
      await rateRaw(env, c, v);
    }
    expect(first).toEqual(['A', 'B', 'C', 'D', 'E']);
    // Every card is in a learning step, so every card comes back: the failures first (B, D),
    // then the passed cards in order of appearance (A, C, E).
    const st = c.getState();
    expect(st).toMatchObject({ status: 'roundBreak', round: 1, count: 5 });
    if (st.status !== 'roundBreak') return;
    expect(st.openFailures).toBe(2);
    expect(st.openSteps).toBe(3);
    await c.continueRound();
    const rounds: Record<number, string[]> = {};
    for (;;) {
      const s = c.getState();
      if (s.status !== 'active') break;
      (rounds[s.round] ??= []).push(frontOf(s));
      await rateNow(env, c, 2);
    }
    expect(rounds[1]).toEqual(['B', 'D', 'A', 'C', 'E']);
    // In round 1 every card is rated "known" again: A, C and E leave their learning step, B and D
    // (which started with a failure) are one step behind and come back once more.
    expect(rounds[2]).toEqual(['B', 'D']);
    expect(rounds[3]).toBeUndefined();
    // Learn-ahead (20 minutes) means the 10-minute steps never made the session wait.
    expect(c.getState()).toMatchObject({ status: 'finished', failed: 2 });
    // Counted for FSRS: the logs of the passed card A are a chain of FSRS ratings.
    const logsA = await env.store.reviews.listByCard(cards[0]!.id);
    expect(logsA.length).toBeGreaterThanOrEqual(2);
    expect(logsA.every((l) => l.countedForFsrs)).toBe(true);
    expect(logsA.map((l) => l.mode)[0]).toBe('scheduled');
    expect(logsA.map((l) => l.mode)[1]).toBe('retryRound');
    c.dispose();
  });

  it('a step outside learnAhead shows the waiting screen; "show anyway" and time both release it', async () => {
    const env = await makeEnv(kind);
    const { deck } = await makeDeck(env.store, ['A'], { ...dueSettings, learnAhead: '1m' });
    const c = controller(env, deck.id);
    await c.open();
    await rateRaw(env, c, 2); // new card, Good: next step in 10 minutes
    expect(c.getState().status).toBe('roundBreak');
    await c.continueRound();
    const waiting = c.getState();
    expect(waiting.status).toBe('waiting');
    if (waiting.status !== 'waiting') return;
    expect(waiting.openSteps).toBe(1);
    expect(waiting.openFailures).toBe(0);
    await c.pull();
    expect(frontOf(c.getState())).toBe('A');
    // The same thing without "show anyway": the clock reaches the learn-ahead time.
    const env2 = await makeEnv(kind);
    const { deck: deck2 } = await makeDeck(env2.store, ['A'], { ...dueSettings, learnAhead: '1m' });
    const d = controller(env2, deck2.id);
    await d.open();
    await rateRaw(env2, d, 2);
    await d.continueRound();
    expect(d.getState().status).toBe('waiting');
    env2.setNow(env2.now() + 9 * MIN + 30_000);
    d.tick();
    await vi.waitFor(() => expect(d.getState().status).toBe('active'));
    c.dispose();
    d.dispose();
  });

  it('"done for today" on the break screen ends the session and keeps the failure list', async () => {
    const env = await makeEnv(kind);
    const { deck } = await makeDeck(env.store, ['A', 'B', 'C'], {
      selection: 'all',
      resumeInterrupted: false,
    });
    const c = controller(env, deck.id);
    await c.open();
    const d = c;
    for (const v of [1, 2, 1]) await rateRaw(env, d, v);
    expect(d.getState()).toMatchObject({ status: 'roundBreak', round: 1, count: 2 });
    await d.end();
    expect(d.getState()).toMatchObject({ status: 'finished', failed: 2 });
    d.dispose();
    const mistakes = createSessionController({
      store: env.store,
      rootDeckId: deck.id,
      clock: env.clock,
      selection: 'mistakes',
    });
    await mistakes.open();
    expect(await drain(env, mistakes)).toEqual(['A', 'C']);
  });

  it('after three failures of one card "done for today" takes it out and it stays in the list', async () => {
    const env = await makeEnv(kind);
    const { deck } = await makeDeck(env.store, ['A', 'B'], {
      selection: 'all',
      resumeInterrupted: false,
    });
    const c = controller(env, deck.id);
    await c.open();
    await play(env, c, [1, 2]); // A fails, B known; round 1 shows A again
    await play(env, c, [1]);
    expect(frontOf(c.getState())).toBe('A');
    expect(c.getState()).toMatchObject({ canDismiss: false, failuresOfCurrent: 2 });
    await play(env, c, [1]);
    const s = c.getState();
    expect(s).toMatchObject({ status: 'active', canDismiss: true, failuresOfCurrent: 3 });
    await c.dismiss();
    expect(c.getState()).toMatchObject({ status: 'finished', failed: 1 });
    c.dispose();
  });

  it('scenario 4 with a waiting card: resuming 15 minutes later shows the card at once', async () => {
    const env = await makeEnv(kind);
    const { deck } = await makeDeck(env.store, ['A', 'B'], { ...dueSettings, learnAhead: '1m' });
    const c = controller(env, deck.id);
    await c.open();
    for (const v of [2, 2]) await rateRaw(env, c, v); // both in a 10-minute step
    expect(c.getState().status).toBe('roundBreak');
    await c.continueRound();
    expect(c.getState().status).toBe('waiting');
    c.dispose();
    env.setNow(env.now() + 15 * MIN);
    const again = controller(env, deck.id);
    await again.open();
    expect(again.getState().status).toBe('resumeOffer');
    await again.resume();
    expect(again.getState().status).toBe('active');
    expect(frontOf(again.getState())).toBe('A');
    again.dispose();
  });

  it('a rating shortly after midnight belongs to the previous study day; the zone is stored', async () => {
    const env = await makeEnv(kind);
    await env.store.settings.updateUser({ timezone: 'Europe/Berlin', dayStartHour: 4 });
    // 22:30 UTC = 00:30 in Berlin (summer time): still the study day of June 15.
    env.setNow(Date.parse('2030-06-15T22:30:00.000Z'));
    const { deck, cards } = await makeDeck(env.store, ['A'], { ...dueSettings });
    const c = controller(env, deck.id);
    await c.open();
    await rateNow(env, c, 2);
    const logs = await env.store.reviews.listByCard(cards[0]!.id);
    expect(logs[0]!.scheduler).toMatchObject({
      adapter: 2,
      timezone: 'Europe/Berlin',
      dayStartHour: 4,
    });
    const stored = await env.store.sessions.get(deck.id);
    expect(stored).toMatchObject({ studyDay: '2030-06-15', timezone: 'Europe/Berlin' });
    c.dispose();
  });

  it('scenario 5 counterpart: without a value off-schedule runs count for FSRS (new default)', async () => {
    const env = await makeEnv(kind);
    const { deck, cards } = await makeDeck(env.store, ['A'], {
      ratingScheme: 'four',
      offScheduleRunsAffectFsrs: undefined,
    });
    const c = controller(env, deck.id);
    await c.open();
    await rateNow(env, c, 3);
    const logs = await env.store.reviews.listByCard(cards[0]!.id);
    expect(logs.every((l) => l.countedForFsrs)).toBe(true);
    c.dispose();
  });
});
