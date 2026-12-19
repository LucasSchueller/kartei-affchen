import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createHarness, type Harness } from '../auth/harness.testing.js';
import { cleanupUnusedMedia } from './cleanup.js';

// ADR 0018 section 5 and section 9 step 9 against a real Postgres, with an injectable clock.

const DAY = 24 * 3_600_000;
const hashOf = (n: number): string => n.toString(16).padStart(64, '0');

let h: Harness;
let dir: string;
let alice: string;
let bob: string;
let clock: number;
const now = (): number => clock;
const run = () => cleanupUnusedMedia(h.runtime.db, dir, now);

beforeAll(async () => {
  dir = mkdtempSync(path.join(tmpdir(), 'kartei-cleanup-'));
  h = await createHarness();
  alice = (await h.newAccount('alice-c@example.org')).id;
  bob = (await h.newAccount('bob-c@example.org')).id;
});
afterAll(async () => {
  await h.close();
  rmSync(dir, { recursive: true, force: true });
});
beforeEach(async () => {
  clock = Date.now();
  await h.owner.db.execute(sql`DELETE FROM maintenance_runs`);
  await h.owner.db.execute(sql`DELETE FROM sync_record`);
  await h.owner.db.execute(sql`DELETE FROM media_blobs`);
});

/** Blob row plus file. */
async function blob(user: string, n: number, unreferencedDaysAgo?: number): Promise<string> {
  const hash = hashOf(n);
  mkdirSync(path.join(dir, user), { recursive: true });
  writeFileSync(path.join(dir, user, hash), 'x');
  const since =
    unreferencedDaysAgo === undefined ? null : new Date(clock - unreferencedDaysAgo * DAY);
  await h.owner.db.execute(sql`
    INSERT INTO media_blobs (user_id, hash, size, mime, unreferenced_since)
    VALUES (${user}::uuid, ${hash}, 1, 'image/png', ${since?.toISOString() ?? null}::timestamptz)`);
  return hash;
}
async function record(
  user: string,
  tbl: string,
  data: Record<string, unknown>,
  deletedDaysAgo?: number,
): Promise<string> {
  const id = randomUUID();
  const since =
    deletedDaysAgo === undefined ? null : new Date(clock - deletedDaysAgo * DAY).toISOString();
  await h.owner.db.execute(sql`
    INSERT INTO sync_record (user_id, tbl, id, data, field_hlc, server_seq, deleted_since)
    VALUES (${user}::uuid, ${tbl}, ${id}::uuid, ${JSON.stringify({ id, ...data })}::jsonb, '{}'::jsonb,
            nextval('sync_seq'), ${since}::timestamptz)`);
  return id;
}
const mediaRec = (user: string, hash: string, deletedDaysAgo?: number) =>
  record(user, 'media', { hash, mime: 'image/png' }, deletedDaysAgo);
const since = async (user: string, hash: string): Promise<Date | null | undefined> => {
  const r = await h.owner.db.execute(
    sql`SELECT unreferenced_since AS s FROM media_blobs WHERE user_id = ${user}::uuid AND hash = ${hash}`,
  );
  return r.rows.length === 0 ? undefined : (r.rows[0] as { s: Date | null }).s;
};
const file = (user: string, hash: string): boolean => existsSync(path.join(dir, user, hash));
/** Runs the job now, then 31 days later (the second sweep deletes what the first marked). */
async function twoNights(): Promise<void> {
  await run();
  clock += 31 * DAY;
  await run();
}

describe('cleanupUnusedMedia', () => {
  it('keeps an image referenced in a markdown field', async () => {
    const hash = await blob(alice, 1);
    const mid = await mediaRec(alice, hash);
    await record(alice, 'notes', { fields: { Front: `text ![x](media:${mid})` } });
    await twoNights();
    expect(await since(alice, hash)).toBeNull();
    expect(file(alice, hash)).toBe(true);
  });

  it('keeps an image referenced by image occlusion', async () => {
    const hash = await blob(alice, 2);
    const mid = await mediaRec(alice, hash);
    await record(alice, 'notes', { fields: { Image: { image: { mediaId: mid }, masks: [] } } });
    await twoNights();
    expect(file(alice, hash)).toBe(true);
    expect(await since(alice, hash)).toBeNull();
  });

  it('keeps media of a note soft-deleted less than 30 days ago', async () => {
    const hash = await blob(alice, 3);
    const mid = await mediaRec(alice, hash);
    await record(alice, 'notes', { fields: { Front: `media:${mid}` } }, 5);
    await run();
    clock += 20 * DAY; // note is now 25 days deleted
    await run();
    expect(await since(alice, hash)).toBeNull();
    expect(file(alice, hash)).toBe(true);
  });

  it('collects media of a note soft-deleted more than 30 days ago after the grace period', async () => {
    const hash = await blob(alice, 4);
    const mid = await mediaRec(alice, hash);
    await record(alice, 'notes', { fields: { Front: `media:${mid}` } }, 31);
    await run();
    expect(await since(alice, hash)).toBeTruthy(); // marked, not yet deleted
    expect(file(alice, hash)).toBe(true);
    clock += 29 * DAY;
    await run();
    expect(file(alice, hash)).toBe(true);
    clock += 2 * DAY; // 31 days since marking
    await run();
    expect(await since(alice, hash)).toBeUndefined();
    expect(file(alice, hash)).toBe(false);
  });

  it('collects the hash that lost a merge and keeps the winner', async () => {
    const lost = await blob(alice, 5);
    const winner = await blob(alice, 6);
    const mid = await mediaRec(alice, winner); // record points at the winning hash only
    await record(alice, 'notes', { fields: { Front: `media:${mid}` } });
    await twoNights();
    expect(file(alice, lost)).toBe(false);
    expect(await since(alice, lost)).toBeUndefined();
    expect(file(alice, winner)).toBe(true);
  });

  it('collects blobs without any record and tolerates a missing file', async () => {
    const hash = await blob(alice, 7);
    rmSync(path.join(dir, alice, hash));
    await twoNights();
    expect(await since(alice, hash)).toBeUndefined();
  });

  it('never touches the data of other users', async () => {
    const mine = await blob(alice, 8);
    const theirs = await blob(bob, 8); // same hash, other user
    const bobOld = await blob(bob, 9, 40);
    // Alice references Bob's media id: must not protect Bob's blob and must not matter.
    const bobMedia = await mediaRec(bob, theirs);
    await record(alice, 'notes', { fields: { Front: `media:${bobMedia}` } });
    await twoNights();
    expect(file(alice, mine)).toBe(false);
    expect(file(bob, theirs)).toBe(false); // unreferenced in his own data
    expect(file(bob, bobOld)).toBe(false);
    // And the converse: a used blob of Bob survives while Alice's identical hash is collected.
    const kept = await blob(bob, 10);
    const keptMedia = await mediaRec(bob, kept);
    await record(bob, 'notes', { fields: { Front: `media:${keptMedia}` } });
    await blob(alice, 10);
    clock += DAY; // next night
    await twoNights();
    expect(file(bob, kept)).toBe(true);
    expect(file(alice, hashOf(10))).toBe(false);
  });

  it('runs once per night: the second run is a no-op', async () => {
    const hash = await blob(alice, 11, 40);
    const first = await run();
    expect(first).toMatchObject({ skipped: false, deleted: 1 });
    expect(file(alice, hash)).toBe(false);
    const again = await blob(alice, 12, 40);
    clock += 3_600_000;
    expect(await run()).toEqual({ skipped: true, marked: 0, deleted: 0 });
    expect(file(alice, again)).toBe(true);
    clock += DAY;
    expect(await run()).toMatchObject({ skipped: false, deleted: 1 });
    expect(file(alice, again)).toBe(false);
  });
});
