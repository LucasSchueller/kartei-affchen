import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { formatHlc } from '../hlc.js';
import { PullResponseSchema, PushRequestSchema, type ChangeRecord } from '../messages.js';
import { MemorySyncServer, SyncServerError } from './memory-server.js';

const A = 'aaaaaaaa-0000-4000-8000-000000000001';
const B = 'bbbbbbbb-0000-4000-8000-000000000002';
const ID = '0193f2c4-7a1b-7c3e-9d2a-5b6c7d8e9f01';
const LOG = '0193f2c4-7a1b-7c3e-9d2a-5b6c7d8e9f02';
const h = (ms: number, node = A) => formatHlc({ ms, counter: 0, node });
const NOW = 1_000_000;
const note = (ms: number, front: string, node = A): ChangeRecord => ({
  t: 'notes',
  id: ID,
  f: { 'fields/Front': { h: h(ms, node), v: front } },
});

function setup() {
  const s = new MemorySyncServer(() => NOW, '99999999-9999-4999-8999-999999999999');
  const inst = s.hello({ deviceId: A, cursor: 0, lastPushSeq: 0, instanceId: null }).instanceId;
  return { s, inst };
}

describe('ADR 0017 section 13: MemorySyncServer', () => {
  it('hello reports newDevice and an empty account', () => {
    const { s } = setup();
    expect(s.hello({ deviceId: A, cursor: 0, lastPushSeq: 0, instanceId: null })).toMatchObject({
      status: 'newDevice',
      accountEmpty: true,
      maxSeq: 0,
    });
  });

  it('push/pull round trip with a second device, pages and hasMore', () => {
    const { s, inst } = setup();
    const req = PushRequestSchema.parse({
      deviceId: A,
      instanceId: inst,
      changes: [note(10, 'one')],
      logs: [{ id: LOG, cardId: ID, rating: 3 }],
    });
    const res = s.push(req);
    expect(res).toMatchObject({ maxSeq: 2, rejected: [] });

    const p1 = PullResponseSchema.parse(s.pull(0, 1, B));
    expect(p1).toMatchObject({ cursor: 1, hasMore: true });
    expect(p1.changes[0]!.f['fields/Front']!.v).toBe('one');
    const p2 = s.pull(p1.cursor, 1000, B);
    expect(p2).toMatchObject({ cursor: 2, hasMore: false });
    expect(p2.logs[0]).toMatchObject({ id: LOG, rating: 3 });
    expect(s.hello({ deviceId: B, cursor: 2, lastPushSeq: 0, instanceId: inst })).toMatchObject({
      status: 'ok',
      accountEmpty: false,
    });
  });

  it('merge per field, idempotent pushes do not advance the sequence, logs are first-wins', () => {
    const { s, inst } = setup();
    s.push({
      deviceId: A,
      instanceId: inst,
      changes: [note(10, 'old')],
      logs: [{ id: LOG, cardId: ID, rating: 1 }],
    });
    const again = s.push({
      deviceId: A,
      instanceId: inst,
      changes: [note(10, 'old')],
      logs: [{ id: LOG, cardId: ID, rating: 4 }],
    });
    expect(again.maxSeq).toBe(2);
    s.push({ deviceId: B, instanceId: inst, changes: [note(20, 'newer', B)], logs: [] });
    s.push({ deviceId: A, instanceId: inst, changes: [note(15, 'stale')], logs: [] });
    expect(s.getRecord('notes', ID)).toEqual({ fields: { Front: 'newer' } });
    expect(s.getLogs()[0]).toMatchObject({ rating: 1 });
  });

  it('rejects clockAhead and tooLarge entries but accepts the rest; 409 on wrong instance', () => {
    const { s, inst } = setup();
    const ahead = note(NOW + 25 * 3600_000, 'future');
    const big = { ...note(1, 'x'), id: LOG, f: { a: { h: h(1), v: 'x'.repeat(1_000_001) } } };
    const ok = { ...note(1, 'fine'), id: B };
    const res = s.push({ deviceId: A, instanceId: inst, changes: [ahead, big, ok], logs: [] });
    expect(res.rejected).toEqual([
      { t: 'notes', id: ID, reason: 'clockAhead' },
      { t: 'notes', id: LOG, reason: 'tooLarge' },
    ]);
    expect(s.getRecord('notes', B)).toBeDefined();
    expect(() => s.push({ deviceId: A, instanceId: A, changes: [], logs: [] })).toThrow(
      SyncServerError,
    );
  });

  it('snapshot/restore simulates a restored backup: device ahead gets dataLoss, full re-upload converges to the union', () => {
    const { s, inst } = setup();
    s.push({ deviceId: A, instanceId: inst, changes: [note(10, 'a')], logs: [] });
    const snap = s.snapshot();
    s.push({
      deviceId: B,
      instanceId: inst,
      changes: [{ ...note(20, 'b-only', B), id: B }],
      logs: [{ id: LOG, cardId: ID }],
    });
    const pulled = s.pull(0, 1000, B);
    s.restore(snap);

    expect(
      s.hello({ deviceId: B, cursor: pulled.cursor, lastPushSeq: 3, instanceId: inst }).status,
    ).toBe('dataLoss');
    expect(s.getRecord('notes', B)).toBeUndefined();
    // B restores the server from its own data
    s.push({ deviceId: B, instanceId: inst, changes: pulled.changes, logs: pulled.logs });
    expect(s.getRecord('notes', B)).toEqual({ fields: { Front: 'b-only' } });
    expect(s.getRecord('notes', ID)).toEqual({ fields: { Front: 'a' } });
    expect(s.getLogs()).toHaveLength(1);
  });

  it('a snapshot is a deep copy: later pushes do not change it', () => {
    const { s, inst } = setup();
    const snap = s.snapshot();
    s.push({ deviceId: A, instanceId: inst, changes: [note(1, 'x')], logs: [] });
    expect(snap.records).toHaveLength(0);
  });

  it('purged tombstones are reported under purged and ignore later pushes (section 7)', () => {
    let t = NOW;
    const s = new MemorySyncServer(() => t);
    const inst = s.hello({ deviceId: A, cursor: 0, lastPushSeq: 0, instanceId: null }).instanceId;
    s.push({
      deviceId: A,
      instanceId: inst,
      changes: [
        {
          t: 'notes',
          id: ID,
          f: {
            deletedAt: { h: h(1), v: '2026-01-01T00:00:00Z' },
            'fields/Front': { h: h(1), v: 'x' },
          },
        },
      ],
      logs: [],
    });
    t += 91 * 86_400_000;
    expect(s.purgeDeleted(90)).toBe(1);
    const p = s.pull(1, 100, B);
    expect(p.purged).toEqual([{ t: 'notes', id: ID, h: h(1) }]);
    s.push({ deviceId: A, instanceId: inst, changes: [note(500, 'zombie')], logs: [] });
    expect(s.getRecord('notes', ID)).toEqual({ deletedAt: '2026-01-01T00:00:00Z' });
  });
});

describe('ADR 0017 section 8: server state is independent of push order and repetition', () => {
  const ids = [ID, B];
  const change: fc.Arbitrary<ChangeRecord> = fc
    .record({
      id: fc.constantFrom(...ids),
      ms: fc.integer({ min: 1, max: 20 }),
      key: fc.constantFrom('fields/Front', 'fields/Back', 'tags', 'deletedAt'),
      val: fc.constantFrom('x', 'y', 'z'),
      node: fc.constantFrom(A, B),
    })
    .map(({ id, ms, key, val, node }) => ({
      t: 'notes' as const,
      id,
      f: { [key]: { h: h(ms, node), v: val } },
    }));
  const pushes = fc.array(fc.record({ device: fc.constantFrom(A, B), c: change }), {
    minLength: 1,
    maxLength: 12,
  });

  const run = (list: { device: string; c: ChangeRecord }[]) => {
    const s = new MemorySyncServer(() => NOW);
    const inst = s.hello({ deviceId: A, cursor: 0, lastPushSeq: 0, instanceId: null }).instanceId;
    for (const { device, c } of list)
      s.push({ deviceId: device, instanceId: inst, changes: [c], logs: [] });
    return ids.map((id) => s.getRecord('notes', id));
  };

  it('any order and any repetition of pushes from two devices gives the same records', () => {
    fc.assert(
      fc.property(
        pushes,
        fc.integer({ min: 0, max: 1000 }),
        fc.array(fc.nat(), { maxLength: 6 }),
        (list, seed, dupes) => {
          const shuffled = [...list].sort(
            (x, y) => ((seed * 31 + list.indexOf(x)) % 7) - ((seed * 17 + list.indexOf(y)) % 7),
          );
          const withDupes = [...shuffled, ...dupes.map((d) => list[d % list.length]!)].reverse();
          expect(run(withDupes)).toEqual(run(list));
        },
      ),
      { numRuns: 200 },
    );
  });
});
