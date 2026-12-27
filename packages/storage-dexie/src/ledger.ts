import { Dexie, type Table } from 'dexie';
import {
  HlcClock,
  formatHlc,
  SETTINGS_RECORD_ID,
  type ChangeRecord,
  type SyncedTable,
} from '@kartei/sync-protocol';
import {
  CardSchema,
  DayPlanSchema,
  DeckSchema,
  ExamSchema,
  GlossaryEntrySchema,
  GlossarySchema,
  LinkSchema,
  MediaSchema,
  NoteSchema,
  PresetSchema,
  ReviewLogSchema,
  SourceSchema,
  UserSettingsSchema,
  buildChange,
  deriveClocks,
  effectiveClocks,
  hasStaleClocks,
  isLiveOversized,
  isUnsavedSettings,
  keepsPurged,
  stampedUpdatedAtOf,
  mergeRemote,
  newId,
  revivedDeck,
  stampRecord,
  syncRecordId,
  valuePaths,
  type FieldClocks,
  type Id,
  type IsoDateTime,
  type OutboxMark,
  type OutboxTable,
  type ReviewLog,
  resetLastIfAhead,
  type ScanCursor,
  type SyncRepository,
  type SyncState,
} from '@kartei/core';
import type { FieldClockRow, KarteiDb, OutboxRow } from './db.js';

type Rec = Record<string, unknown>;
type SafeResult = { success: true; data: unknown } | { success: false; error: { message: string } };

const SCHEMAS: Partial<Record<SyncedTable, { safeParse(v: unknown): SafeResult }>> = {
  decks: DeckSchema,
  presets: PresetSchema,
  notes: NoteSchema,
  cards: CardSchema,
  sources: SourceSchema,
  links: LinkSchema,
  glossaries: GlossarySchema,
  glossaryEntries: GlossaryEntrySchema,
  exams: ExamSchema,
  dayPlans: DayPlanSchema,
  media: MediaSchema,
  settings: UserSettingsSchema,
};

/** Order of `scanAll`: tables in this order, then the review logs. */
const TABLE_ORDER: readonly SyncedTable[] = [
  'settings',
  'presets',
  'sources',
  'decks',
  'glossaries',
  'notes',
  'cards',
  'glossaryEntries',
  'links',
  'exams',
  'dayPlans',
  'media',
];

export const HLC_KEY = 'sync.hlc';
export const STATE_KEY = 'sync.state';
export const OUTBOX_SEQ_KEY = 'sync.outboxSeq';
export const RECOMPUTE_KEY = 'sync.recompute';
/** Set once the reset logs an older app version stored without applying them are queued. */
export const RESETS_APPLIED_KEY = 'sync.resetsApplied';
/** Set once cards that kept a new schedule although they have logs are queued. */
export const MISSED_RECOMPUTE_KEY = 'sync.missedRecompute';
const DEVICE_KEY = 'deviceId';

/** One written record; `contentTime` as in `stampRecord`. */
export interface StampPair {
  before: object | undefined;
  after: object;
  contentTime?: IsoDateTime | null | undefined;
}

const stampedDeleted = (record: object): boolean => typeof (record as Rec).deletedAt === 'string';

interface TxCtx {
  clock: HlcClock;
  deviceId: Id;
  seq: number;
  dirty: boolean;
}

export interface LedgerOptions {
  db: KarteiDb;
  /** Physical time in ms (before the server offset). */
  nowMs: () => number;
  readUser: () => Promise<Rec>;
  writeUser: (user: Rec) => Promise<void>;
  newCardSchedule: () => unknown;
  appVersion: string;
  /** Runs `fn` in a read-write transaction that also flushes the ledger. */
  rw: <R>(fn: () => Promise<R>) => Promise<R>;
  /** Runs `fn` in a read-only transaction over all tables. */
  ro: <R>(fn: () => Promise<R>) => Promise<R>;
}

/**
 * Field clocks and outbox for the Dexie store (ADR 0017 section 2). `stamp*` runs inside the
 * write transaction of the caller; the HLC and the outbox counter are kept per transaction and
 * written once by `flush` (called by the store's `rw` before the transaction ends).
 */
export function createLedger(o: LedgerOptions): {
  stamp(t: SyncedTable, before: object | undefined, after: object): Promise<void>;
  stampMany(t: SyncedTable, pairs: ReadonlyArray<StampPair>): Promise<void>;
  stampLogs(logs: readonly ReviewLog[]): Promise<void>;
  flush(): Promise<void>;
  /** Starts the reads `stamp` will need for one record, so they overlap with the caller's own reads. */
  prefetch(t: SyncedTable, id: Id): void;
  repo: SyncRepository;
} {
  const { db } = o;
  const ctxs = new WeakMap<object, Promise<TxCtx>>();

  function ctx(): Promise<TxCtx> {
    const tx = Dexie.currentTransaction;
    if (!tx) throw new Error('sync ledger used outside a transaction');
    let p = ctxs.get(tx);
    if (!p) {
      p = (async () => {
        const [hlc, state, seq, dev] = await db.meta.bulkGet([
          HLC_KEY,
          STATE_KEY,
          OUTBOX_SEQ_KEY,
          DEVICE_KEY,
        ]);
        let deviceId: Id;
        if (typeof dev?.value === 'string') deviceId = dev.value;
        else {
          deviceId = newId();
          await db.meta.put({ key: DEVICE_KEY, value: deviceId });
        }
        const offset = (state?.value as SyncState | undefined)?.clockOffsetMs ?? 0;
        const last = typeof hlc?.value === 'string' ? hlc.value : null;
        return {
          clock: new HlcClock(deviceId, () => o.nowMs() + offset, last),
          deviceId,
          seq: typeof seq?.value === 'number' ? seq.value : 0,
          dirty: false,
        };
      })();
      ctxs.set(tx, p);
    }
    return p;
  }

  /** Writes the HLC and the outbox counter if they moved. */
  async function flushCtx(c: TxCtx): Promise<void> {
    if (!c.dirty) return;
    c.dirty = false;
    const last = c.clock.last;
    await db.meta.bulkPut([
      ...(last ? [{ key: HLC_KEY, value: last }] : []),
      { key: OUTBOX_SEQ_KEY, value: c.seq },
    ]);
  }

  async function flush(): Promise<void> {
    const tx = Dexie.currentTransaction;
    const p = tx && ctxs.get(tx);
    if (!p) return;
    await flushCtx(await p);
  }

  type Settled<T> = { ok: true; v: T } | { ok: false; e: unknown };
  /** A read nobody awaits (the caller bailed out) must not become an unhandled rejection. */
  const settle = <T>(p: PromiseLike<T>): Promise<Settled<T>> =>
    Promise.resolve(p).then(
      (v) => ({ ok: true as const, v }),
      (e: unknown) => ({ ok: false as const, e }),
    );
  const unsettle = <T>(r: Settled<T>): T => {
    if (r.ok) return r.v;
    throw r.e;
  };
  interface Prefetch {
    clocks: Promise<Settled<FieldClockRow | undefined>>;
    outbox: Promise<Settled<OutboxRow | undefined>>;
  }
  const prefetched = new WeakMap<object, Map<string, Prefetch>>();

  function prefetch(t: SyncedTable, id: Id): void {
    const tx = Dexie.currentTransaction;
    if (!tx) return;
    let m = prefetched.get(tx);
    if (!m) prefetched.set(tx, (m = new Map<string, Prefetch>()));
    const key = `${t}/${id}`;
    if (m.has(key)) return;
    void settle(ctx());
    m.set(key, {
      clocks: settle(db.fieldClocks.get([t, id])),
      outbox: settle(db.outbox.get([t, id])),
    });
  }

  async function enqueue(
    c: TxCtx,
    entries: ReadonlyArray<{
      t: OutboxTable;
      id: Id;
      paths: readonly string[];
      /** Moves a waiting row to the end of the outbox. */
      last?: boolean;
    }>,
    prefetched?: Map<string, OutboxRow | undefined>,
  ): Promise<void> {
    if (entries.length === 0) return;
    const rows = prefetched
      ? entries.map((e) => prefetched.get(`${e.t}/${e.id}`))
      : await db.outbox.bulkGet(entries.map((e) => [e.t, e.id]));
    const byKey = new Map<string, OutboxRow>();
    entries.forEach((e, i) => {
      const k = `${e.t}/${e.id}`;
      const cur = byKey.get(k) ?? rows[i];
      byKey.set(
        k,
        cur
          ? {
              ...cur,
              paths: [...new Set([...cur.paths, ...e.paths])],
              rev: cur.rev + 1,
              seq: e.last ? ++c.seq : cur.seq,
            }
          : { t: e.t, id: e.id, paths: [...new Set(e.paths)], seq: ++c.seq, rev: 1 },
      );
    });
    c.dirty = true;
    await db.outbox.bulkPut([...byKey.values()]);
  }

  /** Outbox rows of the given records, keyed `table/id`. */
  async function outboxRows(
    t: SyncedTable,
    ids: readonly Id[],
  ): Promise<Map<string, OutboxRow | undefined>> {
    const rows = await db.outbox.bulkGet(ids.map((id) => [t, id]));
    return new Map(ids.map((id, i) => [`${t}/${id}`, rows[i]]));
  }

  async function stampMany(t: SyncedTable, pairs: ReadonlyArray<StampPair>): Promise<void> {
    if (pairs.length === 0) return;
    const ids = pairs.map((p) => syncRecordId(t, p.after));
    // One round trip: the write transaction of a user edit must stay short (a page unload aborts
    // it), so the independent reads run side by side instead of one after the other.
    // (reads started by `prefetch` are taken over once, for the first stamp after it)
    const tx = Dexie.currentTransaction;
    const pre = tx && prefetched.get(tx);
    const hit = ids.map((id) => pre?.get(`${t}/${id}`));
    ids.forEach((id) => pre?.delete(`${t}/${id}`));
    const [c, rows, queued] = await Promise.all([
      ctx(),
      hit.every((h) => h)
        ? Promise.all(hit.map((h) => h!.clocks.then(unsettle)))
        : db.fieldClocks.bulkGet(ids.map((id) => [t, id])),
      hit.every((h) => h)
        ? Promise.all(hit.map((h) => h!.outbox.then(unsettle))).then(
            (r) => new Map(ids.map((id, i) => [`${t}/${id}`, r[i]])),
          )
        : outboxRows(t, ids),
    ]);
    const clocks = new Map<Id, FieldClocks | undefined>(ids.map((id, i) => [id, rows[i]?.clocks]));
    const written = new Map<Id, FieldClocks>();
    const afters = new Map<Id, object>();
    const touched = new Map<Id, NonNullable<(typeof rows)[number]>>();
    const entries: Array<{ t: OutboxTable; id: Id; paths: string[]; last: boolean }> = [];
    pairs.forEach((p, i) => {
      const id = ids[i]!;
      const res = stampRecord(
        t,
        p.before,
        p.after,
        clocks.get(id),
        () => {
          c.dirty = true;
          return c.clock.tick();
        },
        c.deviceId,
        p.contentTime,
      );
      if (!res) {
        // updatedAt moved without a synced path changing: keep the clock row in step, but only
        // if it matched the before-image (a stale record must stay detectable)
        const row = rows[i];
        if (
          row &&
          p.before &&
          row.updatedAt === stampedUpdatedAtOf(p.before) &&
          row.updatedAt !== stampedUpdatedAtOf(p.after)
        ) {
          touched.set(id, { ...row, updatedAt: stampedUpdatedAtOf(p.after) });
        }
        return;
      }
      touched.delete(id);
      clocks.set(id, res.clocks);
      written.set(id, res.clocks);
      afters.set(id, p.after);
      // A deck goes out after the notes deleted with it, also if it was waiting already.
      const last = t === 'decks' && stampedDeleted(p.after);
      entries.push({ t, id, paths: res.paths, last });
    });
    if (written.size === 0) {
      if (touched.size > 0) await db.fieldClocks.bulkPut([...touched.values()]);
      await flushCtx(c);
      return;
    }
    // the three writes are independent: issue them together
    await Promise.all([
      touched.size > 0 ? db.fieldClocks.bulkPut([...touched.values()]) : undefined,
      db.fieldClocks.bulkPut(
        [...written].map(([id, cl]) => ({
          t,
          id,
          clocks: cl,
          updatedAt: stampedUpdatedAtOf(afters.get(id)!),
        })),
      ),
      enqueue(c, entries, queued),
      // evaluated after `enqueue` ran its synchronous part, so it sees the final counters
      flushCtx(c),
    ]);
  }

  async function stampLogs(logs: readonly ReviewLog[]): Promise<void> {
    if (logs.length === 0) return;
    await enqueue(
      await ctx(),
      logs.map((l) => ({ t: 'reviewLogs' as const, id: l.id, paths: [] })),
    );
  }

  // ---- reading helpers (also outside write transactions) ----

  const table = (t: SyncedTable): Table<Rec, string> | undefined =>
    (
      ({
        decks: db.decks,
        presets: db.presets,
        notes: db.notes,
        cards: db.cards,
        sources: db.sources,
        links: db.links,
        glossaries: db.glossaries,
        glossaryEntries: db.glossaryEntries,
        exams: db.exams,
        dayPlans: db.dayPlans,
        media: db.media,
      }) as Partial<Record<SyncedTable, unknown>>
    )[t] as Table<Rec, string> | undefined;

  async function getRecord(t: SyncedTable, id: Id): Promise<Rec | undefined> {
    if (t === 'settings') return id === SETTINGS_RECORD_ID ? await o.readUser() : undefined;
    return table(t)?.get(id);
  }

  async function deviceIdOf(): Promise<Id> {
    const row = await db.meta.get(DEVICE_KEY);
    if (typeof row?.value === 'string') return row.value;
    throw new Error('device id missing');
  }

  async function clocksOf(t: SyncedTable, record: Rec, deviceId: Id): Promise<FieldClocks> {
    const row = await db.fieldClocks.get([t, syncRecordId(t, record)]);
    return row?.clocks ?? deriveClocks(t, record, deviceId);
  }

  // ---- remote data ----

  async function quarantine(t: string, id: string, raw: unknown, reason: string): Promise<void> {
    await db.syncQuarantine.add({ t, id, raw, reason, appVersion: o.appVersion });
  }

  async function applyChange(
    c: TxCtx,
    ch: ChangeRecord,
  ): Promise<'new' | 'changed' | 'same' | 'quarantined'> {
    const schema = SCHEMAS[ch.t];
    if (!schema) {
      await quarantine(ch.t, ch.id, ch, `unsupported table ${ch.t}`);
      return 'quarantined';
    }
    try {
      for (const f of Object.values(ch.f)) c.clock.receive(f.h);
      c.dirty = true;
      const local = await getRecord(ch.t, ch.id);
      const m = mergeRemote(
        ch.t,
        local,
        local ? await clocksOf(ch.t, local, c.deviceId) : undefined,
        ch,
        c.deviceId,
      );
      if (local && m.changed.length === 0) return 'same';
      const rec = m.record;
      if (ch.t !== 'settings') rec.id = ch.id;
      if (ch.t === 'cards' && !('schedule' in rec)) rec.schedule = o.newCardSchedule();
      const parsed = schema.safeParse(rec);
      if (!parsed.success) {
        await quarantine(ch.t, ch.id, ch, parsed.error.message);
        return 'quarantined';
      }
      if (ch.t === 'settings') await o.writeUser(parsed.data as Rec);
      else await table(ch.t)!.put(parsed.data as Rec);
      await db.fieldClocks.put({
        t: ch.t,
        id: ch.id,
        clocks: m.clocks,
        updatedAt: stampedUpdatedAtOf(parsed.data as Rec),
      });
      return local ? 'changed' : 'new';
    } catch (e) {
      await quarantine(ch.t, ch.id, ch, e instanceof Error ? e.message : String(e));
      return 'quarantined';
    }
  }

  async function applyLog(raw: unknown): Promise<'added' | 'known' | 'quarantined'> {
    const parsed = ReviewLogSchema.safeParse(raw);
    if (!parsed.success) {
      const id = (raw as { id?: unknown } | null)?.id;
      await quarantine('reviewLogs', typeof id === 'string' ? id : '', raw, parsed.error.message);
      return 'quarantined';
    }
    if (await db.reviewLogs.get(parsed.data.id)) return 'known';
    await db.reviewLogs.add(parsed.data);
    return 'added';
  }

  async function readQueue(): Promise<Id[]> {
    const row = await db.meta.get(RECOMPUTE_KEY);
    return Array.isArray(row?.value) ? (row.value as Id[]) : [];
  }

  const repo: SyncRepository = {
    getState: async () => {
      const row = await db.meta.get(STATE_KEY);
      return row ? { ...(row.value as SyncState) } : null;
    },
    setState: async (s) => {
      await db.meta.put({ key: STATE_KEY, value: { ...s } });
    },
    pending: (limit) =>
      o.ro(async () => {
        const rows = await db.outbox.orderBy('seq').limit(limit).toArray();
        const deviceId = await deviceIdOf();
        const changes: ChangeRecord[] = [];
        const logs: ReviewLog[] = [];
        const marks: OutboxMark[] = [];
        for (const r of rows) {
          marks.push({ t: r.t, id: r.id, rev: r.rev });
          if (r.t === 'reviewLogs') {
            const l = await db.reviewLogs.get(r.id);
            if (l) logs.push(l);
          } else {
            const rec = await getRecord(r.t, r.id);
            if (rec)
              changes.push(buildChange(r.t, rec, await clocksOf(r.t, rec, deviceId), r.paths));
          }
        }
        return { changes, logs, marks };
      }),
    ack: (marks) =>
      o.rw(async () => {
        const rows = await db.outbox.bulkGet(marks.map((m) => [m.t, m.id]));
        const gone: Array<[string, string]> = [];
        marks.forEach((m, i) => {
          if (rows[i]?.rev === m.rev) gone.push([m.t, m.id]);
        });
        await db.outbox.bulkDelete(gone);
      }),
    applyRemote: (changes, logs, purged) =>
      o.rw(async () => {
        const c = await ctx();
        const recompute = new Set<Id>();
        let quarantined = 0;
        for (const ch of changes) {
          const r = await applyChange(c, ch);
          if (r === 'quarantined') quarantined++;
          else if (r === 'new' && ch.t === 'cards') recompute.add(ch.id);
        }
        for (const raw of logs) {
          const r = await applyLog(raw);
          if (r === 'quarantined') quarantined++;
          else if (r === 'added') recompute.add((raw as ReviewLog).cardId);
        }
        for (const p of purged) {
          const rec = p.h === undefined ? undefined : await getRecord(p.t, p.id);
          const cl = rec && (await clocksOf(p.t, rec, c.deviceId));
          if (rec && cl && keepsPurged(rec, cl, p.h)) {
            await enqueue(c, [{ t: p.t, id: p.id, paths: Object.keys(cl) }]);
            continue;
          }
          await table(p.t)?.delete(p.id);
          await db.fieldClocks.delete([p.t, p.id]);
          await db.outbox.delete([p.t, p.id]);
        }
        const present = (await db.cards.bulkGet([...recompute])).flatMap((x) => (x ? [x.id] : []));
        // In the same transaction as the logs: an app closed before the recompute would otherwise
        // find the logs known on the next pull and leave the card on its old schedule for good.
        if (present.length > 0) {
          const queued = await readQueue();
          await db.meta.put({ key: RECOMPUTE_KEY, value: [...new Set([...queued, ...present])] });
        }
        return { cardsToRecompute: present, quarantined };
      }),
    scanAll: (after, limit) =>
      o.ro(async () => {
        const want = limit + 1;
        const rank = (t: OutboxTable): number =>
          t === 'reviewLogs' ? TABLE_ORDER.length : TABLE_ORDER.indexOf(t);
        const items: Array<{ t: OutboxTable; id: Id; rec: Rec }> = [];
        for (
          let r = after ? rank(after.t) : 0;
          r <= TABLE_ORDER.length && items.length < want;
          r++
        ) {
          const afterId = after && r === rank(after.t) ? after.id : null;
          const need = want - items.length;
          if (r === TABLE_ORDER.length) {
            const logs = await (
              afterId === null
                ? db.reviewLogs.toCollection()
                : db.reviewLogs.where(':id').above(afterId)
            )
              .limit(need)
              .toArray();
            for (const l of logs) items.push({ t: 'reviewLogs', id: l.id, rec: l });
            continue;
          }
          const t = TABLE_ORDER[r]!;
          if (t === 'settings') {
            if (afterId === null) {
              const rec = await o.readUser();
              if (!isUnsavedSettings(t, rec)) items.push({ t, id: SETTINGS_RECORD_ID, rec });
            }
            continue;
          }
          const tbl = table(t)!;
          const rows = await (
            afterId === null ? tbl.toCollection() : tbl.where(':id').above(afterId)
          )
            .limit(need)
            .toArray();
          for (const rec of rows) items.push({ t, id: rec.id as Id, rec });
        }
        const page = items.slice(0, limit);
        const deviceId = await deviceIdOf();
        const offset =
          ((await db.meta.get(STATE_KEY))?.value as SyncState | undefined)?.clockOffsetMs ?? 0;
        const changes: ChangeRecord[] = [];
        const logs: ReviewLog[] = [];
        for (const i of page) {
          if (i.t === 'reviewLogs') logs.push(i.rec as unknown as ReviewLog);
          else {
            const row = await db.fieldClocks.get([i.t, i.id]);
            const eff = effectiveClocks(i.t, i.rec, row?.clocks, row?.updatedAt, deviceId, offset);
            changes.push(buildChange(i.t, i.rec, eff));
          }
        }
        const last = page[page.length - 1];
        const next: ScanCursor | null =
          items.length > limit && last ? { t: last.t, id: last.id } : null;
        return { changes, logs, next };
      }),
    outboxSize: () => db.outbox.count(),
    reset: () =>
      o.rw(async () => {
        await db.fieldClocks.clear();
        await db.outbox.clear();
        await db.syncQuarantine.clear();
        // the HLC key stays: the clock must remain monotonic
        await db.meta.bulkDelete([STATE_KEY, OUTBOX_SEQ_KEY, RECOMPUTE_KEY]);
      }),
    retryQuarantine: () =>
      o.rw(async () => {
        const c = await ctx();
        const rows = await db.syncQuarantine.toArray();
        await db.syncQuarantine.clear();
        let applied = 0;
        const recompute = new Set<Id>();
        for (const q of rows) {
          if (q.t === 'reviewLogs') {
            const r = await applyLog(q.raw);
            if (r !== 'quarantined') applied++;
            if (r === 'added') recompute.add((q.raw as ReviewLog).cardId);
          } else {
            const r = await applyChange(c, q.raw as ChangeRecord);
            if (r !== 'quarantined') applied++;
            if (r === 'new' && q.t === 'cards') recompute.add(q.id);
          }
        }
        const present = (await db.cards.bulkGet([...recompute])).flatMap((x) => (x ? [x.id] : []));
        return { applied, cardsToRecompute: present };
      }),
    outboxMarks: () =>
      o.ro(async () =>
        (await db.outbox.orderBy('seq').toArray()).map((r) => ({ t: r.t, id: r.id, rev: r.rev })),
      ),
    restamp: (marks) =>
      o.rw(async () => {
        const c = await ctx();
        const st = (await db.meta.get(STATE_KEY))?.value as SyncState | undefined;
        const fresh = formatHlc({
          ms: Math.floor(o.nowMs() + (st?.clockOffsetMs ?? 0)),
          counter: 0,
          node: c.deviceId,
        });
        const last = c.clock.last;
        const reset = resetLastIfAhead(last, fresh);
        if (reset !== last && reset) {
          const offset = st?.clockOffsetMs ?? 0;
          c.clock = new HlcClock(c.deviceId, () => o.nowMs() + offset, reset);
          await db.meta.put({ key: HLC_KEY, value: reset });
        }
        const rows = await db.outbox.bulkGet(marks.map((m) => [m.t, m.id]));
        let n = 0;
        for (const row of rows) {
          if (!row || row.t === 'reviewLogs') continue;
          const rec = await getRecord(row.t, row.id);
          if (!rec) continue;
          const old = await db.fieldClocks.get([row.t, row.id]);
          const cl = { ...(old?.clocks ?? deriveClocks(row.t, rec, c.deviceId)) };
          for (const p of row.paths) cl[p] = fresh;
          if ('updatedAt' in cl) cl.updatedAt = fresh;
          await db.fieldClocks.put({
            t: row.t,
            id: row.id,
            clocks: cl,
            // keeps a legacy row legacy and a stale row stale; a derived row matches the record
            updatedAt: old ? old.updatedAt : stampedUpdatedAtOf(rec),
          });
          await db.outbox.put({ ...row, rev: row.rev + 1 });
          n++;
        }
        return n;
      }),
    ensureQueued: (keys) =>
      o.rw(async () => {
        const c = await ctx();
        const rows = await db.outbox.bulkGet(keys.map((k) => [k.t, k.id]));
        const entries: Array<{ t: OutboxTable; id: Id; paths: string[] }> = [];
        for (const [i, k] of keys.entries()) {
          if (rows[i]) continue;
          if (k.t === 'reviewLogs') {
            if (await db.reviewLogs.get(k.id)) entries.push({ t: k.t, id: k.id, paths: [] });
            continue;
          }
          const rec = await getRecord(k.t, k.id);
          if (!rec) continue;
          const cl = await clocksOf(k.t, rec, c.deviceId);
          entries.push({ t: k.t, id: k.id, paths: Object.keys(cl) });
        }
        await enqueue(c, entries);
      }),
    repairStaleClocks: () =>
      o.rw(async () => {
        const c = await ctx();
        let n = 0;
        for (const t of TABLE_ORDER) {
          const all: Rec[] = t === 'settings' ? [await o.readUser()] : await table(t)!.toArray();
          const recs = all.filter((r) => !isUnsavedSettings(t, r));
          const ids = recs.map((r) => syncRecordId(t, r));
          const rows = await db.fieldClocks.bulkGet(ids.map((id) => [t, id]));
          const written: FieldClockRow[] = [];
          const entries: Array<{ t: OutboxTable; id: Id; paths: string[] }> = [];
          recs.forEach((rec, i) => {
            const stored = rows[i]?.clocks;
            if (stored && !hasStaleClocks(rec, rows[i]?.updatedAt)) {
              if (isLiveOversized(t, rec))
                entries.push({ t, id: ids[i]!, paths: Object.keys(stored) });
              return;
            }
            c.dirty = true;
            const h = c.clock.tick();
            const paths = valuePaths(t, rec);
            const next: FieldClocks = { ...stored };
            for (const p of paths) next[p] = h;
            written.push({ t, id: ids[i]!, clocks: next, updatedAt: stampedUpdatedAtOf(rec) });
            entries.push({ t, id: ids[i]!, paths });
            n++;
          });
          if (written.length > 0) await db.fieldClocks.bulkPut(written);
          await enqueue(c, entries);
        }
        return n;
      }),
    reviveDecksInUse: (goneName) =>
      o.rw(async () => {
        const used = (await db.notes.orderBy('deckId').uniqueKeys()) as Id[];
        const decks = await db.decks.bulkGet(used);
        // What waits for an app update may be a deletion of the note, or the missing deck itself.
        const waiting = await db.syncQuarantine.filter((q) => q.t !== 'reviewLogs').toArray();
        const unreadable = new Set(waiting.map((q) => q.id));
        let n = 0;
        for (const [i, id] of used.entries()) {
          const before = decks[i];
          if (before?.deletedAt === null) continue;
          const inUse = await db.notes
            .where('deckId')
            .equals(id)
            .filter((x) => x.deletedAt === null && !unreadable.has(x.id))
            .count();
          if (inUse === 0) continue;
          if (!before && unreadable.has(id)) continue;
          const live = await db.decks.filter((d) => d.deletedAt === null).toArray();
          const at = new Date(o.nowMs()).toISOString();
          const after = revivedDeck(id, before, live, goneName, at);
          await db.decks.put(after);
          await stampMany('decks', [{ before, after }]);
          n++;
        }
        return n;
      }),
    queueRecompute: (ids) =>
      o.rw(async () => {
        const cur = await readQueue();
        await db.meta.put({ key: RECOMPUTE_KEY, value: [...new Set([...cur, ...ids])] });
      }),
    recomputeQueue: () =>
      o.rw(async () => {
        let cur = await readQueue();
        // App versions before resets existed stored a pulled reset log without applying it. Once
        // after the update, every card with such a log is recomputed (ADR 0007).
        if (!(await db.meta.get(RESETS_APPLIED_KEY))) {
          const reset = await db.reviewLogs.filter((l) => l.kind === 'reset').toArray();
          cur = [...new Set([...cur, ...reset.map((l) => l.cardId)])];
          await db.meta.put({ key: RECOMPUTE_KEY, value: cur });
          await db.meta.put({ key: RESETS_APPLIED_KEY, value: true });
        }
        // Earlier app versions lost the recompute when they were closed during a pull. Once after
        // the update, every card that has logs but still counts as never studied is recomputed.
        if (!(await db.meta.get(MISSED_RECOMPUTE_KEY))) {
          const fresh = await db.cards.filter((x) => x.schedule.reps === 0).primaryKeys();
          const missed: Id[] = [];
          for (const id of fresh)
            if ((await db.reviewLogs.where('cardId').equals(id).count()) > 0) missed.push(id);
          cur = [...new Set([...cur, ...missed])];
          await db.meta.put({ key: RECOMPUTE_KEY, value: cur });
          await db.meta.put({ key: MISSED_RECOMPUTE_KEY, value: true });
        }
        const present = (await db.cards.bulkGet(cur)).flatMap((x) => (x ? [x.id] : []));
        if (present.length !== cur.length)
          await db.meta.put({ key: RECOMPUTE_KEY, value: present });
        return present;
      }),
    clearRecompute: (ids) =>
      o.rw(async () => {
        const drop = new Set(ids);
        const cur = (await readQueue()).filter((id) => !drop.has(id));
        await db.meta.put({ key: RECOMPUTE_KEY, value: cur });
      }),
  };

  return {
    stamp: (t, before, after) => stampMany(t, [{ before, after }]),
    stampMany,
    stampLogs,
    flush,
    prefetch,
    repo,
  };
}
