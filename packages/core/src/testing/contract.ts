import { beforeEach, describe, expect, it, vi } from 'vitest';
import { cardIdFor, newId } from '../ids.js';
import { scheduleEquals, type BlobLike, type KarteiStore } from '../repository.js';
import type { CardSchedule, ReviewLog } from '../schema/entities.js';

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
export function describeKarteiStoreContract(createStore: () => Promise<KarteiStore>): void {
  describe('KarteiStore contract', () => {
    let store: KarteiStore;
    beforeEach(async () => {
      store = await createStore();
      return () => store.close();
    });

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
    });

    describe('onFatal', () => {
      it('returns an unsubscribe function', () => {
        const off = store.onFatal(() => undefined);
        expect(typeof off).toBe('function');
        off();
      });
    });

    describe('settings', () => {
      it('returns a stable device id', async () => {
        const id = await store.settings.getDeviceId();
        expect(await store.settings.getDeviceId()).toBe(id);
      });
    });
  });
}
