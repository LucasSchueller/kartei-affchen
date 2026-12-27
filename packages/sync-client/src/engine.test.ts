import { describe, expect, it, vi } from 'vitest';
import { recomputeSchedule } from '@kartei/scheduler';
import type { PushRequest } from '@kartei/sync-protocol';
import { SyncServerError } from '@kartei/sync-protocol/testing';
import { BACKOFF_CAP_MS, backoffDelay } from './backoff.js';
import type { SyncProblem } from './engine.js';
import { SyncTransportError } from './transport.js';
import { createSyncTriggers } from './triggers.js';
import { ManualTimers } from './testing.js';
import {
  DAY,
  MIN,
  World,
  flush,
  makeDevice,
  newServer,
  review,
  expectedSchedule,
  seedDeck,
} from './harness.test-util.js';

describe('backoff (ADR 0017 section 12)', () => {
  it('uses full jitter below 5 s * 2^n', () => {
    expect(backoffDelay(0, () => 0)).toBe(0);
    expect(backoffDelay(0, () => 0.999999)).toBeLessThan(5_000);
    expect(backoffDelay(3, () => 0.999999)).toBeLessThan(40_000);
    expect(backoffDelay(3, () => 0.999999)).toBeGreaterThan(39_000);
  });
  it('is capped at 15 minutes however many failures happened', () => {
    for (const n of [8, 9, 20, 1000])
      expect(backoffDelay(n, () => 0.999999)).toBeLessThanOrEqual(BACKOFF_CAP_MS);
    expect(backoffDelay(1000, () => 0.999999)).toBeGreaterThan(BACKOFF_CAP_MS - 1000);
  });
});

describe('push and pull batching (ADR 0017 sections 6, 12)', () => {
  it('pushes the outbox in packets of at most 500 and pulls pages until hasMore is false', async () => {
    const world = new World();
    const server = newServer(world);
    const a = makeDevice(world, server);
    const b = makeDevice(world, server);
    expect((await a.engine.syncNow()).kind).toBe('ok'); // binds the empty device
    a.calls.length = 0;
    for (let i = 0; i < 1199; i++) await a.store.decks.create({ parentId: null, name: `d${i}` });
    // settings are not dirty; 1199 decks are queued
    expect(await a.store.sync.outboxSize()).toBe(1199);
    expect((await a.engine.syncNow()).kind).toBe('ok');
    const pushes = a.calls.filter((c) => c.method === 'push').map((c) => c.items);
    expect(pushes).toEqual([500, 500, 199]);
    expect(await a.store.sync.outboxSize()).toBe(0);

    expect((await b.engine.syncNow()).kind).toBe('ok');
    expect(b.calls.filter((c) => c.method === 'pull').length).toBe(2); // 1000 + 199
    expect((await b.store.decks.list()).length).toBe(1199);
    expect((await b.store.sync.getState())!.cursor).toBeGreaterThanOrEqual(1199);
  });

  it('restore uploads everything in packets of at most 500', async () => {
    const world = new World();
    const server = newServer(world);
    const a = makeDevice(world, server);
    for (let i = 0; i < 700; i++) await a.store.decks.create({ parentId: null, name: `d${i}` });
    await a.engine.syncNow();
    const fresh = newServer(world);
    const a2 = makeDevice(world, fresh, { engine: { store: a.store } });
    expect((await a2.engine.syncNow()).kind).toBe('dataLoss');
    a2.calls.length = 0;
    expect((await a2.engine.restoreServerFromDevice()).kind).toBe('ok');
    const sizes = a2.calls.filter((c) => c.method === 'push').map((c) => c.items);
    expect(Math.max(...sizes)).toBeLessThanOrEqual(500);
    expect(sizes.reduce((x, y) => x + y, 0)).toBeGreaterThanOrEqual(701); // 700 decks + settings
  });
});

describe('426 (ADR 0017 sections 11, 12)', () => {
  it('sets updateRequired, stops retrying, and local work continues', async () => {
    const world = new World();
    const server = newServer(world);
    const a = makeDevice(world, server, { transport: { protocolVersion: 99 } });
    const { cards } = await seedDeck(a, 1);
    expect((await a.engine.syncNow()).kind).toBe('updateRequired');
    expect(a.engine.getStatus().status).toBe('updateRequired');
    expect(a.timers.size).toBe(0); // no retry scheduled
    a.calls.length = 0;
    a.engine.request('manual');
    a.engine.request('online');
    await flush();
    expect(a.calls).toHaveLength(0);
    await review(a, cards[0]!.id, 3, world.t + MIN);
    expect(await a.store.sync.outboxSize()).toBeGreaterThan(0);
  });
});

describe('401 (ADR 0017 section 12)', () => {
  it('pauses until sign-in again, then syncs', async () => {
    const world = new World();
    const server = newServer(world);
    let denied = true;
    const a = makeDevice(world, server, {
      accountId: 'acc',
      transport: {
        onCall: () => {
          if (denied) throw new SyncTransportError('unauthorized', 401);
        },
      },
    });
    await seedDeck(a, 1);
    expect((await a.engine.syncNow()).kind).toBe('unauthorized');
    expect(a.timers.size).toBe(0);
    a.calls.length = 0;
    a.engine.request('interval');
    await flush();
    denied = false;
    a.engine.setAccount('acc');
    await flush();
    expect(a.engine.getStatus().status).toBe('idle');
    expect(await a.store.sync.outboxSize()).toBe(0);
    expect(
      server.getLogs().length +
        (server.getRecord('decks', (await a.store.decks.list())[0]!.id) ? 1 : 0),
    ).toBeGreaterThan(0);
  });
});

describe('account binding (ADR 0017 section 10)', () => {
  it('first sign-in binds, uploads everything and merges into a non-empty account', async () => {
    const world = new World();
    const server = newServer(world);
    const other = makeDevice(world, server);
    const { deck: remoteDeck } = await seedDeck(other, 1);
    await other.engine.syncNow();
    const a = makeDevice(world, server);
    const local = await a.store.decks.create({ parentId: null, name: 'local only' });
    // data created before any sync is in the outbox anyway; drop it to prove the full upload
    const p = await a.store.sync.pending(1000);
    await a.store.sync.ack(p.marks);
    expect((await a.engine.syncNow()).kind).toBe('ok');
    expect((await a.store.sync.getState())!.accountId).toBe('account-1');
    expect(server.getRecord('decks', local.id)).toMatchObject({ name: 'local only' });
    expect((await a.store.decks.get(remoteDeck.id))?.name).toBe('Deck');
  });

  it('another account: accountMismatch, no network; adopt only into an empty account', async () => {
    const world = new World();
    const serverFull = newServer(world);
    const a = makeDevice(world, serverFull, { accountId: 'one' });
    await seedDeck(a, 1);
    await a.engine.syncNow();

    const b = makeDevice(world, serverFull, { accountId: 'two', engine: { store: a.store } });
    b.calls.length = 0;
    expect((await b.engine.syncNow()).kind).toBe('accountMismatch');
    expect(b.calls).toHaveLength(0);
    expect(b.engine.getStatus().status).toBe('accountMismatch');
    expect((await b.engine.adoptIntoCurrentAccount()).kind).toBe('accountNotEmpty');
    expect((await a.store.sync.getState())!.accountId).toBe('one');

    const serverEmpty = newServer(world);
    const c = makeDevice(world, serverEmpty, { accountId: 'two', engine: { store: a.store } });
    expect((await c.engine.syncNow()).kind).toBe('accountMismatch');
    expect((await c.engine.adoptIntoCurrentAccount()).kind).toBe('ok');
    expect((await a.store.sync.getState())!.accountId).toBe('two');
    expect((await a.store.decks.list()).length).toBe(1);
    expect(serverEmpty.getRecord('decks', (await a.store.decks.list())[0]!.id)).toBeDefined();
    expect(c.engine.getStatus().status).toBe('idle');
  });

  it('discarding the binding resets the bookkeeping and runs the first sync for the new account', async () => {
    const world = new World();
    const server = newServer(world);
    const a = makeDevice(world, server, { accountId: 'one' });
    await seedDeck(a, 1);
    await a.engine.syncNow();
    const serverTwo = newServer(world);
    const b = makeDevice(world, serverTwo, { accountId: 'two', engine: { store: a.store } });
    expect((await b.engine.syncNow()).kind).toBe('accountMismatch');
    expect((await b.engine.discardBindingAndSync()).kind).toBe('ok');
    expect((await a.store.sync.getState())!.accountId).toBe('two');
  });

  it('signed out: no cycle, the outbox keeps growing', async () => {
    const world = new World();
    const a = makeDevice(world, newServer(world), { accountId: null });
    await seedDeck(a, 1);
    expect((await a.engine.syncNow()).kind).toBe('signedOut');
    expect(a.calls).toHaveLength(0);
    expect(a.engine.getStatus().status).toBe('signedOut');
  });
});

describe('cycle control (ADR 0017 section 12)', () => {
  it('requests during a run collapse into exactly one follow-up run', async () => {
    const world = new World();
    const server = newServer(world);
    const a = makeDevice(world, server);
    await seedDeck(a, 1);
    a.engine.request('start');
    for (let i = 0; i < 5; i++) a.engine.request('session');
    await flush();
    expect(a.calls.filter((c) => c.method === 'hello')).toHaveLength(2);
  });

  it('a busy lock skips the cycle without touching the network', async () => {
    const world = new World();
    const a = makeDevice(world, newServer(world), {
      engine: { lock: () => Promise.resolve('busy') },
    });
    expect((await a.engine.syncNow()).kind).toBe('busy');
    expect(a.calls).toHaveLength(0);
  });

  it('a record the server rejects as clockAhead is restamped and sent again once', async () => {
    const world = new World();
    const server = newServer(world);
    const a = makeDevice(world, server, { skewMs: 2 * DAY });
    // the first hello corrects the offset only after these writes were stamped two days ahead
    const deck = await a.store.decks.create({ parentId: null, name: 'future' });
    const out = await a.engine.syncNow();
    expect(out).toMatchObject({ kind: 'ok', stuck: 0 });
    expect(a.engine.getStatus().stuck).toBe(0);
    expect(await a.store.sync.outboxSize()).toBe(0);
    // first sync: full upload (rejected), outbox (rejected), restamped outbox row (accepted)
    expect(a.calls.filter((c) => c.method === 'push')).toHaveLength(3);
    const b = makeDevice(world, server);
    await b.engine.syncNow();
    expect((await b.store.decks.get(deck.id))?.name).toBe('future');
  });

  it('after a clockAhead restamp later writes are stamped with the corrected clock', async () => {
    const world = new World();
    const server = newServer(world);
    const a = makeDevice(world, server, { skewMs: 2 * DAY });
    await a.store.decks.create({ parentId: null, name: 'future' });
    expect(await a.engine.syncNow()).toMatchObject({ kind: 'ok', stuck: 0 });
    const later = await a.store.decks.create({ parentId: null, name: 'later' });
    const { changes } = await a.store.sync.pending(10);
    const c = changes.find((x) => x.id === later.id)!;
    const { parseHlc } = await import('@kartei/sync-protocol');
    expect(parseHlc(c.f.name!.h).ms).toBeLessThan(world.t + DAY);
  });

  it('a row still rejected after the restamp stays queued and does not loop', async () => {
    const world = new World();
    const server = newServer(world);
    // the offset stays below the 2 s threshold, so the restamp cannot correct anything
    const a = makeDevice(world, server);
    const hlcAhead = (await import('@kartei/sync-protocol')).formatHlc({
      ms: world.t + 2 * DAY,
      counter: 0,
      node: await a.store.settings.getDeviceId(),
    });
    await a.store.decks.create({ parentId: null, name: 'future' });
    const realPush = server.push.bind(server);
    server.push = (req) =>
      realPush({
        ...req,
        changes: req.changes.map((c) => ({
          ...c,
          f: Object.fromEntries(Object.entries(c.f).map(([k, v]) => [k, { ...v, h: hlcAhead }])),
        })),
      });
    const out = await a.engine.syncNow();
    // the deck and the settings record (no outbox row before the full upload) are both refused
    // and now stay queued instead of being dropped
    expect(out).toMatchObject({ kind: 'ok', stuck: 2 });
    expect(await a.store.sync.outboxSize()).toBe(2);
    // full upload, outbox, one restamped retry, then it gives up
    expect(a.calls.filter((c) => c.method === 'push')).toHaveLength(3);
  });
});

describe('first sync pushes every record once', () => {
  it('uploadAll acknowledges the outbox rows it covered', async () => {
    const world = new World();
    const server = newServer(world);
    const a = makeDevice(world, server);
    const { cards } = await seedDeck(a, 3);
    await review(a, cards[0]!.id, 3, world.t);
    const total = (await a.store.sync.scanAll(null, 1000)).changes.length + 1; // plus one log
    const queued = await a.store.sync.outboxSize();
    expect(queued).toBeGreaterThan(0);
    const out = await a.engine.syncNow();
    expect(out).toMatchObject({ kind: 'ok', pushed: total });
    expect(await a.store.sync.outboxSize()).toBe(0);
    const items = a.calls.filter((c) => c.method === 'push').reduce((n, c) => n + c.items, 0);
    expect(items).toBe(total);
  });
});

describe('recompute failures and quarantine (ADR 0017 sections 2, 8)', () => {
  it('a failed recompute is queued and retried in the next cycle', async () => {
    const world = new World();
    const server = newServer(world);
    let broken = true;
    const a = makeDevice(world, server);
    const b = makeDevice(world, server, {
      engine: {
        recompute: (id, logs) => {
          if (broken) return Promise.reject(new Error('boom'));
          return recomputeSchedule(id, logs);
        },
      },
    });
    const { cards } = await seedDeck(a, 1);
    await review(a, cards[0]!.id, 3, world.t);
    await a.engine.syncNow();
    const out = await b.engine.syncNow();
    expect(out).toMatchObject({ kind: 'ok' });
    expect((out as { recomputeFailures: number }).recomputeFailures).toBeGreaterThan(0);
    expect(await b.store.sync.recomputeQueue()).toEqual([cards[0]!.id]);
    broken = false;
    const out2 = await b.engine.syncNow();
    expect(out2).toMatchObject({ kind: 'ok', recomputeFailures: 0 });
    expect(await b.store.sync.recomputeQueue()).toEqual([]);
    expect((await b.store.cards.get(cards[0]!.id))?.schedule).toEqual(
      await expectedSchedule(b, cards[0]!.id),
    );
  });

  it('retries the quarantine after a successful pull and recomputes affected cards', async () => {
    const world = new World();
    const server = newServer(world);
    const a = makeDevice(world, server);
    await a.engine.syncNow();
    let calls = 0;
    const real = a.store.sync.retryQuarantine.bind(a.store.sync);
    a.store.sync.retryQuarantine = async () => {
      calls++;
      return real();
    };
    await a.engine.syncNow();
    expect(calls).toBe(1);
  });
});

describe('trigger scheduler (ADR 0017 section 12)', () => {
  it('requests at start and every interval while online and visible; forwards events', async () => {
    const timers = new ManualTimers();
    const seen: string[] = [];
    let online = true;
    let visible = true;
    const t = createSyncTriggers({
      request: (r) => seen.push(r),
      timers,
      isOnline: () => online,
      isVisible: () => visible,
    });
    t.start();
    t.start();
    expect(seen).toEqual(['start']);
    await timers.advance(5 * MIN);
    online = false;
    await timers.advance(5 * MIN);
    online = true;
    visible = false;
    await timers.advance(5 * MIN);
    visible = true;
    await timers.advance(5 * MIN);
    expect(seen).toEqual(['start', 'interval', 'interval']);
    t.sessionEnded();
    t.becameVisible();
    t.cameOnline();
    expect(seen.slice(3)).toEqual(['session', 'visible', 'online']);
    t.stop();
    await timers.advance(10 * MIN);
    expect(seen).toHaveLength(6);
  });
});

describe('an interrupted full upload is resumed (ADR 0017 section 9)', () => {
  async function seeded(failAfterPushes: number) {
    const world = new World();
    const server = newServer(world);
    const gate = { pushes: 0, failAfter: failAfterPushes };
    const a = makeDevice(world, server, {
      engine: { batchSize: 3 },
      transport: {
        onCall: (m) => {
          if (m === 'push' && ++gate.pushes > gate.failAfter)
            throw new SyncTransportError('connection lost');
        },
      },
    });
    const { cards, deck } = await seedDeck(a, 8);
    await review(a, cards[0]!.id, 3, world.t);
    // data from before sync existed: nothing queued for it
    for (const m of await a.store.sync.outboxMarks()) await a.store.sync.ack([m]);
    expect(await a.store.sync.outboxSize()).toBe(0);
    return { world, server, a, gate, deckId: deck.id, cardIds: cards.map((c) => c.id) };
  }

  async function expectComplete(ctx: Awaited<ReturnType<typeof seeded>>) {
    const all = await ctx.a.store.sync.scanAll(null, 1000);
    expect(all.changes.length).toBeGreaterThan(9);
    for (const c of all.changes) expect(ctx.server.getRecord(c.t, c.id)).toBeDefined();
    expect(ctx.server.getLogs()).toHaveLength(all.logs.length);
    expect(all.logs.length).toBe(1);
    expect((await ctx.a.store.sync.getState())!.fullUploadPending ?? null).toBeNull();
  }

  it('first upload aborted after two batches: the next cycle uploads the rest', async () => {
    const ctx = await seeded(2);
    await ctx.a.engine.syncNow();
    const mid = await ctx.a.store.sync.getState();
    expect(mid!.accountId).toBe('account-1');
    expect(mid!.fullUploadPending).toBeTruthy();
    const total = (await ctx.a.store.sync.scanAll(null, 1000)).changes.length;
    expect(ctx.server.snapshot().records.length).toBeLessThan(total);
    ctx.gate.failAfter = Infinity;
    await ctx.a.timers.advance(10 * MIN);
    expect((await ctx.a.engine.syncNow()).kind).toBe('ok');
    await expectComplete(ctx);
    // the resume does not start over: the first pages were not sent again
    expect(ctx.gate.pushes).toBeLessThan(2 + Math.ceil((total + 1) / 3) + 2);
  });

  it('adopt aborted: the next normal cycle resumes', async () => {
    const ctx = await seeded(1);
    await ctx.a.engine.adoptIntoCurrentAccount();
    expect((await ctx.a.store.sync.getState())!.fullUploadPending).toBeTruthy();
    ctx.gate.failAfter = Infinity;
    expect((await ctx.a.engine.syncNow()).kind).toBe('ok');
    await expectComplete(ctx);
  });

  it('restore aborted: the next normal cycle resumes', async () => {
    const ctx = await seeded(Infinity);
    const empty = ctx.server.snapshot();
    expect((await ctx.a.engine.syncNow()).kind).toBe('ok');
    ctx.server.restore(empty);
    expect((await ctx.a.engine.syncNow()).kind).toBe('dataLoss');
    ctx.gate.pushes = 0;
    ctx.gate.failAfter = 1;
    await ctx.a.engine.restoreServerFromDevice();
    expect(ctx.server.snapshot().records.length).toBeLessThan(10);
    expect((await ctx.a.store.sync.getState())!.fullUploadPending).toBeTruthy();
    ctx.gate.failAfter = Infinity;
    expect((await ctx.a.engine.syncNow()).kind).toBe('ok');
    await expectComplete(ctx);
  });

  it('a record refused as clockAhead during the full upload without outbox row is kept and restamped', async () => {
    const world = new World();
    const server = newServer(world);
    const a = makeDevice(world, server);
    const { deck } = await seedDeck(a, 1);
    for (const m of await a.store.sync.outboxMarks()) await a.store.sync.ack([m]);
    // the first push is refused for every record as clockAhead, later ones are accepted
    const realPush = server.push.bind(server);
    let first = true;
    server.push = (req) => {
      if (!first) return realPush(req);
      first = false;
      return {
        ...realPush({ ...req, changes: [], logs: [] }),
        rejected: req.changes.map((c) => ({ t: c.t, id: c.id, reason: 'clockAhead' as const })),
      };
    };
    expect((await a.engine.syncNow()).kind).toBe('ok');
    expect(await a.store.sync.outboxSize()).toBe(0);
    expect(server.getRecord('decks', deck.id)).toMatchObject({ name: 'Deck' });
  });
});

describe('failures that must not block everything else', () => {
  /** A server that refuses whole packets, like the real one does for bodies it cannot accept. */
  function pickyServer(world: World, refuse: (r: PushRequest) => SyncServerError | null) {
    const server = newServer(world);
    const realPush = server.push.bind(server);
    server.push = (req) => {
      const err = refuse(req);
      if (err) throw err;
      return realPush(req);
    };
    return server;
  }
  const nameOf = (r: PushRequest) => r.changes.map((c) => c.f['name']?.v);

  it('isolates an entry the server cannot store, syncs the rest and keeps the entry', async () => {
    const world = new World();
    const server = pickyServer(world, (r) =>
      nameOf(r).includes('broken') ? new SyncServerError(400, 'validation') : null,
    );
    const problems: SyncProblem[] = [];
    const a = makeDevice(world, server, { engine: { onProblem: (p) => problems.push(p) } });
    await a.engine.syncNow();
    for (let i = 0; i < 9; i++) {
      world.t += 1;
      await a.store.decks.create({ parentId: null, name: i === 4 ? 'broken' : `ok ${i}` });
    }
    expect(await a.engine.syncNow()).toMatchObject({ kind: 'ok', pushed: 8, stuck: 0 });
    expect(a.engine.getStatus()).toMatchObject({ pending: 1, refused: 1, lastError: null });
    expect(problems).toContainEqual({ what: 'refused', count: 1 });
    const b = makeDevice(world, server);
    await b.engine.syncNow();
    expect((await b.store.decks.list()).map((d) => d.name)).not.toContain('broken');
    expect(await b.store.decks.list()).toHaveLength(8);
  });

  it('keeps an entry refused during the first full upload in the outbox', async () => {
    const world = new World();
    const server = pickyServer(world, (r) =>
      nameOf(r).includes('broken') ? new SyncServerError(400, 'validation') : null,
    );
    const a = makeDevice(world, server);
    await a.store.decks.create({ parentId: null, name: 'broken' });
    await a.store.decks.create({ parentId: null, name: 'fine' });
    expect(await a.engine.syncNow()).toMatchObject({ kind: 'ok' });
    expect(a.engine.getStatus()).toMatchObject({ pending: 1, refused: 1 });
  });

  it('splits a packet that is too big as a whole', async () => {
    const world = new World();
    const server = pickyServer(world, (r) =>
      r.changes.length + r.logs.length > 3 ? new SyncServerError(413, 'tooLarge') : null,
    );
    const a = makeDevice(world, server);
    for (let i = 0; i < 10; i++) await a.store.decks.create({ parentId: null, name: `d${i}` });
    expect(await a.engine.syncNow()).toMatchObject({ kind: 'ok' });
    expect(a.engine.getStatus().pending).toBe(0);
    const b = makeDevice(world, server);
    await b.engine.syncNow();
    expect(await b.store.decks.list()).toHaveLength(10);
  });

  it('a restore queues a refused log instead of losing it silently', async () => {
    const world = new World();
    const a = makeDevice(world, newServer(world));
    const { cards } = await seedDeck(a, 1);
    const log = await review(a, cards[0]!.id, 3, world.t);
    await a.engine.syncNow();
    expect(a.engine.getStatus().pending).toBe(0);
    const server = pickyServer(world, (r) =>
      r.logs.some((l) => l.id === log.id) ? new SyncServerError(400, 'validation') : null,
    );
    const a2 = makeDevice(world, server, { engine: { store: a.store } });
    expect((await a2.engine.syncNow()).kind).toBe('dataLoss');
    expect((await a2.engine.restoreServerFromDevice()).kind).toBe('ok');
    expect(a2.engine.getStatus()).toMatchObject({ pending: 1, refused: 1 });
  });

  it('many broken entries neither block the pull nor hide the entries behind them', async () => {
    const world = new World();
    const server = pickyServer(world, (r) =>
      nameOf(r).includes('broken') ? new SyncServerError(400, 'validation') : null,
    );
    const a = makeDevice(world, server);
    const b = makeDevice(world, server);
    await a.engine.syncNow();
    await b.engine.syncNow();
    await b.store.decks.create({ parentId: null, name: 'from b' });
    await b.engine.syncNow();
    await a.store.decks.create({ parentId: null, name: 'first' });
    for (let i = 0; i < 30; i++) await a.store.decks.create({ parentId: null, name: 'broken' });
    await a.store.decks.create({ parentId: null, name: 'last' });
    const seqs: number[] = [];
    for (let i = 0; i < 3; i++) {
      a.engine.request('interval');
      await flush();
      await vi.waitFor(() => expect(a.engine.getStatus().status).toBe('idle'));
      seqs.push((await a.store.sync.getState())!.lastPushSeq);
    }
    expect((await a.store.decks.list()).map((d) => d.name)).toContain('from b');
    expect(a.engine.getStatus()).toMatchObject({ pending: 30, refused: 30 });
    expect(seqs).toEqual([...seqs].sort((x, y) => x - y)); // never goes back
    // Known ones are not sent again until something changes.
    a.calls.length = 0;
    a.engine.request('interval');
    await flush();
    await vi.waitFor(() => expect(a.engine.getStatus().status).toBe('idle'));
    expect(a.calls.filter((c) => c.method === 'push')).toHaveLength(0);
  });

  it.each(['outbox', 'full upload'])(
    'gets past broken entries at the very front on its own (%s)',
    async (via) => {
      const world = new World();
      const server = pickyServer(world, (r) =>
        nameOf(r).includes('broken') ? new SyncServerError(400, 'validation') : null,
      );
      const a = makeDevice(world, server);
      const b = makeDevice(world, server);
      await b.engine.syncNow();
      await b.store.decks.create({ parentId: null, name: 'from b' });
      await b.engine.syncNow();
      if (via === 'outbox') await a.engine.syncNow();
      for (let i = 0; i < 25; i++) await a.store.decks.create({ parentId: null, name: 'broken' });
      await a.store.decks.create({ parentId: null, name: 'last' });
      await a.engine.syncNow();
      expect((await a.store.decks.list()).map((d) => d.name)).toContain('from b');
      for (let i = 0; i < 3; i++) {
        await a.timers.advance(BACKOFF_CAP_MS);
        a.engine.request('interval');
        await vi.waitFor(() => expect(a.engine.getStatus().status).not.toBe('syncing'));
      }
      expect(a.engine.getStatus()).toMatchObject({ status: 'idle', pending: 25, refused: 25 });
      await b.engine.syncNow();
      expect((await b.store.decks.list()).map((d) => d.name)).toContain('last');
    },
  );

  it('a throwing problem callback does not stop later cycles', async () => {
    const world = new World();
    const server = newServer(world);
    const a = makeDevice(world, server, {
      engine: {
        onProblem: () => {
          throw new Error('broken host');
        },
      },
    });
    const real = server.push.bind(server);
    server.push = () => {
      throw new SyncServerError(400, 'other');
    };
    await a.store.decks.create({ parentId: null, name: 'x' });
    expect(await a.engine.syncNow()).toMatchObject({ kind: 'error' });
    server.push = real;
    expect(await a.engine.syncNow()).toMatchObject({ kind: 'ok' });
  });

  it('fails the cycle instead of flooding the server when every entry is refused', async () => {
    const world = new World();
    const server = pickyServer(world, () => new SyncServerError(400, 'validation'));
    const a = makeDevice(world, server);
    for (let i = 0; i < 200; i++) await a.store.decks.create({ parentId: null, name: `d${i}` });
    expect(await a.engine.syncNow()).toMatchObject({ kind: 'error' });
    expect(a.engine.getStatus()).toMatchObject({ lastErrorKind: 'server', failures: 1 });
    expect(a.calls.filter((c) => c.method === 'push').length).toBeLessThan(80);
  });

  it('a throwing listener neither ends the cycle nor blocks the next one', async () => {
    const world = new World();
    const a = makeDevice(world, newServer(world));
    a.engine.subscribe(() => {
      throw new Error('broken view');
    });
    expect(await a.engine.syncNow()).toMatchObject({ kind: 'ok' });
    expect(await a.engine.syncNow()).toMatchObject({ kind: 'ok' });
  });
});
