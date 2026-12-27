import { describe, expect, it } from 'vitest';
import { formatHlc, parseHlc, type ChangeRecord } from '@kartei/sync-protocol';
import { cardIdFor, newId } from '../ids.js';
import type { BlobLike, KarteiStore } from '../repository.js';
import type { CardSchedule, Deck, ReviewLog } from '../schema/entities.js';
import type { SyncRepository } from '../sync-ledger.js';

const REMOTE_NODE = '0193f2c4-7a1b-7c3e-9d2a-5b6c7d8e9f01';
const T0 = '2026-01-01T00:00:00.000Z';
const SCHEDULE: CardSchedule = {
  due: '2000-01-01T00:00:00.000Z',
  lastReview: null,
  stability: 0,
  difficulty: 0,
  state: 0,
  status: 'new',
  reps: 0,
  lapses: 0,
  scheduledDays: 0,
  learningStep: 0,
};

/** Remote HLC far in the past (loses) or slightly in the future (wins, within the drift limit). */
const OLD = (): string => formatHlc({ ms: 1_000, counter: 0, node: REMOTE_NODE });
const NEWER = (): string => formatHlc({ ms: Date.now() + 60_000, counter: 0, node: REMOTE_NODE });

const note = (deckId: string) => ({
  deckId,
  type: 'basic',
  typeVersion: 1,
  fields: { front: 'f', back: 'b' },
  tags: [],
  tier: 'kern' as const,
  sources: [],
});

const logRec = (cardId: string, over: Partial<ReviewLog> = {}): ReviewLog => ({
  id: newId(),
  cardId,
  at: '2026-01-02T10:00:00.000Z',
  rating: 3,
  durationMs: 0,
  mode: 'scheduled',
  countedForFsrs: true,
  kind: 'review',
  fsrsBefore: SCHEDULE,
  fsrsAfter: SCHEDULE,
  scheduler: {
    model: 'FSRS-6',
    adapter: 1,
    desiredRetention: 0.9,
    learningSteps: [],
    relearningSteps: [],
    maximumInterval: 36500,
    enableFuzz: false,
    weightsId: null,
  },
  deviceId: newId(),
  ...over,
});

/** Stand-in for the scheduler's recompute (core must not depend on it): a pure function of logs. */
const recompute = (logs: readonly ReviewLog[]): CardSchedule => ({
  ...SCHEDULE,
  reps: logs.length,
  status: logs.length > 0 ? 'review' : 'new',
  lastReview:
    logs
      .map((l) => l.at)
      .sort()
      .pop() ?? null,
});

function remoteDeck(id: string, h: string, over: Record<string, unknown> = {}): ChangeRecord {
  const values: Record<string, unknown> = {
    parentId: null,
    name: 'Remote',
    position: 'a0',
    archived: false,
    presetId: null,
    createdAt: T0,
    updatedAt: T0,
    deletedAt: null,
    ...over,
  };
  return {
    t: 'decks',
    id,
    f: Object.fromEntries(Object.entries(values).map(([k, v]) => [k, { h, v }])),
  };
}

/** Sync part of the store contract (ADR 0017); runs for stores that opt in. */
export function describeSyncContract(
  getStore: () => KarteiStore,
  /** Writes a deck straight into the table, without stamping (what a pre-v4 image does). */
  writeUnstamped: (store: KarteiStore, deck: Deck) => Promise<void>,
  options: { learning?: boolean } = {},
): void {
  if (options.learning !== false) describeLearningSyncContract(getStore);
  describe('sync ledger', () => {
    const sync = (): SyncRepository => {
      const s = getStore().sync;
      if (!s) throw new Error('store has no sync repository');
      return s;
    };
    /** Takes everything pending (acknowledged) and returns it. */
    const drain = async () => {
      const p = await sync().pending(1000);
      await sync().ack(p.marks);
      return p;
    };
    const paths = (c: ChangeRecord | undefined): string[] =>
      Object.keys(c?.f ?? {})
        .filter((p) => p !== 'updatedAt')
        .sort();
    const find = (p: { changes: ChangeRecord[] }, t: string, id: string) =>
      p.changes.find((c) => c.t === t && c.id === id);

    it('stamps a created deck with all fields and clocks', async () => {
      const d = await getStore().decks.create({ parentId: null, name: 'A', extra: 1 } as never);
      const p = await drain();
      const c = find(p, 'decks', d.id)!;
      expect(paths(c)).toEqual(
        [
          'archived',
          'createdAt',
          'deletedAt',
          'extra',
          'id',
          'name',
          'parentId',
          'position',
          'presetId',
        ].sort(),
      );
      expect(c.f.name).toMatchObject({ v: 'A' });
      expect(c.f.extra).toMatchObject({ v: 1 });
      expect(await sync().outboxSize()).toBe(0);
    });

    it('an update enqueues only the changed paths', async () => {
      const d = await getStore().decks.create({ parentId: null, name: 'A' });
      await drain();
      await getStore().decks.update(d.id, { name: 'B' });
      const c = find(await sync().pending(10), 'decks', d.id)!;
      expect(paths(c)).toEqual(['name']);
      expect(c.f.name).toMatchObject({ v: 'B' });
      // an update without a real change enqueues nothing
      await drain();
      await getStore().decks.update(d.id, { name: 'B' });
      expect((await sync().pending(10)).changes).toEqual([]);
    });

    it('unions paths of repeated changes in one outbox row', async () => {
      const d = await getStore().decks.create({ parentId: null, name: 'A' });
      await drain();
      await getStore().decks.update(d.id, { name: 'B' });
      await getStore().decks.update(d.id, { archived: true });
      const p = await sync().pending(10);
      expect(p.changes).toHaveLength(1);
      expect(paths(p.changes[0])).toEqual(['archived', 'name']);
    });

    it('stamps notes per field and the cards created with them', async () => {
      const deck = await getStore().decks.create({ parentId: null, name: 'A' });
      const { note: n, cards } = await getStore().notes.create(note(deck.id), [
        { ordinal: 1, key: 'fwd' },
      ]);
      const p = await drain();
      expect(paths(find(p, 'notes', n.id))).toContain('fields/front');
      expect(paths(find(p, 'notes', n.id))).toContain('fields/back');
      const card = find(p, 'cards', cards[0]!.id)!;
      expect(paths(card)).toContain('noteId');
      expect(paths(card)).not.toContain('schedule');
      await getStore().notes.update(n.id, { fields: { front: 'f2', back: 'b' } }, [
        { ordinal: 1, key: 'fwd' },
      ]);
      const u = await sync().pending(10);
      expect(paths(find(u, 'notes', n.id))).toEqual(['fields/front']);
      expect(find(u, 'cards', cards[0]!.id)).toBeUndefined();
    });

    it('stamps deletion as the deletedAt field, including the cascade', async () => {
      const deck = await getStore().decks.create({ parentId: null, name: 'A' });
      const { note: n, cards } = await getStore().notes.create(note(deck.id), [
        { ordinal: 1, key: 'fwd' },
      ]);
      await drain();
      await getStore().decks.softDelete(deck.id);
      const p = await sync().pending(10);
      for (const [t, id] of [
        ['decks', deck.id],
        ['notes', n.id],
        ['cards', cards[0]!.id],
      ] as const) {
        const c = find(p, t, id)!;
        // a note also remembers its last edit, which the deletion overwrites (ADR 0032)
        expect(paths(c)).toEqual(
          t === 'notes' ? ['deletedAt', 'updatedBeforeDelete'] : ['deletedAt'],
        );
        expect(typeof c.f.deletedAt?.v).toBe('string');
      }
    });

    it('stamps presets, sources, media, settings and moves', async () => {
      const s = getStore();
      const a = await s.decks.create({ parentId: null, name: 'A' });
      const b = await s.decks.create({ parentId: null, name: 'B' });
      await drain();
      await s.decks.move(b.id, a.id, 'a5');
      expect(paths(find(await drain(), 'decks', b.id))).toEqual(['parentId', 'position']);
      const src = await s.sources.create({ short: 'S', title: 'S' });
      const mediaId = newId();
      await s.media.put(
        { id: mediaId, mime: 'image/png', hash: 'h1' },
        new (
          globalThis as unknown as { Blob: new (p: string[], o: { type: string }) => BlobLike }
        ).Blob(['x'], { type: 'image/png' }),
      );
      await s.settings.updateUser({ dayStartHour: 5 });
      const p = await drain();
      expect(find(p, 'sources', src.id)).toBeDefined();
      expect(paths(find(p, 'media', mediaId))).toContain('hash');
      const st = p.changes.find((c) => c.t === 'settings')!;
      expect(paths(st)).toEqual(['dayStartHour']);
    });

    it('card.schedule never reaches the outbox', async () => {
      const deck = await getStore().decks.create({ parentId: null, name: 'A' });
      const { cards } = await getStore().notes.create(note(deck.id), [{ ordinal: 1, key: 'fwd' }]);
      await drain();
      await getStore().cards.setSchedule(cards[0]!.id, { ...SCHEDULE, reps: 4 });
      expect(await sync().outboxSize()).toBe(0);
      const all = await sync().scanAll(null, 1000);
      for (const c of all.changes)
        expect(Object.keys(c.f).some((p) => p.startsWith('schedule'))).toBe(false);
    });

    it('reviews.record enqueues the log only, undo logs too', async () => {
      const deck = await getStore().decks.create({ parentId: null, name: 'A' });
      const { cards } = await getStore().notes.create(note(deck.id), [{ ordinal: 1, key: 'fwd' }]);
      await drain();
      const after = { ...SCHEDULE, reps: 1, status: 'review' as const };
      const l = logRec(cards[0]!.id);
      expect(await getStore().reviews.record(l, after, SCHEDULE)).toBe('ok');
      const undo = logRec(cards[0]!.id, { kind: 'undo', undoes: l.id });
      await getStore().reviews.record(undo, SCHEDULE, after);
      const p = await sync().pending(10);
      expect(p.changes).toEqual([]);
      expect(p.logs.map((x) => x.id).sort()).toEqual([l.id, undo.id].sort());
      // a retry of a known log enqueues nothing new
      await drain();
      await getStore().reviews.record(l, after, SCHEDULE);
      expect((await sync().pending(10)).logs).toEqual([]);
    });

    it('importWriter.commit stamps records, logs and settings', async () => {
      const s = getStore();
      const deck = await s.decks.create({ parentId: null, name: 'A' });
      const n = await s.notes.create(note(deck.id), [{ ordinal: 1, key: 'fwd' }]);
      await drain();
      const exported = await s.exportReader.pageNotes(null, 10);
      const cardsOf = await s.exportReader.listCardsByNotes([n.note.id]);
      const log = logRec(cardsOf[0]!.id);
      const settings = { ...(await s.settings.getUser()), dayStartHour: 7 };
      await s.importWriter.commit({
        notes: [{ ...exported[0]!, tags: ['x'] }],
        logs: [log],
        settings,
      });
      const p = await sync().pending(10);
      expect(paths(find(p, 'notes', n.note.id))).toEqual(['tags']);
      expect(p.logs.map((x) => x.id)).toEqual([log.id]);
      expect(paths(p.changes.find((c) => c.t === 'settings'))).toEqual(['dayStartHour']);
    });

    it('ack leaves rows whose revision moved on', async () => {
      const d = await getStore().decks.create({ parentId: null, name: 'A' });
      const first = await sync().pending(10);
      await getStore().decks.update(d.id, { name: 'B' });
      await sync().ack(first.marks);
      const rest = await sync().pending(10);
      expect(rest.changes).toHaveLength(1);
      expect(paths(rest.changes[0])).toContain('name');
      await sync().ack(rest.marks);
      expect(await sync().outboxSize()).toBe(0);
    });

    it('pending honours the limit and orders by age', async () => {
      const a = await getStore().decks.create({ parentId: null, name: 'A' });
      const b = await getStore().decks.create({ parentId: null, name: 'B' });
      const p = await sync().pending(1);
      expect(p.changes.map((c) => c.id)).toEqual([a.id]);
      await sync().ack(p.marks);
      expect((await sync().pending(1)).changes.map((c) => c.id)).toEqual([b.id]);
    });

    it('applyRemote creates records without outbox entries and is idempotent', async () => {
      const id = newId();
      const ch = remoteDeck(id, OLD(), {
        name: 'R',
        unknownField: { a: 1 },
        // consistent with the old remote clock (a newer updatedAt would look like a rollback edit)
        updatedAt: '1970-01-01T00:00:01.000Z',
      });
      const r1 = await sync().applyRemote([ch], [], []);
      expect(r1.quarantined).toBe(0);
      const d = (await getStore().decks.get(id)) as (Deck & { unknownField?: unknown }) | undefined;
      expect(d?.name).toBe('R');
      expect(d?.unknownField).toEqual({ a: 1 });
      expect(await sync().outboxSize()).toBe(0);
      await sync().applyRemote([ch], [], []);
      expect(await sync().outboxSize()).toBe(0);
      expect((await getStore().decks.list()).filter((x) => x.id === id)).toHaveLength(1);
      // the record is known with its remote clocks: a scan returns them unchanged
      const scan = await sync().scanAll(null, 100);
      expect(scan.changes.find((c) => c.id === id)?.f.name?.h).toBe(ch.f.name?.h);
    });

    it('a record newer than all its field clocks (rolled-back image) is repaired and queued', async () => {
      // clocks from 1970, updatedAt 2026: the shape a write without stamping leaves behind
      const id = newId();
      await sync().applyRemote(
        [remoteDeck(id, OLD(), { updatedAt: '1970-01-01T00:00:01.000Z' })],
        [],
        [],
      );
      const known = (await getStore().decks.get(id))!;
      await writeUnstamped(getStore(), { ...known, name: 'edited offline', updatedAt: T0 });
      expect(await sync().outboxSize()).toBe(0);
      // a scan already sends it with clocks that win over the old ones
      const scan = await sync().scanAll(null, 100);
      const scanned = find(scan, 'decks', id)!;
      expect(parseHlc(scanned.f.name!.h).ms).toBeGreaterThanOrEqual(Date.parse(T0));
      expect(scanned.f.name).toMatchObject({ v: 'edited offline' });

      expect(await sync().repairStaleClocks()).toBeGreaterThanOrEqual(1);
      const p = await sync().pending(100);
      const c = find(p, 'decks', id)!;
      expect(c.f.name).toMatchObject({ v: 'edited offline' });
      expect(parseHlc(c.f.name!.h).ms).toBeGreaterThan(parseHlc(OLD()).ms);
      // repaired once, then stable
      await sync().ack(p.marks);
      await sync().repairStaleClocks();
      expect(find(await sync().pending(100), 'decks', id)).toBeUndefined();
    });

    it('a remote record from a skewed device (10 s ahead) stays untouched after repairStaleClocks', async () => {
      // the writer's raw updatedAt is 10 s ahead of its offset-corrected HLC
      const id = newId();
      const now = Date.now();
      const h = formatHlc({ ms: now, counter: 0, node: REMOTE_NODE });
      const ahead = new Date(now + 10_000).toISOString();
      await sync().applyRemote([remoteDeck(id, h, { name: 'skewed', updatedAt: ahead })], [], []);
      await sync().ack((await sync().pending(100)).marks);
      await sync().repairStaleClocks();
      expect(find(await sync().pending(100), 'decks', id)).toBeUndefined();
      const scan = await sync().scanAll(null, 100);
      expect(find(scan, 'decks', id)?.f.name?.h).toBe(h);
    });

    it('repairStaleClocks queues a too big note completely, unless it is deleted', async () => {
      const d = await getStore().decks.create({ parentId: null, name: 'A' });
      const big = { ...note(d.id), fields: { Vorderseite: 'x'.repeat(1_100_000), Rückseite: 'r' } };
      const kept = (await getStore().notes.create(big, [])).note;
      const gone = (await getStore().notes.create(big, [])).note;
      await getStore().notes.softDelete(gone.id);
      // what version 0.4.0 did after the server refused them
      await sync().ack((await sync().pending(100)).marks);
      await sync().repairStaleClocks();
      expect(find(await sync().pending(100), 'notes', gone.id)).toBeUndefined();
      await getStore().notes.update(
        kept.id,
        { fields: { ...big.fields, Vorderseite: 'kurz' } },
        [],
      );
      const change = find(await sync().pending(100), 'notes', kept.id);
      const all = find(await sync().scanAll(null, 100), 'notes', kept.id);
      expect(change).toEqual(all);
    });

    it('repairStaleClocks leaves records stamped by the store alone', async () => {
      const d = await getStore().decks.create({ parentId: null, name: 'A' });
      await sync().ack((await sync().pending(100)).marks);
      await sync().repairStaleClocks();
      expect(find(await sync().pending(100), 'decks', d.id)).toBeUndefined();
    });

    describe('writes that move updatedAt without a synced path change', () => {
      const setup = async () => {
        const deck = await getStore().decks.create({ parentId: null, name: 'A' });
        const { cards } = await getStore().notes.create(note(deck.id), [
          { ordinal: 1, key: 'fwd' },
        ]);
        await drain();
        // default settings may not have a clock row yet; settle that first
        await sync().repairStaleClocks();
        await drain();
        return { deck, card: cards[0]! };
      };

      it('review then ack leaves no stale clocks', async () => {
        const { card } = await setup();
        const after = { ...SCHEDULE, reps: 1, status: 'review' as const };
        expect(await getStore().reviews.record(logRec(card.id), after, SCHEDULE)).toBe('ok');
        await drain();
        expect(await sync().repairStaleClocks()).toBe(0);
        expect(await sync().outboxSize()).toBe(0);
      });

      it('setSchedule leaves no stale clocks', async () => {
        const { card } = await setup();
        await getStore().cards.setSchedule(card.id, { ...SCHEDULE, reps: 4 });
        await drain();
        expect(await sync().repairStaleClocks()).toBe(0);
      });

      it('a patch that changes no value leaves no stale clocks', async () => {
        const { deck } = await setup();
        await getStore().decks.update(deck.id, { name: 'A' });
        await drain();
        expect(await sync().repairStaleClocks()).toBe(0);
      });

      it('a remote delete after a local review survives a restart (repair)', async () => {
        const { card } = await setup();
        const after = { ...SCHEDULE, reps: 1, status: 'review' as const };
        await getStore().reviews.record(logRec(card.id), after, SCHEDULE);
        await drain();
        const h = formatHlc({ ms: Date.now() + 60_000, counter: 0, node: REMOTE_NODE });
        await sync().applyRemote(
          [{ t: 'cards', id: card.id, f: { deletedAt: { h, v: T0 } } }],
          [],
          [],
        );
        await drain();
        expect(await sync().repairStaleClocks()).toBe(0);
        expect(find(await sync().pending(100), 'cards', card.id)).toBeUndefined();
        expect((await getStore().cards.get(card.id))?.deletedAt ?? T0).toBe(T0);
      });
    });

    it('ensureQueued creates a missing outbox row with all paths and keeps existing rows', async () => {
      const id = newId();
      await sync().applyRemote(
        [remoteDeck(id, OLD(), { updatedAt: '1970-01-01T00:00:01.000Z' })],
        [],
        [],
      );
      expect(await sync().outboxSize()).toBe(0);
      await sync().ensureQueued([{ t: 'decks', id }]);
      const p = await sync().pending(100);
      expect(paths(find(p, 'decks', id))).toContain('name');
      const rev = p.marks.find((m) => m.id === id)!.rev;
      await sync().ensureQueued([{ t: 'decks', id }]);
      expect((await sync().pending(100)).marks.find((m) => m.id === id)!.rev).toBe(rev);
      await sync().ensureQueued([
        { t: 'decks', id: newId() },
        { t: 'reviewLogs', id: newId() },
      ]);
      expect(await sync().outboxSize()).toBe(1);
    });

    it('merges per field: newer remote wins, older remote loses', async () => {
      const d = await getStore().decks.create({ parentId: null, name: 'Local' });
      await drain();
      await sync().applyRemote([remoteDeck(d.id, OLD(), { name: 'Old', position: 'z9' })], [], []);
      let cur = await getStore().decks.get(d.id);
      expect(cur?.name).toBe('Local');
      expect(await sync().outboxSize()).toBe(0);
      const h = NEWER();
      await sync().applyRemote([{ t: 'decks', id: d.id, f: { name: { h, v: 'Newer' } } }], [], []);
      cur = await getStore().decks.get(d.id);
      expect(cur?.name).toBe('Newer');
      expect(cur?.position).toBe(d.position);
      expect(await sync().outboxSize()).toBe(0);
      // the local clock moved past the remote one: the next local edit wins again
      await getStore().decks.update(d.id, { name: 'Again' });
      await sync().applyRemote([{ t: 'decks', id: d.id, f: { name: { h, v: 'Newer' } } }], [], []);
      expect((await getStore().decks.get(d.id))?.name).toBe('Again');
    });

    it('merges disjoint fields of the same note without loss', async () => {
      const deck = await getStore().decks.create({ parentId: null, name: 'A' });
      const { note: n } = await getStore().notes.create(note(deck.id), [
        { ordinal: 1, key: 'fwd' },
      ]);
      await drain();
      await getStore().notes.update(n.id, { tags: ['local'] }, [{ ordinal: 1, key: 'fwd' }]);
      await sync().applyRemote(
        [{ t: 'notes', id: n.id, f: { 'fields/front': { h: NEWER(), v: 'remote front' } } }],
        [],
        [],
      );
      const cur = await getStore().notes.get(n.id);
      expect(cur?.tags).toEqual(['local']);
      expect(cur?.fields).toEqual({ front: 'remote front', back: 'b' });
    });

    it('removes fields and map keys on del', async () => {
      const deck = await getStore().decks.create({ parentId: null, name: 'A', color: '#fff' });
      await drain();
      await sync().applyRemote(
        [{ t: 'decks', id: deck.id, f: { color: { h: NEWER(), del: true } } }],
        [],
        [],
      );
      expect('color' in ((await getStore().decks.get(deck.id)) ?? {})).toBe(false);
      // the removal is sent on, later, as del
      await getStore().decks.update(deck.id, { name: 'B' });
      expect(paths(find(await sync().pending(10), 'decks', deck.id))).toEqual(['name']);
    });

    it('applies the deleted flag by clock; other edits do not revive', async () => {
      const d = await getStore().decks.create({ parentId: null, name: 'A' });
      await drain();
      const h1 = NEWER();
      await sync().applyRemote(
        [{ t: 'decks', id: d.id, f: { deletedAt: { h: h1, v: T0 } } }],
        [],
        [],
      );
      expect(await getStore().decks.get(d.id)).toBeUndefined();
      // an older remote restore loses
      await sync().applyRemote(
        [{ t: 'decks', id: d.id, f: { deletedAt: { h: OLD(), v: null } } }],
        [],
        [],
      );
      expect(await getStore().decks.get(d.id)).toBeUndefined();
      // a newer restore wins
      const h2 = formatHlc({ ms: Date.now() + 120_000, counter: 0, node: REMOTE_NODE });
      await sync().applyRemote(
        [{ t: 'decks', id: d.id, f: { deletedAt: { h: h2, v: null } } }],
        [],
        [],
      );
      expect((await getStore().decks.get(d.id))?.deletedAt).toBeNull();
      expect(await sync().outboxSize()).toBe(0);
    });

    it('merges logs as a union by id, idempotently, and reports cards to recompute', async () => {
      const deck = await getStore().decks.create({ parentId: null, name: 'A' });
      const { cards } = await getStore().notes.create(note(deck.id), [{ ordinal: 1, key: 'fwd' }]);
      const cardId = cards[0]!.id;
      await drain();
      const local = logRec(cardId, { at: '2026-01-02T10:00:00.000Z' });
      await getStore().reviews.record(local, { ...SCHEDULE, reps: 1 }, SCHEDULE);
      await drain();
      const remote = logRec(cardId, { at: '2026-01-03T10:00:00.000Z' });
      const r1 = await sync().applyRemote([], [remote, local], []);
      expect(r1.cardsToRecompute).toEqual([cardId]);
      expect(r1.quarantined).toBe(0);
      const r2 = await sync().applyRemote([], [remote, local], []);
      expect(r2.cardsToRecompute).toEqual([]);
      const logs = await getStore().reviews.listByCard(cardId);
      expect(logs.map((l) => l.id).sort()).toEqual([local.id, remote.id].sort());
      expect(await sync().outboxSize()).toBe(0);
    });

    it('after remote logs the recomputed schedule equals the recompute of all logs', async () => {
      const deck = await getStore().decks.create({ parentId: null, name: 'A' });
      const { cards } = await getStore().notes.create(note(deck.id), [{ ordinal: 1, key: 'fwd' }]);
      const cardId = cards[0]!.id;
      await drain();
      await getStore().reviews.record(logRec(cardId), { ...SCHEDULE, reps: 1 }, SCHEDULE);
      await drain();
      const { cardsToRecompute } = await sync().applyRemote(
        [],
        [
          logRec(cardId, { at: '2026-01-04T10:00:00.000Z' }),
          logRec(cardId, { at: '2026-01-05T10:00:00.000Z' }),
        ],
        [],
      );
      expect(cardsToRecompute).toEqual([cardId]);
      for (const id of cardsToRecompute) {
        await getStore().cards.setSchedule(id, recompute(await getStore().reviews.listByCard(id)));
      }
      const card = await getStore().cards.get(cardId);
      expect(card?.schedule).toEqual(recompute(await getStore().reviews.listByCard(cardId)));
      expect(card?.schedule.reps).toBe(3);
      expect(await sync().outboxSize()).toBe(0);
    });

    it('a card arriving remotely gets a new schedule and is reported', async () => {
      const deck = await getStore().decks.create({ parentId: null, name: 'A' });
      const { note: n } = await getStore().notes.create(note(deck.id), []);
      const cid = cardIdFor(n.id, 'rev');
      const h = OLD();
      const values = {
        noteId: n.id,
        ordinal: 2,
        position: 'a1',
        suspended: false,
        createdAt: T0,
        updatedAt: T0,
        deletedAt: null,
        schedule: { ...SCHEDULE, reps: 99 },
      };
      const r = await sync().applyRemote(
        [
          {
            t: 'cards',
            id: cid,
            f: Object.fromEntries(Object.entries(values).map(([k, v]) => [k, { h, v }])),
          },
        ],
        [],
        [],
      );
      expect(r.cardsToRecompute).toEqual([cid]);
      const card = await getStore().cards.get(cid);
      expect(card?.schedule.reps).toBe(0);
    });

    it('quarantines invalid remote records and applies nothing of them', async () => {
      const id = newId();
      const bad: ChangeRecord = { t: 'decks', id, f: { name: { h: OLD(), v: 42 } } };
      const r = await sync().applyRemote([bad], [{ id: newId(), cardId: newId() }], []);
      expect(r.quarantined).toBe(2);
      expect(await getStore().decks.get(id)).toBeUndefined();
      expect(await sync().retryQuarantine()).toEqual({ applied: 0, cardsToRecompute: [] });
    });

    it('restamp gives the queued paths one fresh HLC from the corrected clock', async () => {
      const d = await getStore().decks.create({ parentId: null, name: 'A' });
      const before = await sync().pending(10);
      const old = before.changes[0]!.f.name!.h;
      await sync().setState({
        accountId: null,
        instanceId: null,
        cursor: 0,
        lastPushSeq: 0,
        clockOffsetMs: -2 * 86_400_000,
        lastSuccessAt: null,
        status: 'idle',
      });
      expect(await sync().restamp(before.marks)).toBe(1);
      const after = await sync().pending(10);
      const c = find(after, 'decks', d.id)!;
      const hs = new Set(Object.values(c.f).map((f) => f.h));
      expect(hs.size).toBe(1);
      const fresh = [...hs][0]!;
      expect(parseHlc(fresh).ms).toBeLessThan(parseHlc(old).ms - 86_400_000);
      expect(parseHlc(fresh).counter).toBe(0);
      expect(c.f.name).toMatchObject({ v: 'A' });
      // the row stays queued, with a new revision (a stale mark no longer acknowledges it)
      expect(after.marks[0]!.rev).toBe(before.marks[0]!.rev + 1);
      await sync().ack(before.marks);
      expect(await sync().outboxSize()).toBe(1);
      await sync().ack(after.marks);
      expect(await sync().outboxSize()).toBe(0);
    });

    it('restamp resets a last HLC that lies beyond the drift window, later stamps follow the corrected clock', async () => {
      await getStore().decks.create({ parentId: null, name: 'A' });
      const before = await sync().pending(10);
      const old = parseHlc(before.changes[0]!.f.name!.h).ms;
      await sync().setState({
        accountId: null,
        instanceId: null,
        cursor: 0,
        lastPushSeq: 0,
        clockOffsetMs: -2 * 86_400_000,
        lastSuccessAt: null,
        status: 'idle',
      });
      await sync().restamp(before.marks);
      const b = await getStore().decks.create({ parentId: null, name: 'B' });
      const after = await sync().pending(10);
      const c = find(after, 'decks', b.id)!;
      expect(parseHlc(c.f.name!.h).ms).toBeLessThan(old - 86_400_000);
    });

    it('restamp keeps a last HLC within the drift window (monotonic)', async () => {
      await getStore().decks.create({ parentId: null, name: 'A' });
      const before = await sync().pending(10);
      const old = parseHlc(before.changes[0]!.f.name!.h);
      await sync().setState({
        accountId: null,
        instanceId: null,
        cursor: 0,
        lastPushSeq: 0,
        clockOffsetMs: -3_600_000,
        lastSuccessAt: null,
        status: 'idle',
      });
      await sync().restamp(before.marks);
      const b = await getStore().decks.create({ parentId: null, name: 'B' });
      const c = find(await sync().pending(10), 'decks', b.id)!;
      expect(parseHlc(c.f.name!.h).ms).toBeGreaterThanOrEqual(old.ms);
    });

    it('outboxMarks lists the queued rows oldest first', async () => {
      const a = await getStore().decks.create({ parentId: null, name: 'A' });
      const b = await getStore().decks.create({ parentId: null, name: 'B' });
      const marks = await sync().outboxMarks();
      expect(marks.map((m) => m.id)).toEqual([a.id, b.id]);
      expect(marks).toEqual((await sync().pending(10)).marks);
    });

    it('remembers cards to recompute until cleared and drops vanished cards', async () => {
      const deck = await getStore().decks.create({ parentId: null, name: 'A' });
      const { cards } = await getStore().notes.create(note(deck.id), [{ ordinal: 1, key: 'f' }]);
      const gone = newId();
      await sync().queueRecompute([cards[0]!.id, gone, cards[0]!.id]);
      expect(await sync().recomputeQueue()).toEqual([cards[0]!.id]);
      await sync().clearRecompute([cards[0]!.id]);
      expect(await sync().recomputeQueue()).toEqual([]);
      await sync().queueRecompute([cards[0]!.id]);
      await sync().reset();
      expect(await sync().recomputeQueue()).toEqual([]);
    });

    it('retryQuarantine reports cards of items that now apply', async () => {
      const deck = await getStore().decks.create({ parentId: null, name: 'A' });
      const { cards } = await getStore().notes.create(note(deck.id), [{ ordinal: 1, key: 'f' }]);
      const log = logRec(cards[0]!.id);
      // a log whose shape is wrong is quarantined; retrying it unchanged keeps it out
      const r = await sync().applyRemote([], [{ ...log, rating: 'x' }], []);
      expect(r.quarantined).toBe(1);
      expect(await sync().retryQuarantine()).toEqual({ applied: 0, cardsToRecompute: [] });
    });

    it('purged records disappear', async () => {
      const d = await getStore().decks.create({ parentId: null, name: 'A' });
      await drain();
      await sync().applyRemote([], [], [{ t: 'decks', id: d.id }]);
      expect(await getStore().decks.get(d.id)).toBeUndefined();
      expect((await sync().scanAll(null, 100)).changes.some((c) => c.id === d.id)).toBe(false);
    });

    it('a purged record restored here after that deletion stays and is queued whole', async () => {
      const d = await getStore().decks.create({ parentId: null, name: 'A' });
      await drain();
      await sync().applyRemote([], [], [{ t: 'decks', id: d.id, h: OLD() }]);
      expect(await getStore().decks.get(d.id)).toBeDefined();
      const { changes } = await sync().pending(10);
      expect(changes.find((c) => c.id === d.id)?.f).toMatchObject({
        id: { v: d.id },
        name: { v: 'A' },
        deletedAt: { v: null },
      });
      await sync().applyRemote([], [], [{ t: 'decks', id: d.id, h: NEWER() }]);
      expect(await getStore().decks.get(d.id)).toBeUndefined();
    });

    it('cards with pulled logs wait in the recompute queue until they are done', async () => {
      const deck = await getStore().decks.create({ parentId: null, name: 'A' });
      const { cards } = await getStore().notes.create(note(deck.id), [{ ordinal: 1, key: 'f' }]);
      await sync().applyRemote([], [logRec(cards[0]!.id)], []);
      expect(await sync().recomputeQueue()).toEqual([cards[0]!.id]);
      await sync().clearRecompute([cards[0]!.id]);
      expect(await sync().recomputeQueue()).toEqual([]);
    });

    it('settings that were never saved are not queued as if they were an edit', async () => {
      await sync().repairStaleClocks();
      const queued = () => sync().outboxMarks();
      expect((await queued()).some((m) => m.t === 'settings')).toBe(false);
      await getStore().settings.updateUser({ dayStartHour: 6 });
      expect((await queued()).some((m) => m.t === 'settings')).toBe(true);
    });

    it('scanAll pages over all records and logs exactly once', async () => {
      const s = getStore();
      const deck = await s.decks.create({ parentId: null, name: 'A' });
      const { cards } = await s.notes.create(note(deck.id), [{ ordinal: 1, key: 'fwd' }]);
      await s.reviews.record(logRec(cards[0]!.id), { ...SCHEDULE, reps: 1 }, SCHEDULE);
      await s.settings.updateUser({ dayStartHour: 6 });
      const seen: string[] = [];
      let cursor = null as Awaited<ReturnType<SyncRepository['scanAll']>>['next'];
      let pages = 0;
      do {
        const page = await sync().scanAll(cursor, 2);
        seen.push(
          ...page.changes.map((c) => `${c.t}/${c.id}`),
          ...page.logs.map((l) => `log/${l.id}`),
        );
        cursor = page.next;
        pages++;
      } while (cursor && pages < 20);
      expect(new Set(seen).size).toBe(seen.length);
      expect(seen).toContain(`decks/${deck.id}`);
      expect(seen).toContain(`cards/${cards[0]!.id}`);
      expect(seen.filter((x) => x.startsWith('log/'))).toHaveLength(1);
      expect(seen.some((x) => x.startsWith('settings/'))).toBe(true);
    });

    it('keeps sync state and clears it with reset', async () => {
      expect(await sync().getState()).toBeNull();
      const st = {
        accountId: 'acc',
        instanceId: newId(),
        cursor: 5,
        lastPushSeq: 3,
        clockOffsetMs: 0,
        lastSuccessAt: null,
        status: 'idle' as const,
      };
      await sync().setState(st);
      expect(await sync().getState()).toEqual(st);
      await getStore().decks.create({ parentId: null, name: 'A' });
      expect(await sync().outboxSize()).toBe(1);
      await sync().reset();
      expect(await sync().getState()).toBeNull();
      expect(await sync().outboxSize()).toBe(0);
    });
  });
}

function remoteRecord(
  t: string,
  id: string,
  h: string,
  values: Record<string, unknown>,
): ChangeRecord {
  const all = { id, createdAt: T0, updatedAt: T0, deletedAt: null, ...values };
  return {
    t: t as ChangeRecord['t'],
    id,
    f: Object.fromEntries(Object.entries(all).map(([k, v]) => [k, { h, v }])),
  };
}

/** Stamping and outbox of the learning-feature repositories (ADR 0017 sections 2 to 5, ADR 0019). */
function describeLearningSyncContract(getStore: () => KarteiStore): void {
  describe('sync ledger of learning repositories (ADR 0019 section 1)', () => {
    const sync = (): SyncRepository => getStore().sync;
    const drain = async () => {
      const p = await sync().pending(1000);
      await sync().ack(p.marks);
      return p;
    };
    const paths = (c: ChangeRecord | undefined): string[] =>
      Object.keys(c?.f ?? {})
        .filter((p) => p !== 'updatedAt')
        .sort();
    const find = (p: { changes: ChangeRecord[] }, t: string, id: string) =>
      p.changes.find((c) => c.t === t && c.id === id);
    const mkNote = async () => {
      const deck = await getStore().decks.create({ parentId: null, name: 'D' });
      const created = await getStore().notes.create(note(deck.id), [{ ordinal: 1, key: 'fwd' }]);
      return created.note;
    };

    it('stamps create, update and soft delete of glossaries and entries (ADR 0017 section 2)', async () => {
      const s = getStore();
      const g = await s.glossaries.create({ name: 'A' });
      const e = await s.glossaryEntries.create({
        glossaryId: g.id,
        term: 'Aorta',
        synonyms: ['Hauptschlagader'],
        short: 'k',
        sources: [],
      });
      const p = await drain();
      expect(paths(find(p, 'glossaries', g.id))).toEqual(
        ['createdAt', 'deletedAt', 'id', 'name'].sort(),
      );
      expect(paths(find(p, 'glossaryEntries', e.id))).toEqual(
        expect.arrayContaining(['glossaryId', 'term', 'synonyms', 'short']),
      );
      await s.glossaryEntries.update(e.id, { short: 'neu' });
      expect(paths(find(await drain(), 'glossaryEntries', e.id))).toEqual(['short']);
      await s.glossaries.update(g.id, { name: 'B' });
      expect(paths(find(await drain(), 'glossaries', g.id))).toEqual(['name']);
      // no real change, nothing queued
      await s.glossaries.update(g.id, { name: 'B' });
      expect((await sync().pending(10)).changes).toEqual([]);
    });

    it('glossaries.softDelete stamps deletedAt for the glossary and its entries (ADR 0017 section 2)', async () => {
      const s = getStore();
      const g = await s.glossaries.create({ name: 'A' });
      const e = await s.glossaryEntries.create({
        glossaryId: g.id,
        term: 'Aorta',
        synonyms: [],
        short: 'k',
        sources: [],
      });
      await drain();
      await s.glossaries.softDelete(g.id);
      const p = await sync().pending(10);
      for (const [t, id] of [
        ['glossaries', g.id],
        ['glossaryEntries', e.id],
      ] as const) {
        expect(paths(find(p, t, id))).toEqual(['deletedAt']);
      }
    });

    it('stamps links and the weak delete by notes.softDelete (ADR 0017 section 2)', async () => {
      const s = getStore();
      const a = await mkNote();
      const b = await mkNote();
      const out = await s.links.create({
        fromNoteId: a.id,
        to: { noteId: b.id },
        kind: 'seeAlso',
      });
      const incoming = await s.links.create({
        fromNoteId: b.id,
        to: { noteId: a.id },
        kind: 'causeOf',
      });
      const created = await drain();
      expect(paths(find(created, 'links', out.id))).toEqual(
        expect.arrayContaining(['fromNoteId', 'kind', 'to']),
      );
      await s.links.update(out.id, { kind: 'oppositeOf' });
      expect(paths(find(await drain(), 'links', out.id))).toEqual(['kind']);
      await s.notes.softDelete(a.id);
      const p = await sync().pending(100);
      expect(paths(find(p, 'links', out.id))).toEqual(['deletedAt']);
      expect(find(p, 'links', incoming.id)).toBeUndefined();
    });

    it('stamps exams per field including scope and shortTerm (ADR 0017 section 2)', async () => {
      const s = getStore();
      const e = await s.exams.create({
        name: 'K',
        date: '2027-02-01',
        scope: { deckIds: [], tags: ['Herz'] },
        targetRetention: 0.9,
      });
      expect(paths(find(await drain(), 'exams', e.id))).toEqual(
        expect.arrayContaining(['date', 'name', 'targetRetention']),
      );
      await s.exams.update(e.id, { shortTerm: true });
      expect(paths(find(await drain(), 'exams', e.id))).toEqual(['shortTerm']);
      await s.exams.softDelete(e.id);
      expect(paths(find(await drain(), 'exams', e.id))).toEqual(['deletedAt']);
    });

    it('dayPlans create into an existing date stamps only the changed fields of that record (ADR 0019 section 1)', async () => {
      const s = getStore();
      const a = await s.dayPlans.create({ date: '2027-03-01', kind: 'normal', minutes: 30 });
      expect(paths(find(await drain(), 'dayPlans', a.id))).toEqual(
        expect.arrayContaining(['date', 'kind', 'minutes']),
      );
      const b = await s.dayPlans.create({ date: '2027-03-01', kind: 'short', minutes: 15 });
      expect(b.id).toBe(a.id);
      const p = await drain();
      expect(p.changes.filter((c) => c.t === 'dayPlans')).toHaveLength(1);
      expect(paths(find(p, 'dayPlans', a.id))).toEqual(['kind', 'minutes']);
    });

    describe('two day plan records for one date after a merge (ADR 0019 section 1)', () => {
      const [older, newer] = [newId(), newId()].sort() as [string, string];
      const base = { date: '2027-03-05', kind: 'normal', minutes: 30 };
      const T1 = '2026-06-01T10:00:00.000Z';
      const T2 = '2026-06-01T11:00:00.000Z';
      const remote = async (
        recs: Array<{ id: string; updatedAt: string; kind: string }>,
      ): Promise<void> => {
        await getStore().sync.applyRemote(
          recs.map((r) =>
            remoteRecord('dayPlans', r.id, OLD(), {
              ...base,
              kind: r.kind,
              updatedAt: r.updatedAt,
            }),
          ),
          [],
          [],
        );
      };

      it('reads the record with the newest updatedAt (ADR 0019 section 1)', async () => {
        await remote([
          { id: newer, updatedAt: T1, kind: 'first' },
          { id: older, updatedAt: T2, kind: 'second' },
        ]);
        const s = getStore();
        expect((await s.dayPlans.getForDate(base.date))?.kind).toBe('second');
        const range = await s.dayPlans.listRange('2027-03-01', '2027-03-31');
        expect(range).toHaveLength(1);
        expect(range[0]?.id).toBe(older);
        expect(await s.dayPlans.list()).toHaveLength(1);
      });

      it('breaks a tie of updatedAt by the larger id (ADR 0019 section 1)', async () => {
        await remote([
          { id: older, updatedAt: T1, kind: 'older-id' },
          { id: newer, updatedAt: T1, kind: 'newer-id' },
        ]);
        const got = await getStore().dayPlans.getForDate(base.date);
        expect(got?.id).toBe(newer);
        expect(got?.kind).toBe('newer-id');
      });

      it('writes into the found record, not into another one (ADR 0019 section 1)', async () => {
        await remote([
          { id: older, updatedAt: T2, kind: 'winner' },
          { id: newer, updatedAt: T1, kind: 'loser' },
        ]);
        const s = getStore();
        await s.sync.ack((await s.sync.pending(100)).marks);
        const viaCreate = await s.dayPlans.create({ ...base, kind: 'short', minutes: 15 });
        expect(viaCreate.id).toBe(older);
        const viaUpdate = await s.dayPlans.update(newer, { minutes: 20 });
        expect(viaUpdate.id).toBe(older);
        const p = await s.sync.pending(100);
        expect(p.changes.map((c) => c.id)).toEqual([older]);
        expect(await s.dayPlans.getForDate(base.date)).toMatchObject({
          kind: 'short',
          minutes: 20,
        });
      });

      it('softDelete clears the date so the older duplicate does not resurface (ADR 0019 section 1)', async () => {
        await remote([
          { id: older, updatedAt: T2, kind: 'winner' },
          { id: newer, updatedAt: T1, kind: 'loser' },
        ]);
        const s = getStore();
        await s.dayPlans.softDelete(older);
        expect(await s.dayPlans.getForDate(base.date)).toBeUndefined();
        expect(await s.dayPlans.list()).toEqual([]);
      });
    });

    describe('reviveDecksInUse', () => {
      it('brings back a deck another device deleted, if live notes still need it', async () => {
        const s = getStore();
        const deck = await s.decks.create({ parentId: null, name: 'Weg' });
        await s.notes.create(note(deck.id), []);
        const empty = await s.decks.create({ parentId: null, name: 'Leer' });
        await sync().applyRemote(
          [deck.id, empty.id].map((id) => ({
            t: 'decks' as const,
            id,
            f: { deletedAt: { h: NEWER(), v: T0 }, updatedAt: { h: NEWER(), v: T0 } },
          })),
          [],
          [],
        );
        await sync().ack((await sync().pending(100)).marks);
        expect(await s.decks.get(deck.id)).toBeUndefined();

        expect(await sync().reviveDecksInUse('Neu')).toBe(1);
        expect((await s.decks.get(deck.id))?.name).toBe('Weg');
        expect(await s.decks.get(empty.id)).toBeUndefined();
        const { changes } = await sync().pending(100);
        expect(changes.map((c) => c.id)).toEqual([deck.id]);
        expect(changes[0]!.f['deletedAt']).toMatchObject({ v: null });
        expect(await sync().reviveDecksInUse('Neu')).toBe(0);
      });

      it('creates a deck whose record is gone, but not one waiting in quarantine', async () => {
        const s = getStore();
        const gone = newId();
        const unreadable = newId();
        await s.notes.create(note(gone), []);
        await s.notes.create(note(unreadable), []);
        await sync().applyRemote([remoteDeck(unreadable, OLD(), { name: 5 })], [], []);
        expect(await sync().reviveDecksInUse('Neu')).toBe(1);
        expect((await s.decks.get(gone))?.name).toBe('Neu');
        expect(await s.decks.get(unreadable)).toBeUndefined();
      });
    });

    it('a note whose deletion cannot be read yet does not bring its deck back', async () => {
      const s = getStore();
      const deck = await s.decks.create({ parentId: null, name: 'Weg' });
      const { note: n } = await s.notes.create(note(deck.id), []);
      const gone = { deletedAt: { h: NEWER(), v: T0 } };
      await sync().applyRemote(
        [
          { t: 'notes', id: n.id, f: { ...gone, tags: { h: NEWER(), v: 5 } } },
          { t: 'decks', id: deck.id, f: gone },
        ],
        [],
        [],
      );
      expect(await sync().reviveDecksInUse('Neu')).toBe(0);
    });

    it('a deleted deck leaves the outbox after its notes, even if it was waiting before', async () => {
      const s = getStore();
      const deck = await s.decks.create({ parentId: null, name: 'Alt' });
      await s.notes.create(note(deck.id), [{ ordinal: 1, key: 'a' }]);
      await s.decks.softDelete(deck.id);
      expect((await sync().outboxMarks()).at(-1)).toMatchObject({ t: 'decks', id: deck.id });
    });

    describe('importWriter.commit with contentTimes', () => {
      it('new content is as old as the file says, existing records count as changed now', async () => {
        const s = getStore();
        const known = await s.decks.create({ parentId: null, name: 'Alt' });
        const [dated, undated] = [newId(), newId()];
        const rec = (id: string) => ({ ...known, id });
        const before = Date.now();
        await s.importWriter.commit({
          decks: [rec(dated), rec(undated), { ...known, name: 'Neu' }],
          contentTimes: { [dated]: T0 },
        });
        const { changes } = await sync().pending(100);
        const ms = (id: string, path: string) =>
          parseHlc(changes.find((c) => c.id === id)!.f[path]!.h).ms;
        expect(ms(dated, 'name')).toBe(Date.parse(T0));
        expect(ms(undated, 'name')).toBe(0);
        // bringing it in happens now, so an older deletion elsewhere does not win
        expect(ms(dated, 'deletedAt')).toBeGreaterThanOrEqual(before);
        expect(ms(known.id, 'name')).toBeGreaterThanOrEqual(before);
      });
    });

    it('applyRemote creates learning records without outbox entries (ADR 0017 section 4)', async () => {
      const gid = newId();
      const lid = newId();
      const h = OLD();
      await getStore().sync.applyRemote(
        [
          remoteRecord('glossaries', gid, h, { name: 'Remote' }),
          remoteRecord('links', lid, h, {
            fromNoteId: newId(),
            to: { tag: 'x' },
            kind: 'seeAlso',
          }),
        ],
        [],
        [],
      );
      expect(await sync().outboxSize()).toBe(0);
      expect((await getStore().glossaries.get(gid))?.name).toBe('Remote');
      expect((await getStore().links.listToTag('x')).map((l) => l.id)).toEqual([lid]);
    });
  });
}
