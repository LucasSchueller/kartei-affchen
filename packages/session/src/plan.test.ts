import {
  DEFAULT_SETTINGS,
  type Card,
  type Deck,
  type Id,
  type KarteiStore,
  type SessionFilter,
  type ReviewLog,
} from '@kartei/core';
import { createMemoryStore } from '@kartei/core/testing';
import { snapshotFromSettings } from '@kartei/scheduler';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  buildQueue,
  buildSessionPlan,
  deckCounts,
  deckOverview,
  loadStudyContext,
  orderCards,
  selectCards,
  sessionConfigFrom,
  settingsOf,
  type SessionConfig,
  type StudyContext,
} from './index.js';

const NOW = new Date('2030-06-15T10:00:00.000Z');
let store: KarteiStore;
beforeEach(() => {
  store = createMemoryStore(() => NOW);
});

async function addNote(
  deck: Deck,
  front: string,
  o: { reverse?: boolean; tags?: string[]; tier?: 'kern' | 'vertiefung'; type?: string } = {},
): Promise<{ noteId: Id; cards: Card[] }> {
  const { note, cards } = await store.notes.create(
    {
      deckId: deck.id,
      type: o.type ?? 'basic',
      typeVersion: 1,
      fields: { front, back: 'x', reverse: o.reverse ?? false },
      tags: o.tags ?? [],
      tier: o.tier ?? 'kern',
      sources: [],
    },
    o.reverse
      ? [
          { ordinal: 1, key: 'fwd' },
          { ordinal: 2, key: 'rev' },
        ]
      : [{ ordinal: 1, key: 'fwd' }],
  );
  return { noteId: note.id, cards };
}
const addCard = async (deck: Deck, front: string, o = {}): Promise<Card> =>
  (await addNote(deck, front, o)).cards[0]!;

const mkDeck = (name: string, parent: Deck | null = null) =>
  store.decks.create({ parentId: parent?.id ?? null, name });

async function makeReview(card: Card, due: string, scheduledDays = 9): Promise<Card> {
  return store.cards.setSchedule(card.id, {
    ...card.schedule,
    state: 2,
    status: 'review',
    due,
    lastReview: '2030-06-01T10:00:00.000Z',
    scheduledDays,
    reps: 3,
  });
}

let logSeq = 0;
async function addLog(
  card: Card,
  at: string,
  rating: 1 | 2 | 3 | 4,
  extra: Partial<ReviewLog> = {},
): Promise<ReviewLog> {
  const cur = (await store.cards.get(card.id))!;
  const log: ReviewLog = {
    id: `00000000-0000-4000-8000-${String(++logSeq).padStart(12, '0')}`,
    cardId: card.id,
    at,
    rating,
    durationMs: 1000,
    mode: 'scheduled',
    countedForFsrs: true,
    kind: 'review',
    fsrsBefore: cur.schedule,
    fsrsAfter: cur.schedule,
    scheduler: snapshotFromSettings(DEFAULT_SETTINGS),
    deviceId: '00000000-0000-4000-8000-0000000000ff',
    ...extra,
  };
  await store.reviews.record(log, cur.schedule, cur.schedule);
  return log;
}

const ctxAt = (now = NOW, o = {}) => loadStudyContext(store, now, o);
const cfg = (over: Partial<SessionConfig> = {}): SessionConfig => ({
  ...sessionConfigFrom(DEFAULT_SETTINGS),
  ...over,
});
const ids = (cards: readonly Card[]) => cards.map((c) => c.id);

describe('buildQueue (selection due, moved from M1)', () => {
  it('orders learning, then reviews, then new cards by position', async () => {
    const deck = await mkDeck('A');
    const learning = await addCard(deck, 'l');
    const review = await addCard(deck, 'r');
    const fresh1 = await addCard(deck, 'n1');
    const fresh2 = await addCard(deck, 'n2');
    await store.cards.setSchedule(learning.id, {
      ...learning.schedule,
      state: 1,
      status: 'learning',
      due: '2030-06-15T09:59:00.000Z',
      lastReview: '2030-06-15T09:49:00.000Z',
      reps: 1,
    });
    await makeReview(review, '2030-06-10T10:00:00.000Z');
    const q = buildQueue(deck.id, await ctxAt());
    expect(ids(q.learning)).toEqual([learning.id]);
    expect(ids(q.review)).toEqual([review.id]);
    expect(ids(q.new)).toEqual([fresh1.id, fresh2.id]);
  });

  it('applies the daily limit for new cards across the subtree', async () => {
    const parent = await mkDeck('P');
    await store.decks.update(parent.id, { overrides: { newPerDay: 2 } });
    const child = await mkDeck('C', parent);
    for (let i = 0; i < 3; i++) await addCard(child, `c${i}`);
    await addCard(parent, 'p');
    const ctx = await ctxAt();
    expect(buildQueue(parent.id, ctx).new).toHaveLength(2);
    expect(buildQueue(child.id, ctx).new).toHaveLength(2);
    expect(deckCounts(ctx).get(parent.id)).toEqual({ due: 0, new: 2 });
  });

  it('applies the parent limit when studying the parent, not when studying the child', async () => {
    const parent = await mkDeck('P');
    await store.decks.update(parent.id, { overrides: { newPerDay: 2 } });
    const child = await mkDeck('C', parent);
    await store.decks.update(child.id, { overrides: { newPerDay: 10 } });
    for (let i = 0; i < 4; i++) await addCard(child, `c${i}`);
    const ctx = await ctxAt();
    expect(buildQueue(parent.id, ctx).new).toHaveLength(2);
    expect(buildQueue(child.id, ctx).new).toHaveLength(4);
  });

  it('subtracts what was answered today in the subtree from the limit', async () => {
    const parent = await mkDeck('P');
    await store.decks.update(parent.id, { overrides: { newPerDay: 3 } });
    const child = await mkDeck('C', parent);
    const done = await addCard(child, 'done');
    for (let i = 0; i < 4; i++) await addCard(child, `c${i}`);
    await addLog(done, '2030-06-15T08:00:00.000Z', 3);
    const ctx = await ctxAt();
    expect(buildQueue(parent.id, ctx).new).toHaveLength(2);
    // An undone answer does not count.
    await addLog(done, '2030-06-15T08:01:00.000Z', 3, {
      kind: 'undo',
      undoes: (await store.reviews.listByCard(done.id))[0]!.id,
      countedForFsrs: false,
    });
    expect(buildQueue(parent.id, await ctxAt()).new).toHaveLength(3);
  });

  it('limits reviews per subtree', async () => {
    const parent = await mkDeck('P');
    await store.decks.update(parent.id, { overrides: { reviewLimitPerDay: 2 } });
    const child = await mkDeck('C', parent);
    for (let i = 0; i < 3; i++)
      await makeReview(await addCard(child, `r${i}`), '2030-06-10T10:00:00.000Z');
    expect(buildQueue(parent.id, await ctxAt()).review).toHaveLength(2);
    expect(deckCounts(await ctxAt()).get(child.id)).toEqual({ due: 2, new: 0 });
  });

  it('decides due-ness of day-based cards by the study day (dayStartHour)', async () => {
    const deck = await mkDeck('A');
    await store.settings.updateUser({ timezone: 'UTC', dayStartHour: 4 });
    await makeReview(await addCard(deck, 'r'), '2030-06-15T05:00:00.000Z', 3);
    const before = await ctxAt(new Date('2030-06-15T03:00:00.000Z'));
    expect(buildQueue(deck.id, before).review).toHaveLength(0); // still study day 06-14
    const after = await ctxAt(new Date('2030-06-15T04:00:00.000Z'));
    expect(buildQueue(deck.id, after).review).toHaveLength(1); // study day 06-15 starts
  });

  it('skips suspended and buried cards', async () => {
    const deck = await mkDeck('A');
    const n = await addNote(deck, 'a', { reverse: true });
    await store.cards.update(n.cards[1]!.id, { suspended: true });
    expect(ids(buildQueue(deck.id, await ctxAt()).new)).toEqual([n.cards[0]!.id]);
    await store.cards.update(n.cards[0]!.id, { buriedUntil: '2030-06-16T00:00:00.000Z' });
    expect(buildQueue(deck.id, await ctxAt()).new).toHaveLength(0);
  });

  it('leaves out deleted notes and archived decks', async () => {
    const deck = await mkDeck('A');
    const sub = await mkDeck('S', deck);
    await addCard(deck, 'keep');
    const gone = await addNote(deck, 'gone');
    await addCard(sub, 'hidden');
    await store.notes.softDelete(gone.noteId);
    await store.decks.update(sub.id, { archived: true });
    const ctx = await ctxAt();
    expect(buildQueue(deck.id, ctx).new).toHaveLength(1);
    expect(deckCounts(ctx).get(deck.id)).toEqual({ due: 0, new: 1 });
    expect(deckCounts(ctx).get(sub.id)).toEqual({ due: 0, new: 0 });
  });
});

describe('deckCounts', () => {
  it('reads the context once and matches the per-deck queues', async () => {
    const root = await mkDeck('R');
    const a = await mkDeck('A', root);
    const b = await mkDeck('B', root);
    await makeReview(await addCard(a, 'r1'), '2030-06-10T10:00:00.000Z');
    await addCard(a, 'n1');
    await addCard(b, 'n2');
    await addCard(root, 'n3');
    const ctx = await ctxAt();
    const counts = deckCounts(ctx);
    for (const d of [root, a, b]) {
      const q = buildQueue(d.id, ctx);
      expect(counts.get(d.id)).toEqual({
        due: q.learning.length + q.review.length,
        new: q.new.length,
      });
    }
    expect(counts.get(root.id)).toEqual({ due: 1, new: 3 });
  });
});

describe('Abnahmeszenario 3: Reihenfolge mit Unterstapeln', () => {
  async function setup() {
    // Names and creation order deliberately differ from the position order.
    const root = await mkDeck('Kardio');
    const u2 = await mkDeck('A-U2', root);
    const u1 = await mkDeck('Z-U1', root);
    const k0 = await addCard(root, 'k0');
    const k3 = await addCard(u2, 'k3');
    const k1 = await addCard(u1, 'k1');
    const k2 = await addCard(u1, 'k2');
    return { root, u1, u2, k: [k0, k1, k2, k3] as const };
  }
  const plan = async (root: Deck, over: Partial<SessionConfig>, seed = 1) => {
    const ctx = await ctxAt();
    return buildSessionPlan(root.id, ctx, cfg({ selection: 'all', ...over }), seed);
  };

  it('fixed + sequential: own cards first, then sub-decks by position', async () => {
    const { root, k, u1, u2 } = await setup();
    // Positions: U2 was created first, so it comes first. Order follows position, not name.
    const p = await plan(root, { order: 'fixed', subdeckMode: 'sequential' });
    expect(p.cardIds).toEqual([k[0].id, k[3].id, k[1].id, k[2].id]);
    expect(p.deckOf[k[3].id]).toBe(u2.id);
    expect(p.deckOf[k[1].id]).toBe(u1.id);
  });

  it('fixed + sequential after moving U1 to the front gives k0,k1,k2,k3', async () => {
    const { root, k, u1 } = await setup();
    await store.decks.move(u1.id, root.id, '0'); // sorts before the existing position strings
    const p = await plan(root, { order: 'fixed', subdeckMode: 'sequential' });
    expect(p.cardIds).toEqual([k[0].id, k[1].id, k[2].id, k[3].id]);
  });

  it('fixed + mixed round robin gives k0,k1,k3,k2 with U1 first; interleaved is the same', async () => {
    const { root, k, u1 } = await setup();
    await store.decks.move(u1.id, root.id, '0');
    const mixed = await plan(root, { order: 'fixed', subdeckMode: 'mixed' });
    expect(mixed.cardIds).toEqual([k[0].id, k[1].id, k[3].id, k[2].id]);
    for (const subdeckMode of ['sequential', 'mixed'] as const) {
      const inter = await plan(root, { order: 'interleaved', subdeckMode });
      expect(inter.cardIds).toEqual(mixed.cardIds);
    }
  });
});

describe('order', () => {
  async function tree() {
    const root = await mkDeck('R');
    const a = await mkDeck('A', root);
    const b = await mkDeck('B', root);
    const cards: Card[] = [];
    for (const [d, n] of [
      [a, 8],
      [b, 8],
    ] as const)
      for (let i = 0; i < n; i++) cards.push(await addCard(d, `${d.name}${i}`));
    return { root, a, b, cards };
  }

  it('random: same seed same order, different seed different order', async () => {
    const { root } = await tree();
    const ctx = await ctxAt();
    const c = cfg({ selection: 'all', order: 'random' });
    const p1 = buildSessionPlan(root.id, ctx, c, 1);
    expect(buildSessionPlan(root.id, ctx, c, 1).cardIds).toEqual(p1.cardIds);
    expect(buildSessionPlan(root.id, ctx, c, 2).cardIds).not.toEqual(p1.cardIds);
    expect(new Set(p1.cardIds).size).toBe(16);
  });

  it('random + sequential only shuffles inside the groups', async () => {
    const { root, a, b } = await tree();
    const ctx = await ctxAt();
    const p = buildSessionPlan(
      root.id,
      ctx,
      cfg({ selection: 'all', order: 'random', subdeckMode: 'sequential' }),
      7,
    );
    expect(p.cardIds.slice(0, 8).every((id) => p.deckOf[id] === a.id)).toBe(true);
    expect(p.cardIds.slice(8).every((id) => p.deckOf[id] === b.id)).toBe(true);
    const mixed = buildSessionPlan(
      root.id,
      ctx,
      cfg({ selection: 'all', order: 'random', subdeckMode: 'mixed' }),
      7,
    );
    expect(mixed.cardIds.slice(0, 8).every((id) => mixed.deckOf[id] === a.id)).toBe(false);
  });

  it('due + mixed sorts learning, reviews and new cards jointly over all sub-decks', async () => {
    const root = await mkDeck('R');
    const a = await mkDeck('A', root);
    const b = await mkDeck('B', root);
    const newA = await addCard(a, 'newA');
    const revA = await addCard(a, 'revA');
    const revB1 = await addCard(b, 'revB1');
    const revB2 = await addCard(b, 'revB2');
    const learnB = await addCard(b, 'learnB');
    await makeReview(revA, '2030-06-12T10:00:00.000Z');
    await makeReview(revB1, '2030-06-10T10:00:00.000Z');
    await makeReview(revB2, '2030-06-14T10:00:00.000Z');
    await store.cards.setSchedule(learnB.id, {
      ...learnB.schedule,
      state: 1,
      status: 'learning',
      due: '2030-06-15T09:59:00.000Z',
      reps: 1,
    });
    const ctx = await ctxAt();
    const mixed = buildSessionPlan(root.id, ctx, cfg({ order: 'due', subdeckMode: 'mixed' }), 1);
    expect(mixed.cardIds).toEqual([learnB.id, revB1.id, revA.id, revB2.id, newA.id]);
    const seq = buildSessionPlan(root.id, ctx, cfg({ order: 'due', subdeckMode: 'sequential' }), 1);
    expect(seq.cardIds).toEqual([revA.id, newA.id, learnB.id, revB1.id, revB2.id]);
  });
});

describe('selection', () => {
  it('due respects limits; all ignores limits and due-ness', async () => {
    const deck = await mkDeck('A');
    await store.decks.update(deck.id, { overrides: { newPerDay: 1 } });
    await addCard(deck, 'n1');
    await addCard(deck, 'n2');
    await makeReview(await addCard(deck, 'later'), '2030-07-01T10:00:00.000Z');
    const ctx = await ctxAt();
    expect(selectCards(deck.id, ctx, cfg({ selection: 'due' }), undefined)).toHaveLength(1);
    expect(selectCards(deck.id, ctx, cfg({ selection: 'all' }), undefined)).toHaveLength(3);
  });

  it('mistakes with lastRun uses the stored failed cards, ignoring deleted ones', async () => {
    const deck = await mkDeck('A');
    const c1 = await addCard(deck, 'c1');
    const c2 = await addCard(deck, 'c2');
    const gone = await addNote(deck, 'gone');
    await addCard(deck, 'c3');
    await store.sessions.put({
      rootDeckId: deck.id,
      schemaVersion: 1,
      updatedAt: NOW.toISOString(),
      failedEver: [c2.id, c1.id, gone.cards[0]!.id],
    });
    await store.notes.softDelete(gone.noteId);
    const ctx = await ctxAt(NOW, { rootDeckId: deck.id });
    expect(ctx.lastRunFailed).toEqual([c2.id, c1.id, gone.cards[0]!.id]);
    const sel = selectCards(
      deck.id,
      ctx,
      cfg({ selection: 'mistakes', mistakesScope: 'lastRun' }),
      undefined,
    );
    expect(ids(sel).sort()).toEqual([c1.id, c2.id].sort());
    // Without a stored session nothing is selected.
    const other = await ctxAt(NOW, { rootDeckId: (await mkDeck('B')).id });
    expect(other.lastRunFailed).toBeNull();
    expect(selectCards(deck.id, other, cfg({ selection: 'mistakes' }), undefined)).toEqual([]);
  });

  it('mistakes with days counts effective failures in the window, also later mastered cards', async () => {
    const deck = await mkDeck('A');
    const failed = await addCard(deck, 'failed');
    const withdrawn = await addCard(deck, 'withdrawn');
    const old = await addCard(deck, 'old');
    const mastered = await addCard(deck, 'mastered');
    await addLog(failed, '2030-06-14T10:00:00.000Z', 1);
    const bad = await addLog(withdrawn, '2030-06-14T11:00:00.000Z', 1);
    await addLog(withdrawn, '2030-06-14T11:01:00.000Z', 1, {
      kind: 'undo',
      undoes: bad.id,
      countedForFsrs: false,
    });
    await addLog(old, '2030-06-01T10:00:00.000Z', 1);
    await addLog(mastered, '2030-06-13T10:00:00.000Z', 1);
    await addLog(mastered, '2030-06-14T10:00:00.000Z', 4);
    const c = cfg({ selection: 'mistakes', mistakesScope: 'days', mistakesDays: 7 });
    const ctx = await ctxAt(NOW, { rootDeckId: deck.id, mistakesDays: 7 });
    expect(ids(selectCards(deck.id, ctx, c, undefined)).sort()).toEqual(
      [failed.id, mastered.id].sort(),
    );
    // Window of one study day (today only): nothing from yesterday.
    const narrow = await ctxAt(NOW, { mistakesDays: 1 });
    expect(selectCards(deck.id, narrow, c, undefined)).toEqual([]);
  });

  it('filter by tags, tier and card type (AND between fields, OR inside)', async () => {
    const deck = await mkDeck('A');
    const a = await addCard(deck, 'a', { tags: ['herz'], tier: 'kern' });
    const b = await addCard(deck, 'b', { tags: ['lunge'], tier: 'vertiefung' });
    const c = await addCard(deck, 'c', {
      tags: ['herz', 'lunge'],
      tier: 'vertiefung',
      type: 'cloze',
    });
    const ctx = await ctxAt();
    const sel = (filter: SessionFilter) =>
      ids(selectCards(deck.id, ctx, cfg({ selection: 'filter' }), filter)).sort();
    expect(sel({ tags: ['herz'] })).toEqual([a.id, c.id].sort());
    expect(sel({ tags: ['herz', 'lunge'] })).toEqual([a.id, b.id, c.id].sort());
    expect(sel({ tiers: ['vertiefung'] })).toEqual([b.id, c.id].sort());
    expect(sel({ tags: ['herz'], tiers: ['vertiefung'] })).toEqual([c.id]);
    expect(sel({ cardTypes: ['cloze'] })).toEqual([c.id]);
    expect(sel({})).toHaveLength(3);
    // buildSessionPlan takes the filter from the config.
    const plan = buildSessionPlan(
      deck.id,
      ctx,
      cfg({ selection: 'filter', filter: { tags: ['lunge'] } }),
      1,
    );
    expect(plan.cardIds.slice().sort()).toEqual([b.id, c.id].sort());
  });

  it('never includes deleted notes, archived decks or suspended cards', async () => {
    const deck = await mkDeck('A');
    const sub = await mkDeck('S', deck);
    const keep = await addCard(deck, 'keep');
    const gone = await addNote(deck, 'gone');
    await addCard(sub, 'hidden');
    const sus = await addCard(deck, 'sus');
    await store.cards.update(sus.id, { suspended: true });
    await store.notes.softDelete(gone.noteId);
    await store.decks.update(sub.id, { archived: true });
    const ctx = await ctxAt();
    for (const selection of ['due', 'all'] as const)
      expect(ids(selectCards(deck.id, ctx, cfg({ selection }), undefined))).toEqual([keep.id]);
  });

  it('orderCards arranges an explicit selection', async () => {
    const deck = await mkDeck('A');
    const x = await addCard(deck, 'x');
    const y = await addCard(deck, 'y');
    const ctx = await ctxAt();
    const plan = orderCards(deck.id, [y, x], ctx, cfg({ selection: 'all' }), 5);
    expect(plan.cardIds).toEqual([x.id, y.id]);
    expect(plan.seed).toBe(5);
  });
});

describe('sessionConfigFrom fallbacks and mistakes window', () => {
  it('falls back to the default steps and warns if all learning steps are invalid', () => {
    const warnings: string[] = [];
    const c = sessionConfigFrom({ ...DEFAULT_SETTINGS, learningSteps: ['x', '0m'] }, (m) =>
      warnings.push(m),
    );
    expect(c.learningStepsMs).toEqual([60_000, 600_000]);
    expect(warnings).toHaveLength(1);
    sessionConfigFrom(DEFAULT_SETTINGS, (m) => warnings.push(m));
    expect(warnings).toHaveLength(1);
  });

  it("derives the window of scope 'days' from the config and throws if there is none", async () => {
    const deck = await mkDeck('A');
    const old = await addCard(deck, 'old');
    const recent = await addCard(deck, 'recent');
    await addLog(old, '2030-06-01T10:00:00.000Z', 1);
    await addLog(recent, '2030-06-14T10:00:00.000Z', 1);
    const ctx = await ctxAt(NOW, { mistakesDays: 30 });
    const c = cfg({ selection: 'mistakes', mistakesScope: 'days', mistakesDays: 7 });
    // The loader option overrides the config window.
    expect(ids(selectCards(deck.id, ctx, c, undefined)).sort()).toEqual([old.id, recent.id].sort());
    const fromConfig: StudyContext = { ...ctx };
    delete fromConfig.mistakesDays;
    expect(ids(selectCards(deck.id, fromConfig, c, undefined))).toEqual([recent.id]);
    const noDays = { ...c };
    delete noDays.mistakesDays;
    expect(() => selectCards(deck.id, fromConfig, noDays, undefined)).toThrow(/mistakesDays/);
  });
});

describe('sessionConfigFrom', () => {
  it('counts for FSRS if due, or if the preset says so', () => {
    // ADR 0013: the default is `true`; these cases state the opt-out explicitly.
    const s = { ...DEFAULT_SETTINGS, offScheduleRunsAffectFsrs: false };
    expect(sessionConfigFrom({ ...s, selection: 'due' }).countsForFsrs).toBe(true);
    expect(
      sessionConfigFrom({ ...s, selection: 'due', offScheduleRunsAffectFsrs: true }).countsForFsrs,
    ).toBe(true);
    expect(sessionConfigFrom({ ...s, selection: 'all' }).countsForFsrs).toBe(false);
    expect(
      sessionConfigFrom({ ...s, selection: 'all', offScheduleRunsAffectFsrs: true }).countsForFsrs,
    ).toBe(true);
    expect(sessionConfigFrom({ ...s, selection: 'mistakes' }).countsForFsrs).toBe(false);
  });

  it('converts learning steps and defaults', () => {
    const c = sessionConfigFrom({ ...DEFAULT_SETTINGS, learningSteps: ['30m', '2h', '1d'] });
    expect(c.learningStepsMs).toEqual([1_800_000, 7_200_000, 86_400_000]);
    expect(c.maxRetryRounds).toBeNull();
    expect(c.failedAfterN).toBe(10);
    expect(sessionConfigFrom({ ...DEFAULT_SETTINGS, maxRetryRounds: 0 }).maxRetryRounds).toBe(0);
  });

  it('counts off-schedule runs for FSRS by default (ADR 0013)', () => {
    expect(sessionConfigFrom({ ...DEFAULT_SETTINGS, selection: 'all' }).countsForFsrs).toBe(true);
  });

  it('orderDue replaces order and subdeckMode only for selection due', () => {
    const own = { order: 'fixed', subdeckMode: 'sequential' } as const;
    const base = { ...DEFAULT_SETTINGS, order: 'random', subdeckMode: 'sequential' } as const;
    const due = sessionConfigFrom({ ...base, selection: 'due' });
    expect([due.order, due.subdeckMode]).toEqual(['due', 'mixed']);
    const custom = sessionConfigFrom({ ...base, selection: 'due', orderDue: own });
    expect([custom.order, custom.subdeckMode]).toEqual(['fixed', 'sequential']);
    const all = sessionConfigFrom({ ...base, selection: 'all' });
    expect([all.order, all.subdeckMode]).toEqual(['random', 'sequential']);
  });

  it('sessionSteps fall back to learningSteps, learnAhead has a default (ADR 0013)', () => {
    const fallback = sessionConfigFrom({ ...DEFAULT_SETTINGS, learningSteps: ['5m'] });
    expect(fallback.sessionStepsMs).toEqual([300_000]);
    expect(fallback.learnAheadMs).toBe(1_200_000);
    const own = sessionConfigFrom({
      ...DEFAULT_SETTINGS,
      learningSteps: ['5m'],
      sessionSteps: ['2m', '20m'],
      learnAhead: '5m',
    });
    expect(own.sessionStepsMs).toEqual([120_000, 1_200_000]);
    expect(own.learnAheadMs).toBe(300_000);
  });

  it('warns about steps of 12 hours or longer, but keeps them', () => {
    const warn = vi.fn();
    const c = sessionConfigFrom({ ...DEFAULT_SETTINGS, learningSteps: ['1m', '1d'] }, warn);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(c.learningStepsMs).toEqual([60_000, 86_400_000]);
    const quiet = vi.fn();
    sessionConfigFrom({ ...DEFAULT_SETTINGS, learningSteps: ['1m', '11h'] }, quiet);
    expect(quiet).not.toHaveBeenCalled();
  });

  it('uses the resolved settings of a deck', async () => {
    const deck = await mkDeck('A');
    await store.decks.update(deck.id, { overrides: { selection: 'all', order: 'random' } });
    const ctx: StudyContext = await ctxAt();
    const c = sessionConfigFrom(settingsOf(ctx).get(deck.id)!);
    expect(c.selection).toBe('all');
    expect(c.order).toBe('random');
  });
});

describe('deckOverview', () => {
  it('counts everything, what the daily limit holds back and what a session really brings', async () => {
    const root = await store.decks.create({ parentId: null, name: 'A' });
    const child = await store.decks.create({ parentId: root.id, name: 'B' });
    await store.decks.update(root.id, { overrides: { newPerDay: 2 } });
    await store.decks.update(child.id, { overrides: { selection: 'all', newPerDay: 1 } });
    for (const front of ['1', '2']) await addCard(root, front);
    const cards = [];
    for (const front of ['3', '4', '5']) cards.push(await addCard(child, front));
    await store.cards.update(cards[0]!.id, { suspended: true });
    const ctx = await loadStudyContext(store, NOW);
    const overview = deckOverview(ctx);
    // The suspended card belongs to the deck but waits for nothing.
    expect(overview.get(root.id)).toEqual({ due: 0, new: 2, waiting: 2, total: 5 });
    expect(overview.get(child.id)).toEqual({ due: 0, new: 1, waiting: 1, total: 3, session: 2 });
    const config = sessionConfigFrom(settingsOf(ctx).get(child.id)!);
    expect(buildSessionPlan(child.id, ctx, config, 1).cardIds).toHaveLength(2);
  });
  it('leaves out archived sub-decks, and counts an archived deck without anything to study', async () => {
    const root = await mkDeck('A');
    const child = await mkDeck('B', root);
    await addCard(root, '1');
    await addCard(child, '2');
    await store.decks.update(child.id, { archived: true });
    const overview = deckOverview(await loadStudyContext(store, NOW));
    expect(overview.get(root.id)).toEqual({ due: 0, new: 1, waiting: 0, total: 1 });
    expect(overview.get(child.id)).toEqual({ due: 0, new: 0, waiting: 0, total: 1 });
  });
});
