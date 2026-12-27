import { HlcClock, formatHlc, type ChangeRecord, type SyncedTable } from '@kartei/sync-protocol';
import type { Id } from '../schema/common.js';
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
  type Deck,
  type ReviewLog,
} from '../schema/entities.js';
import {
  buildChange,
  deriveClocks,
  effectiveClocks,
  hasStaleClocks,
  isLiveOversized,
  isUnsavedSettings,
  keepsPurged,
  stampedUpdatedAtOf,
  mergeRemote,
  resetLastIfAhead,
  revivedDeck,
  stampRecord,
  syncRecordId,
  valuePaths,
  type FieldClocks,
  type OutboxMark,
  type OutboxTable,
  type ScanCursor,
  type SyncLedgerTx,
  type SyncRepository,
  type SyncState,
} from '../sync-ledger.js';

type Rec = Record<string, unknown>;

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
type SafeResult = { success: true; data: unknown } | { success: false; error: { message: string } };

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

interface OutboxRow {
  t: OutboxTable;
  id: Id;
  paths: Set<string>;
  seq: number;
  rev: number;
}

interface QuarantineRow {
  n: number;
  t: OutboxTable;
  id: string;
  raw: unknown;
  reason: string;
  appVersion: string;
}

/** What the sync bookkeeping needs from the memory store. */
export interface MemorySyncHost {
  get(t: SyncedTable, id: Id): Rec | undefined;
  /** Stores a record without stamping (remote data). */
  put(t: SyncedTable, record: Rec): void;
  remove(t: SyncedTable, id: Id): void;
  all(t: SyncedTable): Rec[];
  logs: Map<Id, ReviewLog>;
  deviceId(): Id;
  /** Physical time in ms. */
  now(): number;
  changed(): void;
  newCardSchedule(): unknown;
  appVersion: string;
}

const key = (t: string, id: string): string => `${t}/${id}`;

/** In-memory field clocks, outbox, quarantine and sync state (reference for ADR 0017). */
export function createMemorySync(host: MemorySyncHost): {
  ledger: SyncLedgerTx;
  repo: SyncRepository;
} {
  const clocks = new Map<string, FieldClocks>();
  /** `updatedAt` the clocks of a record correspond to (see `hasStaleClocks`). */
  const stamped = new Map<string, string | undefined>();
  const outbox = new Map<string, OutboxRow>();
  const quarantine: QuarantineRow[] = [];
  const recomputeQueue = new Set<Id>();
  let state: SyncState | null = null;
  let outboxSeq = 0;
  let quarantineN = 0;
  let clock: HlcClock | undefined;

  const hlc = (): HlcClock =>
    (clock ??= new HlcClock(host.deviceId(), () => host.now() + (state?.clockOffsetMs ?? 0)));

  function enqueue(t: OutboxTable, id: Id, paths: readonly string[]): void {
    const k = key(t, id);
    const row = outbox.get(k);
    if (row) {
      for (const p of paths) row.paths.add(p);
      row.rev++;
    } else outbox.set(k, { t, id, paths: new Set(paths), seq: ++outboxSeq, rev: 1 });
  }

  const ledger: SyncLedgerTx = {
    stamp(t, before, after, contentTime) {
      const id = syncRecordId(t, after);
      const res = stampRecord(
        t,
        before,
        after,
        clocks.get(key(t, id)),
        () => hlc().tick(),
        host.deviceId(),
        contentTime,
      );
      if (!res) {
        // updatedAt moved without a synced path changing: keep the clock row in step, but only
        // if it matched the before-image (a stale record must stay detectable)
        const k = key(t, id);
        if (before && clocks.has(k) && stamped.get(k) === stampedUpdatedAtOf(before)) {
          stamped.set(k, stampedUpdatedAtOf(after));
        }
        return;
      }
      clocks.set(key(t, id), res.clocks);
      stamped.set(key(t, id), stampedUpdatedAtOf(after));
      enqueue(t, id, res.paths);
      const row = outbox.get(key(t, id))!;
      // a deck goes out after the notes deleted with it
      if (t === 'decks' && typeof (after as Rec).deletedAt === 'string') row.seq = ++outboxSeq;
    },
    stampLog(log) {
      enqueue('reviewLogs', log.id, []);
    },
  };
  function quarantineItem(t: OutboxTable, id: string, raw: unknown, reason: string): void {
    quarantine.push({ n: ++quarantineN, t, id, raw, reason, appVersion: host.appVersion });
  }

  function recordClocks(t: SyncedTable, record: Rec): FieldClocks {
    return clocks.get(key(t, syncRecordId(t, record))) ?? deriveClocks(t, record, host.deviceId());
  }

  /** Returns 'new' for a card that did not exist, 'changed', 'same' or 'quarantined'. */
  function applyChange(c: ChangeRecord): 'new' | 'changed' | 'same' | 'quarantined' {
    const schema = SCHEMAS[c.t];
    if (!schema) {
      quarantineItem(c.t, c.id, c, `unsupported table ${c.t}`);
      return 'quarantined';
    }
    try {
      for (const f of Object.values(c.f)) hlc().receive(f.h);
      const local = host.get(c.t, c.id);
      const m = mergeRemote(
        c.t,
        local,
        local ? recordClocks(c.t, local) : undefined,
        c,
        host.deviceId(),
      );
      if (local && m.changed.length === 0) return 'same';
      const rec = m.record;
      if (c.t !== 'settings') rec.id = c.id;
      if (c.t === 'cards' && !('schedule' in rec)) rec.schedule = host.newCardSchedule();
      const parsed = schema.safeParse(rec);
      if (!parsed.success) {
        quarantineItem(c.t, c.id, c, parsed.error.message);
        return 'quarantined';
      }
      host.put(c.t, parsed.data as Rec);
      clocks.set(key(c.t, c.id), m.clocks);
      stamped.set(key(c.t, c.id), stampedUpdatedAtOf(parsed.data as Rec));
      return local ? 'changed' : 'new';
    } catch (e) {
      quarantineItem(c.t, c.id, c, e instanceof Error ? e.message : String(e));
      return 'quarantined';
    }
  }

  function applyLog(raw: unknown): 'added' | 'known' | 'quarantined' {
    const parsed = ReviewLogSchema.safeParse(raw);
    if (!parsed.success) {
      const id = (raw as { id?: unknown } | null)?.id;
      quarantineItem('reviewLogs', typeof id === 'string' ? id : '', raw, parsed.error.message);
      return 'quarantined';
    }
    if (host.logs.has(parsed.data.id)) return 'known';
    host.logs.set(parsed.data.id, parsed.data);
    return 'added';
  }

  const repo: SyncRepository = {
    getState: () => Promise.resolve(state ? { ...state } : null),
    setState: (s) => {
      state = { ...s };
      return Promise.resolve();
    },
    pending: (limit) => {
      const rows = [...outbox.values()].sort((a, b) => a.seq - b.seq).slice(0, limit);
      const changes: ChangeRecord[] = [];
      const logs: ReviewLog[] = [];
      const marks: OutboxMark[] = [];
      for (const r of rows) {
        marks.push({ t: r.t, id: r.id, rev: r.rev });
        if (r.t === 'reviewLogs') {
          const l = host.logs.get(r.id);
          if (l) logs.push(l);
        } else {
          const rec = host.get(r.t, r.id);
          if (rec) changes.push(buildChange(r.t, rec, recordClocks(r.t, rec), [...r.paths]));
        }
      }
      return Promise.resolve({ changes, logs, marks });
    },
    ack: (marks) => {
      for (const m of marks) {
        const row = outbox.get(key(m.t, m.id));
        if (row && row.rev === m.rev) outbox.delete(key(m.t, m.id));
      }
      return Promise.resolve();
    },
    applyRemote: (changes, logs, purged) => {
      const recompute = new Set<Id>();
      let quarantined = 0;
      for (const c of changes) {
        const r = applyChange(c);
        if (r === 'quarantined') quarantined++;
        else if (r === 'new' && c.t === 'cards') recompute.add(c.id);
      }
      for (const raw of logs) {
        const r = applyLog(raw);
        if (r === 'quarantined') quarantined++;
        else if (r === 'added') recompute.add((raw as ReviewLog).cardId);
      }
      for (const p of purged) {
        const rec = host.get(p.t, p.id);
        const cl = rec && recordClocks(p.t, rec);
        if (rec && cl && keepsPurged(rec, cl, p.h)) {
          enqueue(p.t, p.id, Object.keys(cl));
          continue;
        }
        host.remove(p.t, p.id);
        clocks.delete(key(p.t, p.id));
        stamped.delete(key(p.t, p.id));
        outbox.delete(key(p.t, p.id));
      }
      host.changed();
      const present = [...recompute].filter((id) => host.get('cards', id));
      for (const id of present) recomputeQueue.add(id);
      return Promise.resolve({ cardsToRecompute: present, quarantined });
    },
    scanAll: (after, limit) => {
      const items: ScanCursor[] = [];
      for (const t of TABLE_ORDER)
        for (const r of host.all(t))
          if (!isUnsavedSettings(t, r)) items.push({ t, id: syncRecordId(t, r) });
      items.sort((a, b) => {
        const ta = TABLE_ORDER.indexOf(a.t as SyncedTable);
        const tb = TABLE_ORDER.indexOf(b.t as SyncedTable);
        return ta - tb || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
      });
      for (const l of [...host.logs.keys()].sort()) items.push({ t: 'reviewLogs', id: l });
      const rank = (c: ScanCursor): number =>
        c.t === 'reviewLogs' ? TABLE_ORDER.length : TABLE_ORDER.indexOf(c.t);
      const start = after
        ? items.findIndex(
            (i) => rank(i) > rank(after) || (rank(i) === rank(after) && i.id > after.id),
          )
        : 0;
      const page = start < 0 ? [] : items.slice(start, start + limit);
      const changes: ChangeRecord[] = [];
      const logs: ReviewLog[] = [];
      for (const i of page) {
        if (i.t === 'reviewLogs') logs.push(host.logs.get(i.id)!);
        else {
          const rec = host.get(i.t, i.id)!;
          const stored = clocks.get(key(i.t, i.id));
          const eff = effectiveClocks(
            i.t,
            rec,
            stored,
            stamped.get(key(i.t, i.id)),
            host.deviceId(),
            state?.clockOffsetMs ?? 0,
          );
          changes.push(buildChange(i.t, rec, eff));
        }
      }
      const end = start < 0 ? items.length : start + limit;
      return Promise.resolve({
        changes,
        logs,
        next: end < items.length && page.length > 0 ? page[page.length - 1]! : null,
      });
    },
    outboxSize: () => Promise.resolve(outbox.size),
    reset: () => {
      clocks.clear();
      stamped.clear();
      outbox.clear();
      quarantine.length = 0;
      recomputeQueue.clear();
      state = null;
      return Promise.resolve();
    },
    retryQuarantine: () => {
      const rows = quarantine.splice(0);
      let applied = 0;
      const recompute = new Set<Id>();
      for (const q of rows) {
        if (q.t === 'reviewLogs') {
          const r = applyLog(q.raw);
          if (r !== 'quarantined') applied++;
          if (r === 'added') recompute.add((q.raw as ReviewLog).cardId);
        } else {
          const r = applyChange(q.raw as ChangeRecord);
          if (r !== 'quarantined') applied++;
          if (r === 'new' && q.t === 'cards') recompute.add(q.id);
        }
      }
      if (applied > 0) host.changed();
      return Promise.resolve({
        applied,
        cardsToRecompute: [...recompute].filter((id) => host.get('cards', id)),
      });
    },
    outboxMarks: () =>
      Promise.resolve(
        [...outbox.values()]
          .sort((a, b) => a.seq - b.seq)
          .map((r) => ({ t: r.t, id: r.id, rev: r.rev })),
      ),
    restamp: (marks) => {
      let n = 0;
      const fresh = formatHlc({
        ms: host.now() + (state?.clockOffsetMs ?? 0),
        counter: 0,
        node: host.deviceId(),
      });
      const last = hlc().last;
      const reset = resetLastIfAhead(last, fresh);
      if (reset !== last) {
        const offset = () => state?.clockOffsetMs ?? 0;
        clock = new HlcClock(host.deviceId(), () => host.now() + offset(), reset);
      }
      for (const m of marks) {
        const row = outbox.get(key(m.t, m.id));
        if (!row || row.t === 'reviewLogs') continue;
        const rec = host.get(row.t, row.id);
        if (!rec) continue;
        const cl = { ...recordClocks(row.t, rec) };
        for (const p of row.paths) cl[p] = fresh;
        if ('updatedAt' in cl) cl.updatedAt = fresh;
        if (!clocks.has(key(row.t, row.id)))
          stamped.set(key(row.t, row.id), stampedUpdatedAtOf(rec));
        clocks.set(key(row.t, row.id), cl);
        row.rev++;
        n++;
      }
      return Promise.resolve(n);
    },
    ensureQueued: (keys) => {
      for (const k of keys) {
        if (outbox.has(key(k.t, k.id))) continue;
        if (k.t === 'reviewLogs') {
          if (host.logs.has(k.id)) enqueue(k.t, k.id, []);
          continue;
        }
        const rec = host.get(k.t, k.id);
        if (!rec) continue;
        enqueue(k.t, k.id, Object.keys(recordClocks(k.t, rec)));
      }
      return Promise.resolve();
    },
    repairStaleClocks: () => {
      let n = 0;
      for (const t of TABLE_ORDER)
        for (const rec of host.all(t)) {
          if (isUnsavedSettings(t, rec)) continue;
          const id = syncRecordId(t, rec);
          const stored = clocks.get(key(t, id));
          if (stored && !hasStaleClocks(rec, stamped.get(key(t, id)))) {
            if (isLiveOversized(t, rec)) enqueue(t, id, Object.keys(stored));
            continue;
          }
          const h = hlc().tick();
          const paths = valuePaths(t, rec);
          const next: FieldClocks = { ...stored };
          for (const p of paths) next[p] = h;
          clocks.set(key(t, id), next);
          stamped.set(key(t, id), stampedUpdatedAtOf(rec));
          enqueue(t, id, paths);
          n++;
        }
      return Promise.resolve(n);
    },
    reviveDecksInUse: (goneName) => {
      const unreadable = new Set(quarantine.filter((q) => q.t !== 'reviewLogs').map((q) => q.id));
      const isLive = (x: Rec | undefined): boolean => x?.deletedAt === null;
      const used = new Set(
        host
          .all('notes')
          .filter((x) => isLive(x) && !unreadable.has(x.id as Id))
          .map((n) => n.deckId as Id),
      );
      let n = 0;
      for (const id of used) {
        const before = host.get('decks', id) as Deck | undefined;
        if (before?.deletedAt === null) continue;
        if (!before && unreadable.has(id)) continue;
        const liveDecks = host.all('decks').filter(isLive) as unknown as Deck[];
        const at = new Date(host.now()).toISOString();
        const after = revivedDeck(id, before, liveDecks, goneName, at);
        ledger.stamp('decks', before, after);
        host.put('decks', after);
        n++;
      }
      if (n > 0) host.changed();
      return Promise.resolve(n);
    },
    queueRecompute: (ids) => {
      for (const id of ids) recomputeQueue.add(id);
      return Promise.resolve();
    },
    recomputeQueue: () => {
      const present = [...recomputeQueue].filter((id) => host.get('cards', id));
      recomputeQueue.clear();
      for (const id of present) recomputeQueue.add(id);
      return Promise.resolve(present);
    },
    clearRecompute: (ids) => {
      for (const id of ids) recomputeQueue.delete(id);
      return Promise.resolve();
    },
  };
  return { ledger, repo };
}
