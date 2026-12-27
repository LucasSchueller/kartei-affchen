import { describe, expect, it } from 'vitest';
import { recomputeSchedule } from '@kartei/scheduler';
import { createSyncTriggers } from './triggers.js';
import {
  DAY,
  HOUR,
  MIN,
  World,
  expectedSchedule,
  flush,
  makeDevice,
  newServer,
  review,
  seedDeck,
  type Device,
} from './harness.test-util.js';
import { newId } from '@kartei/core';
import {
  ManualTimers,
  createFakeTusServer,
  createGeneratedBlob,
  createMemoryTransport,
  sha256Hex,
} from './testing.js';
import {
  createMediaDownloader,
  createMediaUploader,
  createSyncEngine,
  mediaUploadQueueFromRepo,
  type SyncEngineDeps,
} from './index.js';

const specs = (n: number) =>
  Array.from({ length: n }, (_, i) => ({ ordinal: i + 1, key: `c${i + 1}` }));

const NOTE_INPUT = {
  type: 'basic',
  typeVersion: 1,
  fields: { Vorderseite: 'v', Rückseite: 'r' },
  tags: [],
  tier: 'kern' as const,
  sources: [],
};

async function ok(d: Device) {
  const o = await d.engine.syncNow();
  expect(o.kind).toBe('ok');
  return o;
}

describe('scenario 8 (ADR 0017 section 13): review logs of two devices', () => {
  it.each([
    ['A then B then A', 'ab'],
    ['B then A then B', 'ba'],
  ])('keeps all logs and the same schedule everywhere, order %s', async (_name, order) => {
    const world = new World();
    const server = newServer(world);
    const a = makeDevice(world, server);
    const b = makeDevice(world, server);
    const { cards } = await seedDeck(a, 3);
    await ok(a);
    await ok(b);
    const [cardA, cardB, cardC] = cards.map((c) => c.id) as [string, string, string];

    // both offline: A rates card A and C, B rates card B and C (C at a later time)
    const t = world.t;
    const logs = [
      await review(a, cardA, 3, t + 1 * MIN),
      await review(a, cardC, 4, t + 2 * MIN),
      await review(b, cardB, 2, t + 3 * MIN),
      await review(b, cardC, 1, t + 4 * MIN),
    ];
    expect((await a.store.cards.get(cardC))!.schedule).not.toEqual(
      (await b.store.cards.get(cardC))!.schedule,
    );

    world.t += 10 * MIN;
    const [first, second] = order === 'ab' ? [a, b] : [b, a];
    await ok(first);
    await ok(second);
    await ok(first);

    expect(
      server
        .getLogs()
        .map((l) => l.id)
        .sort(),
    ).toEqual(logs.map((l) => l.id).sort());
    for (const d of [a, b]) {
      for (const id of [cardA, cardB, cardC]) {
        const all = await d.store.reviews.listByCard(id);
        expect(all.length).toBe(logs.filter((l) => l.cardId === id).length);
        const stored = (await d.store.cards.get(id))!.schedule;
        expect(stored).toEqual(await recomputeSchedule(id, all));
      }
    }
    const sa = (await a.store.cards.get(cardC))!.schedule;
    expect(sa).toEqual((await b.store.cards.get(cardC))!.schedule);
    expect(sa.reps).toBe(2);
    expect(await a.store.sync.outboxSize()).toBe(0);
    expect(await b.store.sync.outboxSize()).toBe(0);
  });

  it('a card that arrives through sync gets its schedule recomputed from its logs', async () => {
    const world = new World();
    const server = newServer(world);
    const a = makeDevice(world, server);
    const b = makeDevice(world, server);
    const { cards } = await seedDeck(a, 1);
    const id = cards[0]!.id;
    await review(a, id, 3, world.t + MIN);
    await review(a, id, 3, world.t + 2 * MIN);
    await ok(a);
    await ok(b);
    expect((await b.store.cards.get(id))!.schedule).toEqual(await expectedSchedule(b, id));
    expect((await b.store.cards.get(id))!.schedule.reps).toBe(2);
    // applying remote data does not queue anything (ADR 0017 section 5)
    expect(await b.store.sync.outboxSize()).toBe(0);
  });
});

describe('scenario 9 (ADR 0017 section 13): note per field, wrong clock', () => {
  async function setup(skewB: number) {
    const world = new World();
    const server = newServer(world);
    const a = makeDevice(world, server);
    const b = makeDevice(world, server, { skewMs: skewB });
    const { note } = await seedDeck(a, 1);
    await ok(a);
    await ok(b);
    return { world, server, a, b, noteId: note.id };
  }
  const front = async (d: Device, id: string) =>
    (await d.store.notes.get(id))!.fields['Vorderseite'];

  it('front on A and tags on B both survive', async () => {
    const { world, a, b, noteId } = await setup(0);
    world.t += MIN;
    await a.store.notes.update(
      noteId,
      { fields: { Vorderseite: 'neu', Rückseite: 'r0' } },
      specs(1),
    );
    await b.store.notes.update(noteId, { tags: ['x'] }, specs(1));
    await ok(a);
    await ok(b);
    await ok(a);
    for (const d of [a, b]) {
      const n = (await d.store.notes.get(noteId))!;
      expect(n.fields['Vorderseite']).toBe('neu');
      expect(n.tags).toEqual(['x']);
    }
  });

  it('device clock one hour behind: hello measures the offset and B still wins a later edit', async () => {
    const { world, server, a, b, noteId } = await setup(-HOUR);
    expect((await b.store.sync.getState())!.clockOffsetMs).toBeGreaterThan(HOUR - 5000);
    world.t += 10 * MIN;
    await a.store.notes.update(
      noteId,
      { fields: { Vorderseite: 'A2', Rückseite: 'r0' } },
      specs(1),
    );
    await ok(a); // pushed, B has not seen it
    world.t += 5 * MIN;
    await b.store.notes.update(
      noteId,
      { fields: { Vorderseite: 'B2', Rückseite: 'r0' } },
      specs(1),
    );
    await ok(b);
    await ok(a);
    expect(await front(a, noteId)).toBe('B2');
    expect(await front(b, noteId)).toBe('B2');
    expect(server.getRecord('notes', noteId)!.fields).toMatchObject({ Vorderseite: 'B2' });
  });

  it('control: without the correction the slow device loses its later edit', async () => {
    const { world, a, b, noteId } = await setup(-HOUR);
    await b.store.sync.setState({ ...(await b.store.sync.getState())!, clockOffsetMs: 0 });
    world.t += 10 * MIN;
    await a.store.notes.update(
      noteId,
      { fields: { Vorderseite: 'A2', Rückseite: 'r0' } },
      specs(1),
    );
    await ok(a);
    world.t += 5 * MIN;
    await b.store.notes.update(
      noteId,
      { fields: { Vorderseite: 'B2', Rückseite: 'r0' } },
      specs(1),
    );
    await ok(b);
    await ok(a);
    expect(await front(a, noteId)).toBe('A2');
    expect(await front(b, noteId)).toBe('A2');
  });

  it('device clock one hour ahead: the later real edit of A wins although B stamps "later"', async () => {
    const { world, server, a, b, noteId } = await setup(HOUR);
    expect((await b.store.sync.getState())!.clockOffsetMs).toBeLessThan(-(HOUR - 5000));
    world.t += 10 * MIN;
    await b.store.notes.update(
      noteId,
      { fields: { Vorderseite: 'B2', Rückseite: 'r0' } },
      specs(1),
    );
    await ok(b); // pushed, A has not seen it
    world.t += 5 * MIN;
    await a.store.notes.update(
      noteId,
      { fields: { Vorderseite: 'A2', Rückseite: 'r0' } },
      specs(1),
    );
    await ok(a);
    await ok(b);
    expect(await front(a, noteId)).toBe('A2');
    expect(await front(b, noteId)).toBe('A2');
    expect(server.getRecord('notes', noteId)!.fields).toMatchObject({ Vorderseite: 'A2' });
  });

  it('control: without the correction the fast device wins although its edit was earlier', async () => {
    const { world, a, b, noteId } = await setup(HOUR);
    await b.store.sync.setState({ ...(await b.store.sync.getState())!, clockOffsetMs: 0 });
    world.t += 10 * MIN;
    await b.store.notes.update(
      noteId,
      { fields: { Vorderseite: 'B2', Rückseite: 'r0' } },
      specs(1),
    );
    await ok(b);
    world.t += 5 * MIN;
    await a.store.notes.update(
      noteId,
      { fields: { Vorderseite: 'A2', Rückseite: 'r0' } },
      specs(1),
    );
    await ok(a);
    await ok(b);
    expect(await front(a, noteId)).toBe('B2');
  });

  it('a clock offset below 2 s is ignored', async () => {
    const { b } = await setup(-1500);
    expect((await b.store.sync.getState())!.clockOffsetMs).toBe(0);
  });
});

describe('scenario 10 (ADR 0017 section 13): three days offline', () => {
  it('keeps working offline, backoff stays within 15 min, then syncs without intervention', async () => {
    const world = new World();
    const server = newServer(world);
    const a = makeDevice(world, server, { engine: { random: () => 0.999999 } });
    const other = makeDevice(world, server);
    const tus = createFakeTusServer({ offline: () => a.offline.value });
    const img = createGeneratedBlob(20 * 1024, 5);
    const imgHash = await sha256Hex(img.bytes(0, img.size));
    const { cards, note, deck } = await seedDeck(a, 2);
    await ok(a);
    await ok(other);
    const triggers = createSyncTriggers({
      request: (r) => a.engine.request(r),
      timers: a.timers,
    });
    triggers.start();
    await flush();

    a.offline.value = true;
    const delays: number[] = [];
    let lastRetry: number | null = null;
    a.engine.subscribe((s) => {
      if (s.nextRetryAt !== null && s.nextRetryAt !== lastRetry) {
        lastRetry = s.nextRetryAt;
        delays.push(s.nextRetryAt - a.clock());
      }
    });

    const step = 5 * MIN;
    const steps = (3 * DAY) / step;
    const pendingSamples: number[] = [];
    const mediaId = newId();
    for (let i = 0; i < steps; i++) {
      world.t += step;
      if (i % 24 === 0) {
        await review(a, cards[i % 2]!.id, 3, world.t);
        await a.store.notes.update(
          note.id,
          { fields: { Vorderseite: `edit ${i}`, Rückseite: 'r0' } },
          specs(2),
        );
      }
      if (i === 100)
        await a.store.media.put(
          { id: mediaId, mime: 'image/png', hash: imgHash },
          Object.assign(img, { arrayBuffer: () => img.slice(0, img.size).arrayBuffer() }),
        );
      await a.timers.advance(step);
      await flush();
      if (i % 72 === 0) pendingSamples.push(await a.store.sync.outboxSize());
    }
    expect(delays.length).toBeGreaterThan(10);
    expect(Math.max(...delays)).toBeLessThanOrEqual(15 * MIN);
    // the cap is reached (the delay does not grow past it, and does not stay tiny)
    expect(Math.max(...delays)).toBeGreaterThan(14 * MIN);
    for (let i = 1; i < pendingSamples.length; i++)
      expect(pendingSamples[i]).toBeGreaterThanOrEqual(pendingSamples[i - 1]!);
    expect(pendingSamples.at(-1)).toBeGreaterThan(5);
    expect(server.getLogs()).toHaveLength(0);
    expect(a.engine.getStatus().status).toBe('retrying');
    // the blob upload cannot run offline and stays queued
    const uploader = createMediaUploader({
      baseUrl: '',
      fetch: tus.fetch,
      accountId: 'account-1',
      queue: mediaUploadQueueFromRepo(a.store.media),
      chunkSize: 8 * 1024,
      now: () => world.t,
      random: () => 0.5,
    });
    expect((await uploader.run()).uploaded).toBe(0);
    expect(tus.files.size).toBe(0);

    // the network returns; no manual action, only the running timers
    a.offline.value = false;
    await a.timers.advance(16 * MIN);
    await flush();
    expect(a.engine.getStatus()).toMatchObject({ status: 'idle', failures: 0, pending: 0 });
    expect(await a.store.sync.outboxSize()).toBe(0);
    expect(server.getLogs().length).toBe(Math.ceil(steps / 24));
    expect(server.getRecord('media', mediaId)).toMatchObject({ hash: imgHash });
    // blob upload after the offline phase (past the retry delay of the failed attempt)
    world.t += HOUR;
    expect((await uploader.run()).uploaded).toBe(1);
    expect(tus.files.get(imgHash)).toEqual(img.bytes(0, img.size));
    expect(server.getRecord('decks', deck.id)).toBeDefined();

    await ok(other);
    expect((await other.store.notes.get(note.id))!.fields['Vorderseite']).toMatch(/^edit /);
    expect((await other.store.media.get(mediaId))?.hash).toBe(imgHash);
    // the second device has the record but not the blob until it prefetches
    expect(await other.store.media.getBlob(mediaId)).toBeUndefined();
    const downloader = createMediaDownloader({
      baseUrl: '',
      fetch: tus.fetch,
      accountId: 'account-1',
      repo: other.store.media,
    });
    expect(await downloader.prefetchAll()).toEqual({ loaded: 1, pending: 0 });
    const got = await other.store.media.getBlob(mediaId);
    expect(new Uint8Array(await got!.arrayBuffer())).toEqual(img.bytes(0, img.size));
    triggers.stop();
    a.engine.stop();
  });
});

describe('scenario 11 (ADR 0017 sections 9, 13): backup restored on the server', () => {
  async function setup() {
    const world = new World();
    const server = newServer(world);
    const a = makeDevice(world, server);
    const b = makeDevice(world, server);
    const { cards, deck } = await seedDeck(a, 2);
    await review(a, cards[0]!.id, 3, world.t + MIN);
    await ok(a);
    await ok(b);
    const snapshot = server.snapshot();
    world.t += HOUR;
    // after the backup: B pushes more, then the server is rolled back
    const bLog1 = await review(b, cards[1]!.id, 3, world.t);
    await b.store.decks.update(deck.id, { name: 'Renamed by B' });
    await ok(b);
    expect(server.getLogs()).toHaveLength(2);
    server.restore(snapshot);
    expect(server.getLogs()).toHaveLength(1);
    return { world, server, a, b, cards, deck, bLog1 };
  }

  it('hello reports dataLoss, the engine pauses (no auto restore), learning continues', async () => {
    const { world, server, b, cards, bLog1 } = await setup();
    const out = await b.engine.syncNow();
    expect(out.kind).toBe('dataLoss');
    expect(b.engine.getStatus().status).toBe('dataLoss');
    expect((await b.store.sync.getState())!.status).toBe('dataLoss');
    expect(server.getLogs().map((l) => l.id)).not.toContain(bLog1.id);
    // still paused on the next request, without a push
    b.calls.length = 0;
    expect((await b.engine.syncNow()).kind).toBe('dataLoss');
    expect(b.calls).toHaveLength(0);
    // the learning surface keeps working
    await review(b, cards[0]!.id, 2, world.t + MIN);
  });

  it('restoring from the device makes the server the union of snapshot and device', async () => {
    const { world, server, a, b, cards, deck, bLog1 } = await setup();
    expect((await b.engine.syncNow()).kind).toBe('dataLoss');
    const later = await review(b, cards[0]!.id, 2, world.t + MIN);
    expect((await b.engine.restoreServerFromDevice()).kind).toBe('ok');
    const ids = server.getLogs().map((l) => l.id);
    expect(ids).toHaveLength(3);
    expect(ids).toEqual(expect.arrayContaining([bLog1.id, later.id]));
    expect(server.getRecord('decks', deck.id)).toMatchObject({ name: 'Renamed by B' });
    expect(b.engine.getStatus().status).toBe('idle');
    // a second device receives everything and agrees on the schedule
    await ok(a);
    expect((await a.store.decks.get(deck.id))!.name).toBe('Renamed by B');
    for (const c of cards) {
      expect((await a.store.cards.get(c.id))!.schedule).toEqual(await expectedSchedule(a, c.id));
      expect((await a.store.cards.get(c.id))!.schedule).toEqual(
        (await b.store.cards.get(c.id))!.schedule,
      );
    }
    // restoring again is idempotent
    const before = JSON.stringify(server.snapshot().records);
    expect((await b.engine.restoreServerFromDevice()).kind).toBe('ok');
    expect(server.getLogs()).toHaveLength(3);
    expect(JSON.stringify(server.snapshot().records)).toBe(before);
  });

  it('restoring offers images again that were already uploaded, the media folder is old too', async () => {
    const { server, b } = await setup();
    const img = createGeneratedBlob(1024, 7);
    const hash = await sha256Hex(img.bytes(0, img.size));
    await b.store.media.put(
      { id: newId(), mime: 'image/png', hash },
      Object.assign(img, { arrayBuffer: () => img.slice(0, img.size).arrayBuffer() }),
    );
    await b.store.media.markUploaded([hash]);
    expect(await b.store.media.listDueUploads(Number.MAX_SAFE_INTEGER, 10)).toEqual([]);
    expect((await b.engine.syncNow()).kind).toBe('dataLoss');
    expect((await b.engine.restoreServerFromDevice()).kind).toBe('ok');
    expect(server.getLogs()).toHaveLength(2);
    const due = await b.store.media.listDueUploads(Number.MAX_SAFE_INTEGER, 10);
    expect(due.map((d) => d.hash)).toEqual([hash]);
  });

  it('"ignore" pulls everything again and uploads nothing', async () => {
    const { server, b, bLog1 } = await setup();
    expect((await b.engine.syncNow()).kind).toBe('dataLoss');
    expect((await b.engine.ignoreDataLoss()).kind).toBe('ok');
    expect(server.getLogs().map((l) => l.id)).not.toContain(bLog1.id);
    expect(b.engine.getStatus().status).toBe('idle');
    expect((await b.engine.syncNow()).kind).toBe('ok');
  });

  it('a server with a new instance id is dataLoss too, and a restore refills it', async () => {
    const world = new World();
    const oldServer = newServer(world);
    const a = makeDevice(world, oldServer);
    const { cards } = await seedDeck(a, 1);
    await review(a, cards[0]!.id, 3, world.t + MIN);
    await ok(a);
    const fresh = newServer(world);
    const a2 = makeDevice(world, fresh, { engine: { store: a.store } });
    expect((await a2.engine.syncNow()).kind).toBe('dataLoss');
    expect((await a2.engine.restoreServerFromDevice()).kind).toBe('ok');
    expect(fresh.getLogs()).toHaveLength(1);
    expect(fresh.getRecord('cards', cards[0]!.id)).toBeDefined();
  });
});

describe('losses found in the audit of December 2026', () => {
  it('signing in on a second device keeps the settings of the account', async () => {
    const world = new World();
    const server = newServer(world);
    const a = makeDevice(world, server);
    await a.store.settings.updateUser({ dayStartHour: 6, timezone: 'Europe/Berlin' });
    await ok(a);
    world.t += DAY;
    const b = makeDevice(world, server);
    // an unrelated setting changed before the sign-in must not drag the defaults along
    await b.store.settings.updateUser({ backupReminderDays: 14 });
    await ok(b);
    world.t += MIN;
    await ok(a);
    for (const d of [a, b])
      expect(await d.store.settings.getUser()).toMatchObject({
        dayStartHour: 6,
        timezone: 'Europe/Berlin',
        backupReminderDays: 14,
      });
  });

  it('an app closed between a pull and the recompute catches up with the next sync', async () => {
    const world = new World();
    const server = newServer(world);
    const a = makeDevice(world, server);
    const { cards } = await seedDeck(a, 1);
    const card = cards[0]!.id;
    await review(a, card, 3, world.t);
    await ok(a);
    const b = makeDevice(world, server);
    const engine = (recompute: SyncEngineDeps['recompute']) =>
      createSyncEngine({
        store: b.store,
        transport: createMemoryTransport(server),
        clock: b.clock,
        recompute,
        accountId: 'account-1',
        timers: new ManualTimers(),
        random: () => 0.5,
      });
    let reached!: () => void;
    const started = new Promise<void>((r) => (reached = r));
    void engine(() => {
      reached();
      return new Promise(() => undefined); // the app is gone
    }).syncNow();
    await started;
    expect((await engine(recomputeSchedule).syncNow()).kind).toBe('ok');
    expect((await b.store.cards.get(card))!.schedule).toEqual(await expectedSchedule(b, card));
    expect((await b.store.cards.get(card))!.schedule.reps).toBe(1);
  });

  it('a rating given while the same card is recomputed counts', async () => {
    const world = new World();
    const server = newServer(world);
    const a = makeDevice(world, server);
    const { cards } = await seedDeck(a, 1);
    const card = cards[0]!.id;
    await ok(a);
    let during: (() => Promise<unknown>) | null = null;
    const b = makeDevice(world, server, {
      engine: {
        recompute: async (id, logs) => {
          const result = await recomputeSchedule(id, logs);
          const act = during;
          during = null;
          await act?.();
          return result;
        },
      },
    });
    await ok(b);
    await review(a, card, 3, world.t);
    await ok(a);
    world.t += MIN;
    during = () => review(b, card, 1, world.t);
    await ok(b);
    expect((await b.store.cards.get(card))!.schedule).toEqual(await expectedSchedule(b, card));
    expect(await b.store.reviews.listByCard(card)).toHaveLength(2);
  });

  it.each([
    ['still known as deleted', 0],
    ['removed for good', 91],
  ])('cards added to a deck another device deleted stay reachable (deck %s)', async (_n, days) => {
    const world = new World();
    const server = newServer(world);
    const a = makeDevice(world, server);
    const b = makeDevice(world, server, { engine: { goneDeckName: 'Wiederhergestellt' } });
    const { deck, note } = await seedDeck(a, 1);
    await ok(a);
    await ok(b);
    // b is offline and adds a note while a deletes the deck
    const added = await b.store.notes.create({ ...NOTE_INPUT, deckId: deck.id }, specs(1));
    world.t += MIN;
    await a.store.decks.softDelete(deck.id);
    await ok(a);
    world.t += days * DAY + MIN;
    if (days > 0) expect(server.purgeDeleted(90)).toBeGreaterThan(0);
    await ok(b);
    await ok(a);
    for (const d of [a, b]) {
      expect((await d.store.decks.get(deck.id))?.name).toBe(days ? 'Wiederhergestellt' : 'Deck');
      expect(await d.store.notes.get(added.note.id)).toBeDefined();
      // what the other device deleted knowingly stays deleted
      expect(await d.store.notes.get(note.id)).toBeUndefined();
    }
  });

  it('a deleted deck stays deleted while its notes arrive in several packets', async () => {
    const world = new World();
    const server = newServer(world);
    const a = makeDevice(world, server, { engine: { batchSize: 2 } });
    const b = makeDevice(world, server);
    const { deck } = await seedDeck(a, 1);
    for (let i = 0; i < 4; i++)
      await a.store.notes.create({ ...NOTE_INPUT, deckId: deck.id }, specs(1));
    await ok(a);
    await ok(b);
    await a.store.decks.softDelete(deck.id);
    const marks = await a.store.sync.outboxMarks();
    expect(marks.at(-1)).toMatchObject({ t: 'decks', id: deck.id });
    await ok(a);
    await ok(b);
    expect(await b.store.decks.get(deck.id)).toBeUndefined();
    expect(await b.store.sync.outboxSize()).toBe(0);
  });

  it('a deck restored on one device after the final removal comes back everywhere', async () => {
    const world = new World();
    const server = newServer(world);
    const a = makeDevice(world, server);
    const b = makeDevice(world, server);
    const { deck, note } = await seedDeck(a, 1);
    const [kept] = await a.store.importWriter.findNotes({ externalIds: [], ids: [note.id] });
    await ok(a);
    await ok(b);
    await a.store.decks.softDelete(deck.id);
    await ok(a);
    await ok(b);
    world.t += 91 * DAY;
    expect(server.purgeDeleted(90)).toBeGreaterThan(0);
    // `a` has not heard of the removal yet and brings deck and note back, like an import does
    const at = new Date(world.t).toISOString();
    await a.store.importWriter.commit({
      decks: [{ ...deck, deletedAt: null, updatedAt: at }],
      notes: [{ ...kept!, deletedAt: null, updatedAt: at }],
    });
    await ok(a);
    world.t += MIN;
    await ok(a);
    await ok(b);
    for (const d of [a, b]) {
      expect(await d.store.decks.get(deck.id)).toMatchObject({ name: 'Deck' });
      expect((await d.store.notes.get(note.id))?.fields).toEqual(note.fields);
    }
  });

  it('a note that is too big waits, and arrives completely once it is shortened', async () => {
    const world = new World();
    const server = newServer(world);
    const a = makeDevice(world, server);
    const b = makeDevice(world, server);
    const { note } = await seedDeck(a, 1);
    await ok(a);
    const long = { Vorderseite: 'x'.repeat(1_100_000), Rückseite: 'r1' };
    await a.store.notes.update(note.id, { fields: long, tags: ['neu'] }, specs(1));
    const fresh = await a.store.notes.create(
      { ...NOTE_INPUT, deckId: note.deckId, fields: long },
      [],
    );
    await ok(a);
    expect(a.engine.getStatus()).toMatchObject({ refused: 2, pending: 2 });
    for (const id of [note.id, fresh.note.id])
      await a.store.notes.update(id, { fields: { ...long, Vorderseite: 'kurz' } }, []);
    await ok(a);
    await ok(b);
    expect(a.engine.getStatus()).toMatchObject({ refused: 0, pending: 0 });
    expect(await b.store.notes.get(note.id)).toMatchObject({
      tags: ['neu'],
      fields: { Vorderseite: 'kurz', Rückseite: 'r1' },
    });
    expect(await b.store.notes.get(fresh.note.id)).toBeDefined();
  });

  it('many notes that are too big neither hold up the others nor get uploaded', async () => {
    const world = new World();
    const a = makeDevice(world, newServer(world), { engine: { batchSize: 10 } });
    const { deck } = await seedDeck(a, 1);
    await ok(a);
    const fields = { Vorderseite: 'x'.repeat(1_100_000), Rückseite: 'r' };
    for (let i = 0; i < 25; i++)
      await a.store.notes.create({ ...NOTE_INPUT, deckId: deck.id, fields }, []);
    for (let i = 0; i < 30; i++) await a.store.notes.create({ ...NOTE_INPUT, deckId: deck.id }, []);
    a.calls.length = 0;
    await ok(a);
    expect(a.engine.getStatus()).toMatchObject({ refused: 25, pending: 25 });
    const pushes = a.calls.filter((c) => c.method === 'push');
    expect(pushes.reduce((n, c) => n + c.items, 0)).toBe(30);
  });

  it('deleting a note that grew too big offline still reaches the other devices', async () => {
    const world = new World();
    const server = newServer(world);
    const a = makeDevice(world, server);
    const b = makeDevice(world, server);
    const { deck, note } = await seedDeck(a, 1);
    await ok(a);
    await ok(b);
    const fields = { Vorderseite: 'x'.repeat(1_100_000), Rückseite: 'r' };
    await a.store.notes.update(note.id, { fields }, specs(1));
    // never known to the server: nothing to delete there either
    await a.store.notes.create({ ...NOTE_INPUT, deckId: deck.id, fields }, []);
    await a.store.decks.softDelete(deck.id);
    await ok(a);
    await ok(b);
    await ok(a);
    expect(a.engine.getStatus()).toMatchObject({ refused: 0, pending: 0 });
    for (const d of [a, b]) {
      expect(await d.store.notes.get(note.id)).toBeUndefined();
      expect(await d.store.decks.get(deck.id)).toBeUndefined();
    }
  });
});
