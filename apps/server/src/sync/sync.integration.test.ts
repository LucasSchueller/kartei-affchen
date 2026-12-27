import { sql } from 'drizzle-orm';
import { MemorySyncServer } from '@kartei/sync-protocol/testing';
import {
  SYNC_PROTOCOL_HEADER,
  SYNC_PROTOCOL_VERSION,
  formatHlc,
  type ChangeRecord,
  type PullResponse,
  type PushResponse,
} from '@kartei/sync-protocol';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BASE, createHarness, type Harness } from '../auth/harness.testing.js';
import { createSyncService } from './service.js';
import { syncRoutes } from './routes.js';

const DEV_A = '11111111-1111-4111-8111-111111111111';
const DEV_B = '22222222-2222-4222-8222-222222222222';
const id = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const NOW = Date.now();
const hlc = (ms: number, counter = 0, node = DEV_A): string => formatHlc({ ms, counter, node });

let h: Harness;
let alice: { id: string; cookie: string };
let bob: { id: string; cookie: string };
let instance: string;
/** Cookie to user id, so every request names the account it belongs to. */
const userOf = new Map<string, string>();

interface Opts {
  cookie?: string;
  protocol?: string | null;
  body?: unknown;
  raw?: string;
  /** `X-Sync-Account`; default is the user of the cookie, `null` omits the header. */
  account?: string | null;
}
async function api(method: string, path: string, o: Opts = {}) {
  const headers = new Headers({ origin: BASE, 'user-agent': 'vitest' });
  const protocol = o.protocol === undefined ? String(SYNC_PROTOCOL_VERSION) : o.protocol;
  if (protocol !== null) headers.set(SYNC_PROTOCOL_HEADER, protocol);
  if (o.cookie) headers.set('cookie', o.cookie);
  const account =
    o.account === undefined ? (o.cookie ? userOf.get(o.cookie) : undefined) : o.account;
  if (account) headers.set('x-sync-account', account);
  const hasBody = o.body !== undefined || o.raw !== undefined;
  if (hasBody) headers.set('content-type', 'application/json');
  const res = await h.app.request(path, {
    method,
    headers,
    ...(hasBody ? { body: o.raw ?? JSON.stringify(o.body) } : {}),
  });
  const text = await res.text();
  return { status: res.status, json: (text ? JSON.parse(text) : {}) as Record<string, unknown> };
}

const hello = (
  cookie: string,
  deviceId: string,
  cursor = 0,
  lastPushSeq = 0,
  inst: string | null = instance,
) =>
  api('POST', '/api/sync/hello', {
    cookie,
    body: { deviceId, cursor, lastPushSeq, instanceId: inst },
  });

const push = (cookie: string, deviceId: string, changes: ChangeRecord[], logs: object[] = []) =>
  api('POST', '/api/sync/push', {
    cookie,
    body: { deviceId, instanceId: instance, changes, logs },
  });

const pull = async (cookie: string, deviceId: string, cursor = 0, limit?: number) => {
  const q = `cursor=${cursor}&deviceId=${deviceId}${limit ? `&limit=${limit}` : ''}`;
  const r = await api('GET', `/api/sync/pull?${q}`, { cookie });
  return { status: r.status, body: r.json as unknown as PullResponse };
};

const note = (n: number, f: ChangeRecord['f']): ChangeRecord => ({ t: 'notes', id: id(n), f });
const log = (n: number, cardId = id(900)) => ({
  id: id(n),
  cardId,
  at: '2026-01-01T00:00:00Z',
  rating: 3,
});

beforeAll(async () => {
  h = await createHarness({
    configure: (app, { auth, db }) => app.route('/', syncRoutes(auth, db, createSyncService(db))),
  });
  const newAccount = h.newAccount.bind(h);
  h.newAccount = async (email) => {
    const a = await newAccount(email);
    userOf.set(a.cookie, a.id);
    return a;
  };
  alice = await h.newAccount('alice@example.org');
  bob = await h.newAccount('bob@example.org');
  const r = await hello(alice.cookie, DEV_A, 0, 0, null);
  instance = r.json['instanceId'] as string;
});
afterAll(async () => {
  await h.close();
});

describe('ADR 0017 sections 6, 10: account header', () => {
  it('answers 409 accountMismatch on hello, push and pull and writes nothing', async () => {
    const wrong = { cookie: bob.cookie, account: alice.id };
    const before = await pull(bob.cookie, DEV_B);
    const h1 = await api('POST', '/api/sync/hello', {
      ...wrong,
      body: { deviceId: DEV_B, cursor: 0, lastPushSeq: 0, instanceId: null },
    });
    const p1 = await api('POST', '/api/sync/push', {
      ...wrong,
      body: {
        deviceId: DEV_B,
        instanceId: instance,
        changes: [note(777, { title: { h: hlc(NOW), v: 'from the other account' } })],
        logs: [],
      },
    });
    const p2 = await api('GET', `/api/sync/pull?cursor=0&deviceId=${DEV_B}`, wrong);
    for (const r of [h1, p1, p2]) {
      expect(r.status).toBe(409);
      expect(r.json).toEqual({ error: 'accountMismatch' });
    }
    const after = await pull(bob.cookie, DEV_B);
    expect(after.body.changes).toEqual(before.body.changes);
    expect(after.body.changes.some((c) => c.id === id(777))).toBe(false);
  });

  it('answers 400 accountHeaderRequired when the header is missing', async () => {
    const none = { cookie: alice.cookie, account: null };
    const r1 = await api('POST', '/api/sync/hello', {
      ...none,
      body: { deviceId: DEV_A, cursor: 0, lastPushSeq: 0, instanceId: null },
    });
    const r2 = await api('GET', `/api/sync/pull?cursor=0&deviceId=${DEV_A}`, none);
    for (const r of [r1, r2]) {
      expect(r.status).toBe(400);
      expect(r.json).toEqual({ error: 'accountHeaderRequired' });
    }
  });
});

describe('ADR 0017 section 6: protocol, auth, limits', () => {
  it('answers 426 with the supported range for a missing or too old/new header', async () => {
    for (const protocol of [null, '0', '99', 'x']) {
      const r = await api('POST', '/api/sync/hello', {
        cookie: alice.cookie,
        protocol,
        body: { deviceId: DEV_A, cursor: 0, lastPushSeq: 0, instanceId: null },
      });
      expect([protocol, r.status]).toEqual([protocol, 426]);
      expect(r.json).toEqual({ minVersion: 1, maxVersion: SYNC_PROTOCOL_VERSION });
    }
  });

  it('answers 401 without a session and 400 for schema errors', async () => {
    expect((await api('GET', `/api/sync/pull?cursor=0&deviceId=${DEV_A}`)).status).toBe(401);
    expect(
      (await api('POST', '/api/sync/push', { cookie: alice.cookie, body: { x: 1 } })).status,
    ).toBe(400);
    expect(
      (await api('GET', '/api/sync/pull?cursor=-1&deviceId=x', { cookie: alice.cookie })).status,
    ).toBe(400);
  });

  it('answers 413 for more than 500 entries and for bodies over 8 MB', async () => {
    const logs = Array.from({ length: 501 }, (_, i) => log(10_000 + i));
    const many = await push(alice.cookie, DEV_A, [], logs);
    expect([many.status, many.json['error']]).toEqual([413, 'tooManyItems']);
    const big = await api('POST', '/api/sync/push', {
      cookie: alice.cookie,
      raw: JSON.stringify({ pad: 'x'.repeat(8 * 1024 * 1024 + 10) }),
    });
    expect(big.status).toBe(413);
  });

  it('answers 400 for text the database cannot store, so the client can isolate it', async () => {
    const nul = note(790, { text: { h: hlc(NOW), v: 'a\u0000b' } });
    const r = await push(alice.cookie, DEV_A, [nul]);
    expect([r.status, r.json['error']]).toEqual([400, 'validation']);
  });

  it('answers 409 instanceMismatch for a push with a foreign instance id', async () => {
    const r = await api('POST', '/api/sync/push', {
      cookie: alice.cookie,
      body: { deviceId: DEV_A, instanceId: id(777), changes: [], logs: [] },
    });
    expect([r.status, r.json['error']]).toEqual([409, 'instanceMismatch']);
  });

  it('rejects clockAhead and tooLarge entries but accepts the rest (section 1, 6)', async () => {
    const ahead = hlc(NOW + 2 * 86_400_000);
    const r = await push(alice.cookie, DEV_A, [
      note(1, { tags: { h: ahead, v: ['x'] } }),
      note(2, { tags: { h: hlc(NOW), v: ['ok'] } }),
      note(3, { text: { h: hlc(NOW), v: 'y'.repeat(1_100_000) } }),
    ]);
    expect(r.status).toBe(200);
    expect(r.json['rejected']).toEqual([
      { t: 'notes', id: id(1), reason: 'clockAhead' },
      { t: 'notes', id: id(3), reason: 'tooLarge' },
    ]);
    const p = await pull(alice.cookie, DEV_B);
    expect(p.body.changes.map((c) => c.id)).toEqual([id(2)]);
  });
});

describe('ADR 0017 sections 6, 8: push and pull', () => {
  it('round trip: pushed fields come back with their clocks, in order, with paging', async () => {
    const t = NOW;
    await push(
      alice.cookie,
      DEV_A,
      [
        { t: 'cards', id: id(21), f: { deckId: { h: hlc(t), v: id(5) } } },
        note(22, {
          'fields/Vorderseite': { h: hlc(t, 1), v: 'Frage' },
          tags: { h: hlc(t, 2), v: ['a'] },
        }),
      ],
      [log(31), log(32)],
    );
    const start = (await hello(alice.cookie, DEV_B)).json['maxSeq'] as number;
    expect(start).toBeGreaterThan(0);
    const all = await pull(alice.cookie, DEV_B, 0, 1000);
    const note22 = all.body.changes.find((c) => c.id === id(22));
    expect(note22?.f['fields/Vorderseite']).toEqual({ h: hlc(t, 1), v: 'Frage' });
    expect(all.body.logs.map((l) => l.id)).toEqual([id(31), id(32)]);
    expect(all.body.hasMore).toBe(false);
    expect(all.body.cursor).toBe(start);

    // Paging: limit 2 yields hasMore until the end, cursor strictly increases.
    let cursor = 0;
    let seen = 0;
    for (let i = 0; i < 20; i++) {
      const page = await pull(alice.cookie, DEV_B, cursor, 2);
      seen += page.body.changes.length + page.body.logs.length + page.body.purged.length;
      expect(page.body.cursor).toBeGreaterThanOrEqual(cursor);
      cursor = page.body.cursor;
      if (!page.body.hasMore) break;
    }
    expect(seen).toBe(all.body.changes.length + all.body.logs.length);
  });

  it('strips local-only fields (schedule/*) from pushed changes', async () => {
    const t = NOW;
    const r = await push(alice.cookie, DEV_A, [
      {
        t: 'cards',
        id: id(61),
        f: {
          deckId: { h: hlc(t), v: id(5) },
          'schedule/due': { h: hlc(t, 1), v: 'x' },
          schedule: { h: hlc(t, 2), v: { a: 1 } },
        },
      },
      { t: 'cards', id: id(62), f: { 'schedule/due': { h: hlc(t, 3), v: 'y' } } },
    ]);
    expect(r.status).toBe(200);
    const all = await pull(alice.cookie, DEV_B, 0, 1000);
    const c61 = all.body.changes.find((c) => c.id === id(61));
    expect(Object.keys(c61?.f ?? {})).toEqual(['deckId']);
    expect(all.body.changes.find((c) => c.id === id(62))).toBeUndefined();
  });

  it('a double push is idempotent: no new server_seq, logs not duplicated', async () => {
    const change = note(41, { tags: { h: hlc(NOW, 5), v: ['x'] } });
    const first = (await push(alice.cookie, DEV_A, [change], [log(42)]))
      .json as unknown as PushResponse;
    const second = (await push(alice.cookie, DEV_A, [change], [log(42)]))
      .json as unknown as PushResponse;
    expect(second.maxSeq).toBe(first.maxSeq);
    const p = await pull(alice.cookie, DEV_B, first.maxSeq - 2);
    expect(p.body.changes.filter((c) => c.id === id(41))).toHaveLength(1);
    expect(p.body.logs.filter((l) => l.id === id(42))).toHaveLength(1);
  });

  it('merges per field by HLC across two devices, in any push order', async () => {
    const t = NOW;
    await push(alice.cookie, DEV_A, [
      note(51, {
        'fields/Vorderseite': { h: hlc(t, 1, DEV_A), v: 'A' },
        tags: { h: hlc(t, 1, DEV_A), v: ['tagA'] },
      }),
    ]);
    // Device B: newer front side, older tags, and removes a field.
    await push(alice.cookie, DEV_B, [
      note(51, {
        'fields/Vorderseite': { h: hlc(t, 2, DEV_B), v: 'B' },
        tags: { h: hlc(t - 5, 0, DEV_B), v: ['tagB'] },
      }),
    ]);
    const rec = (await pull(alice.cookie, DEV_A)).body.changes.find((c) => c.id === id(51))!;
    expect(rec.f['fields/Vorderseite']?.v).toBe('B');
    expect(rec.f['tags']?.v).toEqual(['tagA']);
  });

  it('review logs from two devices form a union; the first copy of an id wins (section 5)', async () => {
    await push(alice.cookie, DEV_A, [], [log(61), { ...log(62), rating: 1 }]);
    await push(alice.cookie, DEV_B, [], [log(62), { ...log(62), rating: 4 }, log(63)]);
    const logs = (await pull(alice.cookie, DEV_A)).body.logs;
    const mine = logs.filter((l) => [id(61), id(62), id(63)].includes(l.id));
    expect(mine.map((l) => l.id)).toEqual([id(61), id(62), id(63)]);
    expect(mine.find((l) => l.id === id(62))?.['rating']).toBe(1);
  });

  it('numbers become visible in order under parallel pushes (section 7 lock)', async () => {
    const before = (await hello(alice.cookie, DEV_B)).json['maxSeq'] as number;
    await Promise.all(
      Array.from({ length: 8 }, (_, i) =>
        push(alice.cookie, i % 2 ? DEV_A : DEV_B, [], [log(700 + i)]),
      ),
    );
    // A reader paging in tiny steps must see all eight, none skipped.
    let cursor = before;
    const seen: string[] = [];
    for (let i = 0; i < 20; i++) {
      const p = await pull(alice.cookie, DEV_B, cursor, 1);
      seen.push(...p.body.logs.map((l) => l.id));
      cursor = p.body.cursor;
      if (!p.body.hasMore) break;
    }
    expect(seen.sort()).toEqual(Array.from({ length: 8 }, (_, i) => id(700 + i)));
  });
});

describe('ADR 0017 sections 7, 13: isolation and tombstones', () => {
  it('RLS: user B sees nothing of A through the API and has an empty account', async () => {
    const hb = await api('POST', '/api/sync/hello', {
      cookie: bob.cookie,
      body: { deviceId: DEV_A, cursor: 0, lastPushSeq: 0, instanceId: instance },
    });
    expect(hb.json['accountEmpty']).toBe(true);
    expect(hb.json['maxSeq']).toBe(0);
    const p = await pull(bob.cookie, DEV_A);
    expect(p.body.changes).toEqual([]);
    expect(p.body.logs).toEqual([]);
    // Same ids pushed by B do not touch A's rows.
    await api('POST', '/api/sync/push', {
      cookie: bob.cookie,
      body: {
        deviceId: DEV_A,
        instanceId: instance,
        changes: [note(51, { tags: { h: hlc(NOW, 9), v: ['bob'] } })],
        logs: [],
      },
    });
    const a = (await pull(alice.cookie, DEV_A)).body.changes.find((c) => c.id === id(51))!;
    expect(a.f['tags']?.v).toEqual(['tagA']);
  });

  it('tombstones deleted records after the retention time and reports them as purged (section 7)', async () => {
    await push(alice.cookie, DEV_A, [
      note(81, {
        front: { h: hlc(NOW), v: 'x' },
        deletedAt: { h: hlc(NOW, 1), v: '2026-01-01T00:00:00Z' },
      }),
      note(82, {
        front: { h: hlc(NOW), v: 'keep' },
        deletedAt: { h: hlc(NOW, 1), v: '2026-01-01T00:00:00Z' },
      }),
    ]);
    const cursor = (await pull(alice.cookie, DEV_A)).body.cursor;
    await h.owner.db.execute(
      sql`UPDATE sync_record SET deleted_since = now() - interval '91 days' WHERE id = ${id(81)}`,
    );
    const n = await createSyncService(h.runtime.db).purgeDeleted(90);
    expect(n).toBe(1);
    const p = await pull(alice.cookie, DEV_B, cursor);
    expect(p.body.purged).toEqual([{ t: 'notes', id: id(81), h: hlc(NOW, 1) }]);
    // A late push onto the tombstone is ignored.
    await push(alice.cookie, DEV_B, [note(81, { front: { h: hlc(NOW, 99), v: 'zombie' } })]);
    const after = await pull(alice.cookie, DEV_B, cursor);
    expect(after.body.changes.find((c) => c.id === id(81))).toBeUndefined();

    // Restored later: a partial record or an older clock stays out, the whole record comes back.
    const back = (n: number) => ({ h: hlc(NOW, n), v: null });
    const found = async () =>
      (await pull(alice.cookie, DEV_B, cursor)).body.changes.find((c) => c.id === id(81));
    await push(alice.cookie, DEV_B, [note(81, { deletedAt: back(100) })]);
    await push(alice.cookie, DEV_B, [
      note(81, { id: { h: hlc(NOW, 100), v: id(81) }, deletedAt: back(0) }),
    ]);
    expect(await found()).toBeUndefined();
    await push(alice.cookie, DEV_B, [
      note(81, {
        id: { h: hlc(NOW, 100), v: id(81) },
        front: { h: hlc(NOW, 100), v: 'back' },
        deletedAt: back(100),
      }),
    ]);
    expect((await found())?.f['front']?.v).toBe('back');
  });

  it('a record above the size limit can still be deleted and made smaller', async () => {
    const big = (h: string) => ({ h, v: 'x'.repeat(600_000) });
    const at = hlc(NOW, 1);
    await push(alice.cookie, DEV_A, [note(84, { a: big(at) })]);
    // stored before merged records were measured
    const stored = JSON.stringify({ a: big(at), b: big(at) });
    await h.owner.db.execute(sql`
      UPDATE sync_record SET field_hlc = ${stored}::jsonb WHERE user_id = ${alice.id} AND id = ${id(84)}`);
    const send = async (f: Parameters<typeof note>[1]) =>
      (await push(alice.cookie, DEV_A, [note(84, f)])).json['rejected'];
    expect(await send({ c: { h: hlc(NOW, 2), v: 'more' } })).toHaveLength(1);
    expect(await send({ deletedAt: { h: hlc(NOW, 3), v: '2026-12-01T00:00:00.000Z' } })).toEqual(
      [],
    );
    expect(await send({ a: { h: hlc(NOW, 4), v: 'short' } })).toEqual([]);
  });

  it('takes the deletion of a record even if its new content is too big', async () => {
    const big = { h: hlc(NOW, 2), v: 'x'.repeat(1_100_000) };
    const gone = { h: hlc(NOW, 2), v: '2026-12-01T00:00:00.000Z' };
    await push(alice.cookie, DEV_A, [note(85, { a: { h: hlc(NOW, 1), v: 'short' } })]);
    const r = await push(alice.cookie, DEV_A, [
      note(85, { a: big, deletedAt: gone }),
      note(86, { a: big, deletedAt: gone }),
      note(87, { a: big }),
    ]);
    expect(r.json['rejected']).toEqual([{ t: 'notes', id: id(87), reason: 'tooLarge' }]);
    const rows = await h.owner.db.execute<{ id: string; data: Record<string, unknown> }>(sql`
      SELECT id, data FROM sync_record
       WHERE user_id = ${alice.id} AND id IN (${id(85)}, ${id(86)}, ${id(87)})`);
    expect(rows.rows).toEqual([{ id: id(85), data: { a: 'short', deletedAt: gone.v } }]);
  });

  it('checks the size of the merged record', async () => {
    const part = (n: number) =>
      note(83, { [`fields/f${n}`]: { h: hlc(NOW, n), v: 'x'.repeat(600_000) } });
    expect((await push(alice.cookie, DEV_A, [part(1)])).json['rejected']).toEqual([]);
    expect((await push(alice.cookie, DEV_A, [part(2)])).json['rejected']).toEqual([
      { t: 'notes', id: id(83), reason: 'tooLarge' },
    ]);
  });

  it('deleting the account cascades to all sync data', async () => {
    const carl = await h.newAccount('carl@example.org');
    await api('POST', '/api/sync/push', {
      cookie: carl.cookie,
      body: {
        deviceId: DEV_A,
        instanceId: instance,
        changes: [note(91, { a: { h: hlc(NOW), v: 1 } })],
        logs: [log(92)],
      },
    });
    await h.owner.db.execute(sql`DELETE FROM auth_user WHERE id = ${carl.id}`);
    const left = await h.owner.db.execute<{ n: string }>(sql`
      SELECT (SELECT count(*) FROM sync_record WHERE user_id = ${carl.id})
           + (SELECT count(*) FROM sync_review_log WHERE user_id = ${carl.id})
           + (SELECT count(*) FROM sync_device WHERE user_id = ${carl.id}) AS n`);
    expect(Number(left.rows[0]?.n)).toBe(0);
  });
});

describe('ADR 0017 sections 9, 13 scenario 11: backup restored on the server', () => {
  it('hello reports dataLoss after rows above a seq vanish and high_water is reset; restore yields the union', async () => {
    const dana = await h.newAccount('dana@example.org');
    const base = Date.now();
    await push(dana.cookie, DEV_A, [note(101, { v: { h: hlc(base), v: 'old' } })], [log(102)]);
    const snapshotSeq = (await hello(dana.cookie, DEV_A)).json['maxSeq'] as number;
    // Device B uploads more after the "backup" and pulls everything.
    await push(
      dana.cookie,
      DEV_B,
      [note(103, { v: { h: hlc(base, 1, DEV_B), v: 'late' } })],
      [log(104)],
    );
    const pulled = await pull(dana.cookie, DEV_B);
    const cursorB = pulled.body.cursor;
    expect(cursorB).toBeGreaterThan(snapshotSeq);

    // The server is "restored": rows above the snapshot are gone, device marks are as of the backup.
    await h.owner.db.execute(
      sql`DELETE FROM sync_record WHERE user_id = ${dana.id} AND server_seq > ${snapshotSeq}`,
    );
    await h.owner.db.execute(
      sql`DELETE FROM sync_review_log WHERE user_id = ${dana.id} AND server_seq > ${snapshotSeq}`,
    );
    await h.owner.db.execute(
      sql`UPDATE sync_device SET high_water = ${snapshotSeq} WHERE user_id = ${dana.id}`,
    );

    const hb = await hello(dana.cookie, DEV_B, cursorB, cursorB);
    expect(hb.json['status']).toBe('dataLoss');
    // A device that was never beyond the backup is fine.
    expect((await hello(dana.cookie, DEV_A, snapshotSeq, snapshotSeq)).json['status']).toBe('ok');

    // Restore from device B: everything it has is pushed again (idempotent union).
    await push(
      dana.cookie,
      DEV_B,
      [
        note(101, { v: { h: hlc(base), v: 'old' } }),
        note(103, { v: { h: hlc(base, 1, DEV_B), v: 'late' } }),
      ],
      [log(102), log(104)],
    );
    const full = await pull(dana.cookie, DEV_A);
    expect(full.body.changes.map((c) => c.id).sort()).toEqual([id(101), id(103)]);
    expect(full.body.logs.map((l) => l.id).sort()).toEqual([id(102), id(104)]);
    expect((await hello(dana.cookie, DEV_B, full.body.cursor, 0)).json['status']).toBe('ok');
  });

  it('a different instance id in hello is dataLoss as well (same rule as MemorySyncServer)', async () => {
    const r = await hello(alice.cookie, DEV_A, 0, 0, id(555));
    expect(r.json['status']).toBe('dataLoss');
    expect(
      (await hello(alice.cookie, '33333333-3333-4333-8333-333333333333', 0, 0, null)).json[
        'status'
      ],
    ).toBe('newDevice');
  });
});

describe('ADR 0017 section 13: Postgres behaves like MemorySyncServer', () => {
  it('yields the same records and logs for the same push sequence', async () => {
    const mem = new MemorySyncServer(() => Date.now());
    const mi = mem.hello({
      deviceId: DEV_A,
      cursor: 0,
      lastPushSeq: 0,
      instanceId: null,
    }).instanceId;
    const erin = await h.newAccount('erin@example.org');
    const base = Date.now();
    const steps: Array<[string, ChangeRecord[], object[]]> = [
      [
        DEV_A,
        [note(201, { 'fields/a': { h: hlc(base, 1), v: 1 }, tags: { h: hlc(base, 1), v: ['x'] } })],
        [log(210)],
      ],
      [
        DEV_B,
        [
          note(201, {
            'fields/a': { h: hlc(base, 2, DEV_B), v: 2 },
            gone: { h: hlc(base, 3, DEV_B), del: true },
          }),
        ],
        [log(210), log(211)],
      ],
      [
        DEV_A,
        [
          note(201, { tags: { h: hlc(base, 0), v: ['older'] } }),
          note(202, { deletedAt: { h: hlc(base, 4), v: 'now' } }),
        ],
        [],
      ],
    ];
    for (const [dev, changes, logs] of steps) {
      mem.push({ deviceId: dev, instanceId: mi, changes, logs: logs as never });
      const r = await api('POST', '/api/sync/push', {
        cookie: erin.cookie,
        body: { deviceId: dev, instanceId: instance, changes, logs },
      });
      expect(r.status).toBe(200);
    }
    const pg = (await pull(erin.cookie, DEV_A)).body;
    const memPull = mem.pull(0, 1000, DEV_A);
    const byId = (cs: ChangeRecord[]) => [...cs].sort((a, b) => a.id.localeCompare(b.id));
    expect(byId(pg.changes)).toEqual(byId(memPull.changes));
    expect(pg.logs.map((l) => l.id).sort()).toEqual(memPull.logs.map((l) => l.id).sort());
  });
});
