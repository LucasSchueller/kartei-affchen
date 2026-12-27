import { beforeEach, describe, expect, it, vi } from 'vitest';
import { formatHlc } from '@kartei/sync-protocol';
import { describeSyncContract } from './contract-sync.js';
import { cardIdFor, newId } from '../ids.js';
import { scheduleEquals, type BlobLike, type KarteiStore } from '../repository.js';
import type { Card, CardSchedule, Deck, Note, ReviewLog } from '../schema/entities.js';

const baseNote = (deckId: string) => ({
  deckId,
  type: 'basic',
  typeVersion: 1,
  fields: { front: 'f', back: 'b' },
  tags: [],
  tier: 'kern' as const,
  sources: [],
});

/**
 * Contract tests every KarteiStore implementation must pass (Dexie in A7, SQLite later).
 * `createStore` must return a fresh, empty store for every call.
 */
export function describeKarteiStoreContract(
  createStore: () => Promise<KarteiStore>,
  options: {
    sync?: boolean;
    /** Required with `sync`: writes a deck without stamping field clocks. */
    writeUnstamped?: (store: KarteiStore, deck: Deck) => Promise<void>;
  } = {},
): void {
  describe('KarteiStore contract', () => {
    let store: KarteiStore;
    beforeEach(async () => {
      store = await createStore();
      return () => store.close();
    });

    if (options.sync) {
      if (!options.writeUnstamped) throw new Error('sync contract needs writeUnstamped');
      describeSyncContract(() => store, options.writeUnstamped, { learning: true });
    }

    describeLearningRepos(() => store);

    describe('decks', () => {
      it('creates, gets and lists decks with managed fields', async () => {
        const d = await store.decks.create({ parentId: null, name: 'A' });
        expect(d.deletedAt).toBeNull();
        expect(d.position.length).toBeGreaterThan(0);
        expect(await store.decks.get(d.id)).toEqual(d);
        expect((await store.decks.list()).map((x) => x.id)).toEqual([d.id]);
      });

      it('update bumps updatedAt and keeps unrelated fields', async () => {
        const d = await store.decks.create({ parentId: null, name: 'A', color: '#fff' });
        const u = await store.decks.update(d.id, { name: 'B' });
        expect(u.name).toBe('B');
        expect(u.color).toBe('#fff');
        expect(u.updatedAt >= d.updatedAt).toBe(true);
      });

      it('move changes exactly parentId and position of the moved deck', async () => {
        const a = await store.decks.create({ parentId: null, name: 'A' });
        const b = await store.decks.create({ parentId: null, name: 'B' });
        const c = await store.decks.create({ parentId: a.id, name: 'C' });
        const moved = await store.decks.move(c.id, b.id, 'a5');
        expect(moved.parentId).toBe(b.id);
        expect(moved.position).toBe('a5');
        expect(moved.name).toBe('C');
        expect(await store.decks.get(a.id)).toEqual(a);
        expect(await store.decks.get(b.id)).toEqual(b);
      });

      it('move rejects the own subtree', async () => {
        const a = await store.decks.create({ parentId: null, name: 'A' });
        const b = await store.decks.create({ parentId: a.id, name: 'B' });
        await expect(store.decks.move(a.id, b.id, 'a0')).rejects.toBeDefined();
        await expect(store.decks.move(a.id, a.id, 'a0')).rejects.toBeDefined();
        expect((await store.decks.get(a.id))?.parentId).toBeNull();
      });

      it('softDelete cascades to sub-decks, notes and cards and hides them', async () => {
        const a = await store.decks.create({ parentId: null, name: 'A' });
        const b = await store.decks.create({ parentId: a.id, name: 'B' });
        const other = await store.decks.create({ parentId: null, name: 'Other' });
        const n = await store.notes.create(baseNote(b.id), [{ ordinal: 1, key: 'fwd' }]);
        const keep = await store.notes.create(baseNote(other.id), [{ ordinal: 1, key: 'fwd' }]);
        await store.decks.softDelete(a.id);
        expect(await store.decks.get(a.id)).toBeUndefined();
        expect(await store.decks.get(b.id)).toBeUndefined();
        expect((await store.decks.list()).map((x) => x.id)).toEqual([other.id]);
        expect(await store.notes.get(n.note.id)).toBeUndefined();
        expect(await store.notes.listByDecks([b.id])).toEqual([]);
        expect(await store.cards.listByNotes([n.note.id])).toEqual([]);
        expect(await store.cards.listByNotes([keep.note.id])).toHaveLength(1);
      });
    });

    describe('notes and cards', () => {
      it('create makes one card per spec with deterministic ids', async () => {
        const d = await store.decks.create({ parentId: null, name: 'A' });
        const { note, cards } = await store.notes.create(baseNote(d.id), [
          { ordinal: 1, key: 'fwd' },
          { ordinal: 2, key: 'rev' },
        ]);
        expect(cards.map((c) => c.id).sort()).toEqual(
          [cardIdFor(note.id, 'fwd'), cardIdFor(note.id, 'rev')].sort(),
        );
        expect(await store.cards.listByNotes([note.id])).toHaveLength(2);
      });

      it('update drops, restores and adds cards while keeping ids', async () => {
        const d = await store.decks.create({ parentId: null, name: 'A' });
        const { note } = await store.notes.create(baseNote(d.id), [
          { ordinal: 1, key: 'fwd' },
          { ordinal: 2, key: 'rev' },
        ]);
        await store.notes.update(note.id, { tags: ['x'] }, [{ ordinal: 1, key: 'fwd' }]);
        const afterDrop = await store.cards.listByNotes([note.id]);
        expect(afterDrop.map((c) => c.id)).toEqual([cardIdFor(note.id, 'fwd')]);
        const res = await store.notes.update(note.id, {}, [
          { ordinal: 1, key: 'fwd' },
          { ordinal: 2, key: 'rev' },
        ]);
        expect(res.note.tags).toEqual(['x']);
        expect(await store.cards.listByNotes([note.id])).toHaveLength(2);
      });
    });

    describe('reviews.record', () => {
      async function setup() {
        const d = await store.decks.create({ parentId: null, name: 'A' });
        const { cards } = await store.notes.create(baseNote(d.id), [{ ordinal: 1, key: 'fwd' }]);
        const card = cards[0]!;
        const before = card.schedule;
        const after: CardSchedule = {
          ...before,
          reps: before.reps + 1,
          lastReview: '2026-01-02T10:00:00.000Z',
          due: '2026-01-03T10:00:00.000Z',
          status: 'review',
          state: 2,
        };
        const log = (b: CardSchedule, a: CardSchedule): ReviewLog => ({
          id: newId(),
          cardId: card.id,
          at: '2026-01-02T10:00:00.000Z',
          rating: 3,
          durationMs: 1000,
          mode: 'scheduled',
          countedForFsrs: true,
          kind: 'review',
          fsrsBefore: b,
          fsrsAfter: a,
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
        });
        return { card, before, after, log };
      }

      it("returns 'ok', stores log and schedule atomically", async () => {
        const { card, before, after, log } = await setup();
        const l = log(before, after);
        expect(await store.reviews.record(l, after, before)).toBe('ok');
        expect(scheduleEquals((await store.cards.get(card.id))!.schedule, after)).toBe(true);
        expect((await store.reviews.listByCard(card.id)).map((x) => x.id)).toEqual([l.id]);
        const since = await store.reviews.listSince('2026-01-01T00:00:00.000Z');
        expect(since.map((x) => x.id)).toEqual([l.id]);
        expect(await store.reviews.listSince('2026-01-03T00:00:00.000Z')).toEqual([]);
      });

      it('finds the first log after a time with one lookup (backup reminder)', async () => {
        const { before, after, log } = await setup();
        expect(await store.reviews.firstAtAfter(null)).toBeNull();
        const l = log(before, after);
        await store.reviews.record(l, after, before);
        expect(await store.reviews.firstAtAfter(null)).toBe(l.at);
        expect(await store.reviews.firstAtAfter('1970-01-01T00:00:00.000Z')).toBe(l.at);
        // strictly after: a backup made at the moment of the last review leaves nothing open
        expect(await store.reviews.firstAtAfter(l.at)).toBeNull();
        expect(await store.reviews.firstAtAfter('2999-01-01T00:00:00.000Z')).toBeNull();
      });

      it("returns 'stale', keeps the log and leaves the schedule if it changed meanwhile", async () => {
        const { card, before, after, log } = await setup();
        expect(await store.reviews.record(log(before, after), after, before)).toBe('ok');
        const second: CardSchedule = { ...after, reps: after.reps + 1 };
        // expectedBefore is the old state, but the stored one already moved on
        expect(await store.reviews.record(log(before, second), second, before)).toBe('stale');
        expect(scheduleEquals((await store.cards.get(card.id))!.schedule, after)).toBe(true);
        const logs = await store.reviews.listByCard(card.id);
        expect(logs).toHaveLength(2);
        expect(logs.map((x) => x.fsrsAfter.reps).sort()).toEqual([after.reps, second.reps]);
      });

      it('is idempotent over log.id: the same log is appended once', async () => {
        const { card, before, after, log } = await setup();
        const l = log(before, after);
        expect(await store.reviews.record(l, after, before)).toBe('ok');
        // retry after a failed follow-up: no second log, state stays, still 'ok'
        expect(await store.reviews.record(l, after, before)).toBe('ok');
        expect(await store.reviews.listByCard(card.id)).toHaveLength(1);
        expect(scheduleEquals((await store.cards.get(card.id))!.schedule, after)).toBe(true);
      });

      it("throws 'conflict' and writes nothing for a known id with different content", async () => {
        const { card, before, after, log } = await setup();
        const l = log(before, after);
        expect(await store.reviews.record(l, after, before)).toBe('ok');
        const other: CardSchedule = { ...after, reps: after.reps + 1 };
        const changed = { ...l, rating: 1 as const, fsrsAfter: other };
        await expect(store.reviews.record(changed, other, after)).rejects.toMatchObject({
          code: 'conflict',
        });
        expect(await store.reviews.listByCard(card.id)).toEqual([l]);
        expect(scheduleEquals((await store.cards.get(card.id))!.schedule, after)).toBe(true);
      });

      it("keeps the log and returns 'gone' for a soft-deleted card", async () => {
        const { card, before, after, log } = await setup();
        const note = (await store.notes.get(card.noteId))!;
        await store.notes.softDelete(note.id);
        const l = log(before, after);
        expect(await store.reviews.record(l, after, before)).toBe('gone');
        expect((await store.reviews.listByCard(card.id)).map((x) => x.id)).toEqual([l.id]);
        // idempotent here as well
        expect(await store.reviews.record(l, after, before)).toBe('gone');
        expect(await store.reviews.listByCard(card.id)).toHaveLength(1);
      });

      it("returns 'gone' without writing anything for an unknown card", async () => {
        const { before, after, log } = await setup();
        const l = { ...log(before, after), cardId: newId() };
        expect(await store.reviews.record(l, after, before)).toBe('gone');
        expect(await store.reviews.listByCard(l.cardId)).toEqual([]);
        expect(await store.reviews.listSince('1970-01-01T00:00:00.000Z')).toEqual([]);
      });

      it('lists logs of a session ascending by (at, id) and preserves new fields', async () => {
        const { card, before, after, log } = await setup();
        const sid = newId();
        const mk = (at: string, extra: object): ReviewLog => ({
          ...log(before, after),
          at,
          ...extra,
        });
        const b = mk('2026-01-02T10:00:02.000Z', {
          sessionId: sid,
          answer: { scheme: 'four', value: 3 },
        });
        const a = mk('2026-01-02T10:00:01.000Z', { sessionId: sid });
        const other = mk('2026-01-02T10:00:00.000Z', { sessionId: newId() });
        const none = mk('2026-01-02T10:00:03.000Z', {});
        for (const l of [b, a, other, none]) await store.reviews.record(l, after, before);
        const got = await store.reviews.listBySession(sid);
        expect(got.map((x) => x.id)).toEqual([a.id, b.id]);
        expect(got[1]!.answer).toEqual({ scheme: 'four', value: 3 });
        expect(await store.reviews.listBySession(newId())).toEqual([]);
        expect(card.id).toBe(a.cardId);
      });
    });

    describe('live', () => {
      it('reports a log recorded with a stale schedule', async () => {
        const d = await store.decks.create({ parentId: null, name: 'A' });
        const { cards } = await store.notes.create(baseNote(d.id), [{ ordinal: 1, key: 'fwd' }]);
        const card = cards[0]!;
        const counts: number[] = [];
        const sub = store
          .live(() => store.reviews.listByCard(card.id))
          .subscribe({ next: (logs) => counts.push(logs.length) });
        const waitFor = (n: number) => vi.waitFor(() => expect(counts.at(-1)).toBe(n));
        await waitFor(0);
        const stored = { ...card.schedule, reps: 7 };
        await store.cards.setSchedule(card.id, stored);
        const log: ReviewLog = {
          id: newId(),
          cardId: card.id,
          at: '2026-01-02T10:00:00.000Z',
          rating: 3,
          durationMs: 1,
          mode: 'scheduled',
          countedForFsrs: true,
          kind: 'review',
          fsrsBefore: card.schedule,
          fsrsAfter: { ...card.schedule, reps: 1 },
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
        };
        expect(await store.reviews.record(log, log.fsrsAfter, card.schedule)).toBe('stale');
        await waitFor(1);
        sub.unsubscribe();
      });

      /** Subscribes, waits for the first value, runs `change`, expects a new value matching `check`. */
      async function expectsLive<T>(
        query: () => Promise<T>,
        change: () => Promise<unknown>,
        check: (value: T) => boolean,
      ): Promise<void> {
        const values: T[] = [];
        const sub = store.live(query).subscribe({ next: (v) => values.push(v) });
        try {
          await vi.waitFor(() => expect(values.length).toBeGreaterThan(0));
          await change();
          await vi.waitFor(() => expect(check(values.at(-1) as T)).toBe(true));
        } finally {
          sub.unsubscribe();
        }
      }

      async function seed() {
        const d = await store.decks.create({ parentId: null, name: 'A' });
        const { note, cards } = await store.notes.create(baseNote(d.id), [
          { ordinal: 1, key: 'fwd' },
        ]);
        return { deck: d, note, card: cards[0]! };
      }

      it('reports cards.update on a card read via listByNotes (noteId unchanged)', async () => {
        const { note, card } = await seed();
        await expectsLive(
          () => store.cards.listByNotes([note.id]),
          () => store.cards.update(card.id, { position: 'zz' }),
          (cs) => cs[0]?.position === 'zz',
        );
      });

      it('reports cards.setSchedule on a card read via listByNotes', async () => {
        const { note, card } = await seed();
        await expectsLive(
          () => store.cards.listByNotes([note.id]),
          () => store.cards.setSchedule(card.id, { ...card.schedule, reps: 5 }),
          (cs) => cs[0]?.schedule.reps === 5,
        );
      });

      it('reports changes on listByNotes with many note ids (range path)', async () => {
        const d = await store.decks.create({ parentId: null, name: 'A' });
        const ids: string[] = [];
        let first: { id: string } | undefined;
        for (let i = 0; i < 20; i++) {
          const { note, cards } = await store.notes.create(baseNote(d.id), [
            { ordinal: 1, key: 'fwd' },
          ]);
          ids.push(note.id);
          first ??= cards[0];
        }
        await expectsLive(
          () => store.cards.listByNotes(ids),
          () => store.cards.update(first!.id, { position: 'zz' }),
          (cs) => cs.some((c) => c.position === 'zz'),
        );
      });

      it('reports cards.update and setSchedule after chained reads (notes, then cards)', async () => {
        const { deck, card } = await seed();
        const chained = async () => {
          const notes = await store.notes.listByDecks([deck.id]);
          return store.cards.listByNotes(notes.map((n) => n.id));
        };
        await expectsLive(
          chained,
          () => store.cards.update(card.id, { position: 'zz' }),
          (cs) => cs[0]?.position === 'zz',
        );
        await expectsLive(
          chained,
          () => store.cards.setSchedule(card.id, { ...card.schedule, reps: 4 }),
          (cs) => cs[0]?.schedule.reps === 4,
        );
      });

      it('reports cards.update and setSchedule on cards.get', async () => {
        const { card } = await seed();
        await expectsLive(
          () => store.cards.get(card.id),
          () => store.cards.update(card.id, { suspended: true }),
          (c) => c?.suspended === true,
        );
        await expectsLive(
          () => store.cards.get(card.id),
          () => store.cards.setSchedule(card.id, { ...card.schedule, reps: 3 }),
          (c) => c?.schedule.reps === 3,
        );
      });

      it('reports reviews.record (ok) on cards.get', async () => {
        const { card } = await seed();
        const after = { ...card.schedule, reps: 1 };
        const log: ReviewLog = {
          id: newId(),
          cardId: card.id,
          at: '2026-01-02T10:00:00.000Z',
          rating: 3,
          durationMs: 1,
          mode: 'scheduled',
          countedForFsrs: true,
          kind: 'review',
          fsrsBefore: card.schedule,
          fsrsAfter: after,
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
        };
        await expectsLive(
          () => store.cards.get(card.id),
          () => store.reviews.record(log, after, card.schedule),
          (c) => c?.schedule.reps === 1,
        );
      });

      it('reports notes.update on notes.get and listByDecks', async () => {
        const { deck, note } = await seed();
        await expectsLive(
          () => store.notes.get(note.id),
          () => store.notes.update(note.id, { tags: ['x'] }, [{ ordinal: 1, key: 'fwd' }]),
          (n) => n?.tags[0] === 'x',
        );
        await expectsLive(
          () => store.notes.listByDecks([deck.id]),
          () => store.notes.update(note.id, { tags: ['y'] }, [{ ordinal: 1, key: 'fwd' }]),
          (ns) => ns[0]?.tags[0] === 'y',
        );
      });

      it('reports decks.update and decks.move on decks.get and list', async () => {
        const a = await store.decks.create({ parentId: null, name: 'A' });
        const b = await store.decks.create({ parentId: null, name: 'B' });
        await expectsLive(
          () => store.decks.get(a.id),
          () => store.decks.update(a.id, { name: 'A2' }),
          (d) => d?.name === 'A2',
        );
        await expectsLive(
          () => store.decks.list(),
          () => store.decks.update(b.id, { name: 'B2' }),
          (ds) => ds.some((d) => d.name === 'B2'),
        );
        await expectsLive(
          () => store.decks.get(b.id),
          () => store.decks.move(b.id, a.id, 'a7'),
          (d) => d?.parentId === a.id && d.position === 'a7',
        );
      });
    });

    describe('sessions', () => {
      const rec = (rootDeckId: string, extra: object = {}) => ({
        rootDeckId,
        schemaVersion: 1,
        updatedAt: '2026-01-02T10:00:00.000Z',
        ...extra,
      });

      it('puts, gets, overwrites and deletes one record per root deck', async () => {
        const root = newId();
        expect(await store.sessions.get(root)).toBeUndefined();
        await store.sessions.put(rec(root, { n: 1 }));
        await store.sessions.put(rec(root, { n: 2 }));
        expect(await store.sessions.get(root)).toMatchObject({ rootDeckId: root, n: 2 });
        await store.sessions.delete(root);
        expect(await store.sessions.get(root)).toBeUndefined();
        await store.sessions.delete(root); // deleting a missing record is fine
      });

      it('preserves unknown extra fields', async () => {
        const root = newId();
        const record = rec(root, { events: [{ type: 'tick' }], future: { x: 1 } });
        await store.sessions.put(record);
        expect(await store.sessions.get(root)).toEqual(record);
      });

      it('keeps records of different root decks apart', async () => {
        const a = newId();
        const b = newId();
        await store.sessions.put(rec(a));
        await store.sessions.put(rec(b));
        await store.sessions.delete(a);
        expect(await store.sessions.get(a)).toBeUndefined();
        expect(await store.sessions.get(b)).toBeDefined();
      });

      it('rejects an invalid envelope', async () => {
        await expect(
          store.sessions.put({ rootDeckId: newId(), schemaVersion: 0, updatedAt: 'x' }),
        ).rejects.toBeDefined();
      });
    });

    describe('sources', () => {
      const src = { short: 'NS', title: 'Notfallsanitaeter' };

      it('creates, gets, lists, updates and keeps unknown fields', async () => {
        const withUnknown = { ...src, future: { a: 1 } };
        const s = await store.sources.create(withUnknown);
        expect(s.deletedAt).toBeNull();
        expect(await store.sources.get(s.id)).toEqual(s);
        const u = await store.sources.update(s.id, { edition: '3', year: 2024 });
        expect(u).toMatchObject({ short: 'NS', edition: '3', year: 2024, future: { a: 1 } });
        expect(u.updatedAt >= s.updatedAt).toBe(true);
        expect((await store.sources.list()).map((x) => x.id)).toEqual([s.id]);
      });

      it('soft delete hides the source from get and list', async () => {
        const a = await store.sources.create(src);
        const b = await store.sources.create({ ...src, short: 'SAA' });
        await store.sources.softDelete(a.id);
        expect(await store.sources.get(a.id)).toBeUndefined();
        expect((await store.sources.list()).map((x) => x.id)).toEqual([b.id]);
      });

      it('rejects update and delete of an unknown source', async () => {
        await expect(store.sources.update(newId(), { title: 'x' })).rejects.toBeDefined();
        await expect(store.sources.softDelete(newId())).rejects.toBeDefined();
      });
    });

    describe('media', () => {
      const meta = (id: string, extra: object = {}) => ({
        id,
        mime: 'image/webp',
        hash: 'a'.repeat(64),
        ...extra,
      });
      // real Blob of the runtime (no DOM types in core); stores keep it as is
      const BlobCtor = (
        globalThis as unknown as {
          Blob: new (parts: string[], o: { type: string }) => BlobLike;
        }
      ).Blob;
      const blobOf = (text: string, type = 'image/webp'): BlobLike =>
        new BlobCtor([text], { type });

      it('stores metadata and blob, getBlob returns size and type', async () => {
        const id = newId();
        const m = await store.media.put(
          meta(id, { size: 5, originalName: 'a.png' }),
          blobOf('hello'),
        );
        expect(m).toMatchObject({ id, size: 5, originalName: 'a.png', deletedAt: null });
        expect(await store.media.get(id)).toEqual(m);
        const blob = await store.media.getBlob(id);
        expect(blob?.size).toBe(5);
        expect(blob?.type).toBe('image/webp');
        expect((await store.media.list()).map((x) => x.id)).toEqual([id]);
      });

      it('put is idempotent over id: first blob and record stay, result is identical', async () => {
        const id = newId();
        const first = await store.media.put(meta(id), blobOf('first'));
        const second = await store.media.put(meta(id, { hash: 'b'.repeat(64) }), blobOf('other!!'));
        expect(second).toEqual(first);
        expect(await store.media.get(id)).toEqual(first);
        expect((await store.media.getBlob(id))?.size).toBe(5);
        expect(await store.media.list()).toHaveLength(1);
      });

      it('returns undefined for unknown ids', async () => {
        const id = newId();
        expect(await store.media.get(id)).toBeUndefined();
        expect(await store.media.getBlob(id)).toBeUndefined();
      });

      describe('blob hash and upload queue (ADR 0018 section 6)', () => {
        const hashOf = (c: string): string => c.repeat(64);

        it('put stores the blob hash and enqueues one pending upload', async () => {
          const id = newId();
          await store.media.put(meta(id, { hash: hashOf('c') }), blobOf('data'));
          expect(await store.media.getBlobHash(id)).toBe(hashOf('c'));
          expect(await store.media.getUpload(hashOf('c'))).toEqual({
            hash: hashOf('c'),
            mediaId: id,
            state: 'pending',
            attempts: 0,
            nextAttemptAt: 0,
          });
          expect(await store.media.listDueUploads(0, 10)).toEqual([
            { hash: hashOf('c'), mediaId: id },
          ]);
          expect(await store.media.getBlobHash(newId())).toBeUndefined();
        });

        it('an idempotent second put does not reset the queue entry', async () => {
          const id = newId();
          await store.media.put(meta(id, { hash: hashOf('c') }), blobOf('data'));
          await store.media.markUploaded([hashOf('c')]);
          await store.media.put(meta(id, { hash: hashOf('d') }), blobOf('other'));
          expect((await store.media.getUpload(hashOf('c')))?.state).toBe('done');
          expect(await store.media.getUpload(hashOf('d'))).toBeUndefined();
        });

        it('lists only due pending entries and tracks retry, done and failed', async () => {
          const a = newId();
          const b = newId();
          const c = newId();
          for (const [id, h] of [
            [a, 'a'],
            [b, 'b'],
            [c, 'c'],
          ] as const) {
            await store.media.put(meta(id, { hash: hashOf(h) }), blobOf(h));
          }
          await store.media.markUploadRetry(hashOf('a'), 5_000, 'offline');
          expect(await store.media.getUpload(hashOf('a'))).toMatchObject({
            state: 'pending',
            attempts: 1,
            nextAttemptAt: 5_000,
            lastError: 'offline',
          });
          expect((await store.media.listDueUploads(4_999, 10)).map((x) => x.hash).sort()).toEqual([
            hashOf('b'),
            hashOf('c'),
          ]);
          expect((await store.media.listDueUploads(5_000, 10)).map((x) => x.hash)).toHaveLength(3);
          expect(await store.media.listDueUploads(5_000, 2)).toHaveLength(2);
          await store.media.markUploaded([hashOf('a'), hashOf('b')]);
          await store.media.markUploadFailed(hashOf('c'), 'quota_exceeded');
          expect(await store.media.getUpload(hashOf('c'))).toMatchObject({
            state: 'failed',
            lastError: 'quota_exceeded',
          });
          expect(await store.media.listDueUploads(10_000, 10)).toEqual([]);
          // reconciliation offers every local blob again
          await store.media.enqueueAllUploads();
          expect(await store.media.listDueUploads(0, 10)).toHaveLength(3);
          expect(await store.media.getUpload(hashOf('c'))).toMatchObject({
            state: 'pending',
            attempts: 0,
          });
        });

        it('marking unknown hashes is harmless', async () => {
          await store.media.markUploaded([hashOf('e')]);
          await store.media.markUploadRetry(hashOf('e'), 1, 'x');
          await store.media.markUploadFailed(hashOf('e'), 'hash_mismatch');
          expect(await store.media.getUpload(hashOf('e'))).toBeUndefined();
        });

        it('a record that arrives by sync has no blob until putBlob', async () => {
          const id = newId();
          const t = '2026-01-01T00:00:00.000Z';
          const h = formatHlc({
            ms: 1_000,
            counter: 0,
            node: '0193f2c4-7a1b-7c3e-9d2a-5b6c7d8e9f01',
          });
          const values: Record<string, unknown> = {
            id,
            mime: 'image/webp',
            hash: hashOf('f'),
            createdAt: t,
            updatedAt: t,
            deletedAt: null,
          };
          await store.sync.applyRemote(
            [
              {
                t: 'media',
                id,
                f: Object.fromEntries(Object.entries(values).map(([k, v]) => [k, { h, v }])),
              },
            ],
            [],
            [],
          );
          expect(await store.media.get(id)).toBeDefined();
          expect(await store.media.getBlob(id)).toBeUndefined();
          expect(await store.media.listMissingBlobs(10)).toEqual([{ id, hash: hashOf('f') }]);
          expect(await store.media.putBlob(id, hashOf('0'), blobOf('x'))).toBe('stale');
          expect(await store.media.putBlob(newId(), hashOf('f'), blobOf('x'))).toBe('stale');
          expect(await store.media.putBlob(id, hashOf('f'), blobOf('abc'))).toBe('stored');
          expect((await store.media.getBlob(id))?.size).toBe(3);
          expect(await store.media.getBlobHash(id)).toBe(hashOf('f'));
          expect(await store.media.listMissingBlobs(10)).toEqual([]);
          expect(await store.media.putBlob(id, hashOf('f'), blobOf('abc'))).toBe('unchanged');
          // a downloaded blob needs no upload
          expect((await store.media.getUpload(hashOf('f')))?.state).toBe('done');
          expect(await store.media.listDueUploads(0, 10)).toEqual([]);
        });

        it('listMissingBlobs reports a record whose hash changed by a merge', async () => {
          const id = newId();
          await store.media.put(meta(id, { hash: hashOf('a') }), blobOf('old'));
          expect(await store.media.listMissingBlobs(10)).toEqual([]);
          const h = formatHlc({
            ms: Date.now() + 60_000,
            counter: 0,
            node: '0193f2c4-7a1b-7c3e-9d2a-5b6c7d8e9f01',
          });
          await store.sync.applyRemote(
            [{ t: 'media', id, f: { hash: { h, v: hashOf('b') } } }],
            [],
            [],
          );
          expect(await store.media.listMissingBlobs(10)).toEqual([{ id, hash: hashOf('b') }]);
          // the old blob stays readable until the new one is stored
          expect((await store.media.getBlob(id))?.size).toBe(3);
          expect(await store.media.putBlob(id, hashOf('b'), blobOf('newer'))).toBe('stored');
          expect((await store.media.getBlob(id))?.size).toBe(5);
          expect(await store.media.listMissingBlobs(10)).toEqual([]);
        });
      });
    });

    describe('onFatal', () => {
      it('returns an unsubscribe function', () => {
        const off = store.onFatal(() => undefined);
        expect(typeof off).toBe('function');
        off();
      });
    });

    describe('importWriter and exportReader (ADR 0016)', () => {
      const T0 = '2026-01-01T00:00:00.000Z';
      const SCHEDULE: CardSchedule = {
        due: '2026-02-01T00:00:00.000Z',
        lastReview: T0,
        stability: 3,
        difficulty: 5,
        state: 2,
        status: 'review',
        reps: 2,
        lapses: 0,
        scheduledDays: 3,
        learningStep: 0,
      };
      const deckRec = (over: Partial<Deck> = {}): Deck => ({
        id: newId(),
        parentId: null,
        name: 'Imported',
        position: 'a0',
        presetId: null,
        archived: false,
        createdAt: T0,
        updatedAt: '2026-01-02T00:00:00.000Z',
        deletedAt: null,
        ...over,
      });
      const noteRec = (deckId: string, over: Partial<Note> = {}): Note => ({
        ...baseNote(deckId),
        id: newId(),
        createdAt: T0,
        updatedAt: '2026-01-02T00:00:00.000Z',
        deletedAt: null,
        ...over,
      });
      const cardRec = (noteId: string, over: Partial<Card> = {}): Card => ({
        id: newId(),
        noteId,
        ordinal: 1,
        position: 'a0',
        schedule: SCHEDULE,
        suspended: false,
        createdAt: T0,
        updatedAt: '2026-01-02T00:00:00.000Z',
        deletedAt: null,
        ...over,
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
      const byAtId = (a: ReviewLog, b: ReviewLog): number =>
        a.at === b.at ? (a.id < b.id ? -1 : 1) : a.at < b.at ? -1 : 1;

      it('commit keeps timestamps and deletedAt verbatim; soft-deleted notes are found by externalId and id', async () => {
        const deck = deckRec();
        const gone = noteRec(deck.id, {
          externalId: 'ext-gone',
          deletedAt: '2026-01-05T00:00:00.000Z',
        });
        const live = noteRec(deck.id, { externalId: 'ext-live' });
        const goneCard = cardRec(gone.id, { deletedAt: '2026-01-05T00:00:00.000Z' });
        const liveCard = cardRec(live.id);
        const log = logRec(liveCard.id);
        const res = await store.importWriter.commit({
          decks: [deck],
          notes: [gone, live],
          cards: [goneCard, liveCard],
          logs: [log],
          settings: { dayStartHour: 6, timezone: null, defaultPresetId: null, updatedAt: T0 },
        });
        expect(res).toEqual({ logsAdded: 1, logsSkipped: 0 });
        const w = store.importWriter;
        expect(await w.findNotes({ externalIds: ['ext-gone'], ids: [] })).toEqual([gone]);
        expect(await w.findNotes({ externalIds: [], ids: [live.id] })).toEqual([live]);
        expect(
          (await w.findNotes({ externalIds: ['ext-live'], ids: [live.id, newId()] })).length,
        ).toBe(1);
        expect(await w.findDecks([deck.id, newId()])).toEqual([deck]);
        expect(await w.findPresets([newId()])).toEqual([]);
        expect(await w.findSources([newId()])).toEqual([]);
        expect(await w.findLogIds([log.id, newId()])).toEqual([log.id]);
        expect(await w.lastCardPosition()).toBe(
          [goneCard, liveCard]
            .map((c) => c.position)
            .sort()
            .pop(),
        );
        expect(
          (await w.listCardsByNotes([gone.id, live.id])).sort((a, b) => (a.id < b.id ? -1 : 1)),
        ).toEqual([goneCard, liveCard].sort((a, b) => (a.id < b.id ? -1 : 1)));
        expect(await w.listLogsByCards([liveCard.id])).toEqual([log]);
        // regular reads still hide what is soft-deleted
        expect(await store.notes.get(gone.id)).toBeUndefined();
        expect(await store.notes.get(live.id)).toEqual(live);
        expect(await store.settings.getUser()).toMatchObject({ dayStartHour: 6, updatedAt: T0 });
      });

      it('writing the same batch again adds no log and never overwrites an existing one', async () => {
        const deck = deckRec();
        const note = noteRec(deck.id);
        const card = cardRec(note.id);
        const logs = [logRec(card.id), logRec(card.id)];
        const batch = { decks: [deck], notes: [note], cards: [card], logs };
        expect(await store.importWriter.commit(batch)).toEqual({ logsAdded: 2, logsSkipped: 0 });
        expect(await store.importWriter.commit(batch)).toEqual({ logsAdded: 0, logsSkipped: 2 });
        // same id, different content: skipped, the stored log stays
        const other = { ...logs[0]!, rating: 1 as const, durationMs: 9 };
        expect(await store.importWriter.commit({ logs: [other] })).toEqual({
          logsAdded: 0,
          logsSkipped: 1,
        });
        const stored = await store.importWriter.listLogsByCards([card.id]);
        expect(stored.sort(byAtId)).toEqual([...logs].sort(byAtId));
        expect(await store.importWriter.findDecks([deck.id])).toEqual([deck]);
      });

      it('an invalid last record rejects the whole batch and writes nothing', async () => {
        const deck = deckRec();
        const note = noteRec(deck.id);
        const card = cardRec(note.id);
        const bad = { ...logRec(card.id), rating: 7 } as unknown as ReviewLog;
        await expect(
          store.importWriter.commit({
            decks: [deck],
            notes: [note],
            cards: [card],
            logs: [logRec(card.id), bad],
          }),
        ).rejects.toMatchObject({ code: 'validation' });
        expect(await store.importWriter.findDecks([deck.id])).toEqual([]);
        expect(await store.importWriter.findNotes({ externalIds: [], ids: [note.id] })).toEqual([]);
        expect(await store.importWriter.listCardsByNotes([note.id])).toEqual([]);
        expect(await store.importWriter.listLogsByCards([card.id])).toEqual([]);
      });

      it('a validation error names no card content', async () => {
        const deck = deckRec();
        const secret = { ...noteRec(deck.id), tier: 'TOP-SECRET-TEXT' } as unknown as Note;
        const err = await store.importWriter.commit({ notes: [secret] }).catch((e: unknown) => e);
        expect(
          JSON.stringify({ m: (err as Error).message, d: (err as { details?: unknown }).details }),
        ).not.toContain('TOP-SECRET-TEXT');
      });

      it('softDeleteNotes deletes notes with cards and outgoing links, listNotesByDecks sees only live ones', async () => {
        const deck = await store.decks.create({ parentId: null, name: 'A' });
        const make = () => store.notes.create(baseNote(deck.id), [{ ordinal: 1, key: 'fwd' }]);
        const [gone, stays] = [await make(), await make()];
        const out = await store.links.create({
          fromNoteId: gone.note.id,
          to: { noteId: stays.note.id },
          kind: 'related',
        });
        const w = store.importWriter;
        await w.softDeleteNotes([gone.note.id, newId()]);
        expect((await w.listNotesByDecks([deck.id])).map((n) => n.id)).toEqual([stays.note.id]);
        expect(await store.cards.listByNotes([gone.note.id])).toEqual([]);
        expect(await store.cards.listByNotes([stays.note.id])).toHaveLength(1);
        expect(await store.links.get(out.id)).toBeUndefined();
        expect((await w.listLinksByNotes([gone.note.id])).map((l) => l.id)).toEqual([out.id]);
        expect(await w.listLinksByNotes([stays.note.id])).toEqual([]);
      });

      it('exportReader pages notes and logs completely, each exactly once, in stable order', async () => {
        const deck = deckRec();
        const notes = Array.from({ length: 7 }, (_, i) =>
          noteRec(deck.id, i === 3 ? { deletedAt: '2026-01-05T00:00:00.000Z' } : {}),
        );
        const cards = notes.map((n) => cardRec(n.id));
        // many logs share one instant: pages must split inside that tie without loss or repeat
        const logs = Array.from({ length: 23 }, (_, i) =>
          logRec(cards[i % cards.length]!.id, {
            at: i < 12 ? '2026-01-02T10:00:00.000Z' : `2026-01-0${(i % 5) + 3}T10:00:00.000Z`,
          }),
        );
        await store.importWriter.commit({ decks: [deck], notes, cards, logs });

        const r = store.exportReader;
        const seenNotes: Note[] = [];
        for (let after: string | null = null; ;) {
          const page = await r.pageNotes(after, 3);
          if (page.length === 0) break;
          seenNotes.push(...page);
          after = page.at(-1)!.id;
        }
        expect(seenNotes.map((n) => n.id)).toEqual(notes.map((n) => n.id).sort());
        expect(seenNotes.some((n) => n.deletedAt !== null)).toBe(true);

        for (const size of [1, 5, 10, 100]) {
          const seen: ReviewLog[] = [];
          for (let after: { at: string; id: string } | null = null; ;) {
            const page = await r.pageLogs(after, size);
            if (page.length === 0) break;
            expect(page.length).toBeLessThanOrEqual(size);
            seen.push(...page);
            const last = page.at(-1)!;
            after = { at: last.at, id: last.id };
          }
          expect(seen.map((l) => l.id)).toEqual([...logs].sort(byAtId).map((l) => l.id));
        }
        expect((await r.listCardsByNotes(notes.map((n) => n.id))).length).toBe(7);
      });

      it('exportReader lists decks, presets, sources and media including soft-deleted ones', async () => {
        const live = await store.decks.create({ parentId: null, name: 'Live' });
        const dead = await store.decks.create({ parentId: null, name: 'Dead' });
        await store.decks.softDelete(dead.id);
        const preset = await store.presets.create({ name: 'P', settings: {} });
        await store.presets.softDelete(preset.id);
        const source = await store.sources.create({ short: 'S', title: 'Source' });
        await store.sources.softDelete(source.id);
        const media = await store.media.put(
          { id: newId(), mime: 'image/webp', hash: 'a'.repeat(64) },
          new (globalThis as unknown as { Blob: new (p: string[]) => BlobLike }).Blob(['x']),
        );
        const r = store.exportReader;
        expect((await r.listDecks()).map((d) => d.id).sort()).toEqual([live.id, dead.id].sort());
        expect((await r.listPresets()).map((x) => x.id)).toEqual([preset.id]);
        expect((await r.listSources()).map((x) => x.id)).toEqual([source.id]);
        expect((await r.listMedia()).map((x) => x.id)).toEqual([media.id]);
      });

      it('live queries report a commit', async () => {
        const deck = deckRec();
        const note = noteRec(deck.id);
        const seen: number[] = [];
        const sub = store
          .live(() => store.notes.listByDecks([deck.id]))
          .subscribe({ next: (v) => seen.push(v.length) });
        await vi.waitFor(() => expect(seen).toEqual([0]));
        await store.importWriter.commit({ decks: [deck], notes: [note], cards: [] });
        await vi.waitFor(() => expect(seen.at(-1)).toBe(1));
        sub.unsubscribe();
      });
    });

    describe('settings', () => {
      it('returns a stable device id', async () => {
        const id = await store.settings.getDeviceId();
        expect(await store.settings.getDeviceId()).toBe(id);
      });

      it('keeps the backup reminder setting optional and validated', async () => {
        expect((await store.settings.getUser()).backupReminderDays).toBeUndefined();
        expect(
          (await store.settings.updateUser({ backupReminderDays: 7 })).backupReminderDays,
        ).toBe(7);
        expect(
          (await store.settings.updateUser({ backupReminderDays: 0 })).backupReminderDays,
        ).toBe(0);
        await expect(store.settings.updateUser({ backupReminderDays: -1 })).rejects.toThrow();
        await expect(store.settings.updateUser({ backupReminderDays: 1.5 })).rejects.toThrow();
      });

      it('keeps the time of the last backup (reminder after a backup, ADR 0016 section 6)', async () => {
        expect(await store.settings.getLastBackupAt()).toBeNull();
        await store.settings.setLastBackupAt('2030-01-02T03:04:05.000Z');
        expect(await store.settings.getLastBackupAt()).toBe('2030-01-02T03:04:05.000Z');
        await expect(store.settings.setLastBackupAt('gestern')).rejects.toThrow();
      });

      it('keeps the last import report as a plain record and rejects anything else (ADR 0015 section 10)', async () => {
        expect(await store.settings.getLastImportReport()).toBeNull();
        const report = { at: '2030-01-02T03:04:05.000Z', notes: { created: 3 }, aborted: false };
        await store.settings.setLastImportReport(report);
        expect(await store.settings.getLastImportReport()).toEqual(report);
        await store.settings.setLastImportReport({ notes: { created: 4 } });
        expect(await store.settings.getLastImportReport()).toEqual({ notes: { created: 4 } });
        await expect(
          store.settings.setLastImportReport([] as unknown as Record<string, unknown>),
        ).rejects.toThrow();
      });
    });
  });
}

const T_NOTE = (deckId: string) => ({
  deckId,
  type: 'basic',
  typeVersion: 1,
  fields: { front: 'f', back: 'b' },
  tags: [],
  tier: 'kern' as const,
  sources: [],
});

/** Repositories of ADR 0019 section 1 (glossaries, entries, links, exams, day plans). */
function describeLearningRepos(getStore: () => KarteiStore): void {
  const entry = (glossaryId: string, term = 'Aorta') => ({
    glossaryId,
    term,
    synonyms: [],
    short: 'k',
    sources: [],
  });
  const newNote = async (store: KarteiStore) => {
    const deck = await store.decks.create({ parentId: null, name: 'D' });
    const { note } = await store.notes.create(T_NOTE(deck.id), [{ ordinal: 1, key: 'fwd' }]);
    return { deck, note };
  };

  describe('glossaries and entries (ADR 0019 section 1)', () => {
    it('creates, gets, lists, updates and keeps unknown fields (section 1)', async () => {
      const store = getStore();
      const g = await store.glossaries.create({ name: 'Anatomie', future: { a: 1 } } as never);
      expect(g.deletedAt).toBeNull();
      expect(await store.glossaries.get(g.id)).toEqual(g);
      const u = await store.glossaries.update(g.id, { description: 'd' });
      expect(u).toMatchObject({ name: 'Anatomie', description: 'd', future: { a: 1 } });
      expect(u.updatedAt >= g.updatedAt).toBe(true);
      expect((await store.glossaries.list()).map((x) => x.id)).toEqual([g.id]);
    });

    it('soft-deleted glossaries and entries are missing from get and list (section 1)', async () => {
      const store = getStore();
      const g = await store.glossaries.create({ name: 'A' });
      const h = await store.glossaries.create({ name: 'B' });
      const e = await store.glossaryEntries.create(entry(g.id));
      const e2 = await store.glossaryEntries.create(entry(g.id, 'Vene'));
      await store.glossaryEntries.softDelete(e2.id);
      expect(await store.glossaryEntries.get(e2.id)).toBeUndefined();
      expect((await store.glossaryEntries.list()).map((x) => x.id)).toEqual([e.id]);
      await store.glossaries.softDelete(h.id);
      expect(await store.glossaries.get(h.id)).toBeUndefined();
      expect((await store.glossaries.list()).map((x) => x.id)).toEqual([g.id]);
    });

    it('listByGlossary and listByGlossaries filter by glossary (section 1)', async () => {
      const store = getStore();
      const [g1, g2, g3] = await Promise.all(
        ['1', '2', '3'].map((name) => store.glossaries.create({ name })),
      );
      const a = await store.glossaryEntries.create(entry(g1!.id, 'a1'));
      const b = await store.glossaryEntries.create(entry(g2!.id, 'b1'));
      await store.glossaryEntries.create(entry(g3!.id, 'c1'));
      expect((await store.glossaryEntries.listByGlossary(g1!.id)).map((x) => x.id)).toEqual([a.id]);
      const both = await store.glossaryEntries.listByGlossaries([g1!.id, g2!.id]);
      expect(both.map((x) => x.id).sort()).toEqual([a.id, b.id].sort());
      expect(await store.glossaryEntries.listByGlossaries([])).toEqual([]);
    });

    it('glossaries.softDelete cascades to the entries of that glossary only (section 1)', async () => {
      const store = getStore();
      const g = await store.glossaries.create({ name: 'A' });
      const other = await store.glossaries.create({ name: 'B' });
      const e = await store.glossaryEntries.create(entry(g.id));
      const keep = await store.glossaryEntries.create(entry(other.id));
      await store.glossaries.softDelete(g.id);
      expect(await store.glossaryEntries.get(e.id)).toBeUndefined();
      expect(await store.glossaryEntries.listByGlossary(g.id)).toEqual([]);
      expect((await store.glossaryEntries.list()).map((x) => x.id)).toEqual([keep.id]);
    });

    it('rejects update and delete of unknown or deleted records (section 1)', async () => {
      const store = getStore();
      const g = await store.glossaries.create({ name: 'A' });
      await store.glossaries.softDelete(g.id);
      await expect(store.glossaries.update(g.id, { name: 'x' })).rejects.toBeDefined();
      await expect(store.glossaries.softDelete(g.id)).rejects.toBeDefined();
      await expect(store.glossaryEntries.update(newId(), { term: 'x' })).rejects.toBeDefined();
      await expect(store.glossaryEntries.softDelete(newId())).rejects.toBeDefined();
    });
  });

  describe('links (ADR 0019 sections 1 and 3)', () => {
    it('creates, updates and lists links with unknown fields kept (section 1)', async () => {
      const store = getStore();
      const a = await newNote(store);
      const b = await newNote(store);
      const l = await store.links.create({
        fromNoteId: a.note.id,
        to: { noteId: b.note.id },
        kind: 'seeAlso',
        future: 1,
      } as never);
      expect(await store.links.get(l.id)).toEqual(l);
      const u = await store.links.update(l.id, { kind: 'causeOf', note: 'x' });
      expect(u).toMatchObject({ kind: 'causeOf', note: 'x', future: 1 });
      expect((await store.links.list()).map((x) => x.id)).toEqual([l.id]);
    });

    it('listFrom, listTo, listToDeck and listToTag find the right links (section 3)', async () => {
      const store = getStore();
      const a = await newNote(store);
      const b = await newNote(store);
      const toNote = await store.links.create({
        fromNoteId: a.note.id,
        to: { noteId: b.note.id },
        kind: 'seeAlso',
      });
      const toDeck = await store.links.create({
        fromNoteId: a.note.id,
        to: { deckId: b.deck.id },
        kind: 'relevantFor',
      });
      const toTag = await store.links.create({
        fromNoteId: b.note.id,
        to: { tag: 'Herz' },
        kind: 'relevantFor',
      });
      const ids = (ls: { id: string }[]) => ls.map((x) => x.id).sort();
      expect(ids(await store.links.listFrom(a.note.id))).toEqual(ids([toNote, toDeck]));
      expect(ids(await store.links.listFrom(b.note.id))).toEqual([toTag.id]);
      // back references are read, not stored: b sees the link a made
      expect(ids(await store.links.listTo(b.note.id))).toEqual([toNote.id]);
      expect(await store.links.listTo(a.note.id)).toEqual([]);
      expect(ids(await store.links.listToDeck(b.deck.id))).toEqual([toDeck.id]);
      expect(ids(await store.links.listToTag('Herz'))).toEqual([toTag.id]);
      expect(await store.links.listToTag('Lunge')).toEqual([]);
    });

    it('a soft-deleted link is missing from every list and lookup (section 1)', async () => {
      const store = getStore();
      const a = await newNote(store);
      const b = await newNote(store);
      const l = await store.links.create({
        fromNoteId: a.note.id,
        to: { noteId: b.note.id },
        kind: 'seeAlso',
      });
      await store.links.softDelete(l.id);
      expect(await store.links.get(l.id)).toBeUndefined();
      expect(await store.links.list()).toEqual([]);
      expect(await store.links.listFrom(a.note.id)).toEqual([]);
      expect(await store.links.listTo(b.note.id)).toEqual([]);
      await expect(store.links.softDelete(l.id)).rejects.toBeDefined();
    });

    it('notes.softDelete soft-deletes outgoing links, incoming ones stay (section 1)', async () => {
      const store = getStore();
      const a = await newNote(store);
      const b = await newNote(store);
      const out = await store.links.create({
        fromNoteId: a.note.id,
        to: { noteId: b.note.id },
        kind: 'seeAlso',
      });
      const incoming = await store.links.create({
        fromNoteId: b.note.id,
        to: { noteId: a.note.id },
        kind: 'causeOf',
      });
      await store.notes.softDelete(a.note.id);
      expect(await store.links.get(out.id)).toBeUndefined();
      expect(await store.links.listTo(b.note.id)).toEqual([]);
      expect((await store.links.get(incoming.id))?.id).toBe(incoming.id);
      // the deleted note stays a target, the caller filters it when displaying
      expect((await store.links.listTo(a.note.id)).map((x) => x.id)).toEqual([incoming.id]);
    });

    it('decks.softDelete cascades through notes to their outgoing links (section 1)', async () => {
      const store = getStore();
      const a = await newNote(store);
      const l = await store.links.create({
        fromNoteId: a.note.id,
        to: { tag: 't' },
        kind: 'seeAlso',
      });
      await store.decks.softDelete(a.deck.id);
      expect(await store.links.get(l.id)).toBeUndefined();
    });
  });

  describe('exams (ADR 0019 sections 1 and 6)', () => {
    const exam = (over: object = {}) => ({
      name: 'Klausur',
      date: '2027-02-01',
      scope: { deckIds: [], tags: ['Herz'] },
      targetRetention: 0.9,
      ...over,
    });

    it('creates, updates, lists and soft-deletes with tags and shortTerm kept (section 6)', async () => {
      const store = getStore();
      const e = await store.exams.create(exam({ shortTerm: true }));
      expect(await store.exams.get(e.id)).toEqual(e);
      expect(e).toMatchObject({ shortTerm: true, scope: { tags: ['Herz'] } });
      const u = await store.exams.update(e.id, { name: 'Neu', shortTerm: false });
      expect(u).toMatchObject({ name: 'Neu', shortTerm: false });
      expect((await store.exams.list()).map((x) => x.id)).toEqual([e.id]);
      await store.exams.softDelete(e.id);
      expect(await store.exams.get(e.id)).toBeUndefined();
      expect(await store.exams.list()).toEqual([]);
      await expect(store.exams.update(e.id, { name: 'x' })).rejects.toBeDefined();
    });
  });

  describe('dayPlans (ADR 0019 section 1)', () => {
    const plan = (date: string, kind = 'normal', minutes = 30) => ({ date, kind, minutes });

    it('getForDate, list and listRange return one record per date in range (section 1)', async () => {
      const store = getStore();
      await store.dayPlans.create(plan('2027-03-02'));
      await store.dayPlans.create(plan('2027-03-01', 'short', 15));
      await store.dayPlans.create(plan('2027-03-09'));
      expect((await store.dayPlans.getForDate('2027-03-01'))?.kind).toBe('short');
      expect(await store.dayPlans.getForDate('2027-04-01')).toBeUndefined();
      expect((await store.dayPlans.list()).map((p) => p.date)).toEqual([
        '2027-03-01',
        '2027-03-02',
        '2027-03-09',
      ]);
      expect(
        (await store.dayPlans.listRange('2027-03-01', '2027-03-02')).map((p) => p.date),
      ).toEqual(['2027-03-01', '2027-03-02']);
    });

    it('create for an existing date writes into that record instead of adding one (section 1)', async () => {
      const store = getStore();
      const a = await store.dayPlans.create(plan('2027-03-01'));
      const b = await store.dayPlans.create(plan('2027-03-01', 'none', 0));
      expect(b.id).toBe(a.id);
      expect(await store.dayPlans.list()).toHaveLength(1);
      expect(await store.dayPlans.getForDate('2027-03-01')).toMatchObject({
        kind: 'none',
        minutes: 0,
      });
    });

    it('softDelete removes the date from reads (section 1)', async () => {
      const store = getStore();
      const a = await store.dayPlans.create(plan('2027-03-01'));
      await store.dayPlans.softDelete(a.id);
      expect(await store.dayPlans.getForDate('2027-03-01')).toBeUndefined();
      expect(await store.dayPlans.listRange('2027-03-01', '2027-03-31')).toEqual([]);
      await expect(store.dayPlans.update(a.id, { minutes: 5 })).rejects.toBeDefined();
    });
  });
}
