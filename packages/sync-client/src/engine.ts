import type {
  CardSchedule,
  Id,
  KarteiStore,
  OutboxMark,
  OutboxTable,
  ReviewLog,
  ScanCursor,
  SyncRepository,
  SyncState,
} from '@kartei/core';
import {
  PULL_MAX_ITEMS,
  PUSH_MAX_ITEMS,
  SYNC_PROTOCOL_VERSION,
  type HelloResponse,
  type PushRequest,
  type PushResponse,
  isDeleted,
  isRecordTooLarge,
} from '@kartei/sync-protocol';
import { backoffDelay } from './backoff.js';
import {
  SyncTransportError,
  classifyFailure,
  syncErrorKind,
  type SyncErrorKind,
  type SyncTransport,
} from './transport.js';
import { defaultTimers, noLock, type SyncLock, type Timers } from './timers.js';
import type { SyncReason } from './triggers.js';

/** Offsets up to this size are ignored (ADR 0017 section 1). */
export const CLOCK_OFFSET_THRESHOLD_MS = 2_000;

/**
 * More entries than this refused one by one in a single push: the request format itself does not
 * fit, isolating entries would only flood the server. The cycle fails as a whole instead.
 */
const MAX_REFUSED_PER_PUSH = 20;
/** After this time refused rows are offered again, the server may have been updated. */
const FORGET_REFUSED_MS = 60 * 60_000;

/** What happened to the single entries of a packet that had to be split; keys are `table/id`. */
interface PacketRefusals {
  refused: Set<string>;
  /** How many of them cost a request of their own; records that are too big do not. */
  tries: number;
  unsent: Set<string>;
  accepted: number;
  /** Why the last entry was refused. */
  lastError?: Error;
}

/** Something the user does not have to act on but that belongs in the log. Never holds content. */
export interface SyncProblem {
  what:
    | 'cycle'
    | 'recompute'
    /** The server cannot store these entries; they stay on this device and in the outbox. */
    | 'refused'
    /** The server drops these entries for good (size or format); they stay on this device. */
    | 'dropped'
    | 'listener';
  count?: number;
  kind?: SyncErrorKind;
  error?: unknown;
}

export interface SyncEngineDeps {
  /** Needs `store.sync`; the engine only talks to the store through its public repositories. */
  store: KarteiStore;
  transport: SyncTransport;
  /** Raw device time in ms (the engine computes the server offset itself). */
  clock: () => number;
  /** Rebuilds `card.schedule` from logs (`recomputeSchedule` of `@kartei/scheduler`). */
  recompute: (cardId: Id, logs: readonly ReviewLog[]) => Promise<CardSchedule>;
  /** Bound account of the signed-in user; null when signed out. Change via `setAccount`. */
  accountId: string | null;
  lock?: SyncLock;
  /** Name for a deck that is gone for good although notes still belong to it. */
  goneDeckName?: string;
  random?: () => number;
  timers?: Timers;
  /** Items per push (at most 500). */
  batchSize?: number;
  /** Lets the host breathe between pages; default is a macrotask-free microtask yield. */
  yieldControl?: () => Promise<void>;
  /**
   * Media hooks (ADR 0018 section 6): `afterPush` runs after the data push (upload of blobs),
   * `afterPull` after the pull (prefetch). Their failures never fail the sync cycle.
   */
  media?: {
    afterPush?: (signal: AbortSignal) => Promise<unknown>;
    afterPull?: (signal: AbortSignal) => Promise<unknown>;
    /** Receives failures of the hooks (they are not rethrown). */
    onError?: (e: unknown) => void;
  };
  /** Receives every failure the engine survives, for the host's log. */
  onProblem?: (p: SyncProblem) => void;
}

export type SyncOutcome =
  | { kind: 'ok'; pushed: number; pulled: number; stuck: number; recomputeFailures: number }
  | { kind: 'dataLoss' }
  | { kind: 'accountMismatch' }
  | { kind: 'accountNotEmpty' }
  | { kind: 'updateRequired' }
  | { kind: 'unauthorized' }
  | { kind: 'signedOut' }
  | { kind: 'busy' }
  /** `stop()` or an account change ended the cycle before its next request. */
  | { kind: 'aborted' }
  | { kind: 'error'; message: string; retryInMs: number };

export type SyncStatusName =
  | 'idle'
  | 'syncing'
  | 'retrying'
  | 'dataLoss'
  | 'accountMismatch'
  | 'updateRequired'
  | 'unauthorized'
  | 'signedOut';

/** What the UI shows (ADR 0017 sections 9, 10, 12). */
export interface SyncStatusView {
  status: SyncStatusName;
  /** Outbox rows not yet acknowledged (refreshed after each cycle and by `refreshPending`). */
  pending: number;
  lastSuccessAt: string | null;
  lastError: string | null;
  /** What kind of problem `lastError` is, so the UI can say what helps. */
  lastErrorKind: SyncErrorKind | null;
  /** Consecutive failed cycles. */
  failures: number;
  /** Device time at which the next automatic retry runs, or null. */
  nextRetryAt: number | null;
  /** Outbox rows the server refused as `clockAhead` and that stay queued. */
  stuck: number;
  /** Outbox rows the server could not store at all; they stay queued and on this device. */
  refused: number;
}

type Mode = 'normal' | 'restore' | 'adopt' | 'ignore';

const DEFAULT_STATE: SyncState = {
  accountId: null,
  instanceId: null,
  cursor: 0,
  lastPushSeq: 0,
  clockOffsetMs: 0,
  lastSuccessAt: null,
  status: 'idle',
};

/** The transport as the engine uses it: context added and abort checked by the guard. */
interface GuardedTransport {
  hello(r: Parameters<SyncTransport['hello']>[0]): ReturnType<SyncTransport['hello']>;
  push(r: Parameters<SyncTransport['push']>[0]): ReturnType<SyncTransport['push']>;
  pull(cursor: number, limit: number, deviceId: string): ReturnType<SyncTransport['pull']>;
}

class Abort extends Error {
  constructor(readonly outcome: SyncOutcome) {
    super(outcome.kind);
  }
}

export class SyncEngine {
  private readonly sync: SyncRepository;
  private readonly lock: SyncLock;
  private readonly random: () => number;
  private readonly timers: Timers;
  private readonly batch: number;
  private readonly yieldControl: () => Promise<void>;
  private accountId: string | null;
  private view: SyncStatusView = {
    status: 'idle',
    pending: 0,
    lastSuccessAt: null,
    lastError: null,
    lastErrorKind: null,
    failures: 0,
    nextRetryAt: null,
    stuck: 0,
    refused: 0,
  };
  private readonly listeners = new Set<(s: SyncStatusView) => void>();
  private current: Promise<SyncOutcome> | null = null;
  private rerun = false;
  private retryHandle: unknown = null;
  private repaired = false;
  private stopped = false;
  /** Outbox rows the server could not read, by the revision it saw; an edit makes them new. */
  private readonly refusedRevs = new Map<string, number>();
  private refusedSince = 0;
  /** Set by 426 until the app is replaced, and by 401 until `setAccount`/manual retry. */
  private blocked: 'updateRequired' | 'unauthorized' | null = null;
  /** Aborted by `stop()` and by an account change; one per running cycle. */
  private cycleAbort = new AbortController();
  private readonly deps: Omit<SyncEngineDeps, 'transport'> & { transport: GuardedTransport };

  constructor(deps: SyncEngineDeps) {
    // Every request goes through the guard: no request leaves after stop() or an account change,
    // and each one carries the account the cycle was started for (ADR 0017 section 10).
    const raw = deps.transport;
    const ctx = () => {
      const signal = this.cycleAbort.signal;
      if (signal.aborted || this.accountId === null) throw new Abort({ kind: 'aborted' });
      return { accountId: this.accountId, signal };
    };
    this.deps = {
      ...deps,
      transport: {
        hello: (r) => raw.hello(r, ctx()),
        push: (r) => raw.push(r, ctx()),
        pull: (cursor, limit, deviceId) => raw.pull(cursor, limit, deviceId, ctx()),
      },
    };
    if (!deps.store.sync) throw new Error('SyncEngine needs a store with a sync repository');
    this.sync = deps.store.sync;
    this.lock = deps.lock ?? noLock;
    this.random = deps.random ?? Math.random;
    this.timers = deps.timers ?? defaultTimers;
    this.batch = Math.min(deps.batchSize ?? PUSH_MAX_ITEMS, PUSH_MAX_ITEMS);
    this.yieldControl = deps.yieldControl ?? (() => Promise.resolve());
    this.accountId = deps.accountId;
    if (this.accountId === null) this.view.status = 'signedOut';
  }

  /** Current status snapshot. */
  getStatus(): SyncStatusView {
    return { ...this.view };
  }

  subscribe(listener: (s: SyncStatusView) => void): () => void {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  }

  /** Re-reads the outbox size, call after local writes if the UI shows it. */
  async refreshPending(): Promise<void> {
    this.patch({ pending: await this.sync.outboxSize() });
  }

  /** Sign-in state changed. Signing in clears a 401 pause and starts a cycle. */
  setAccount(accountId: string | null): void {
    if (accountId !== this.accountId) this.abortCycle();
    this.accountId = accountId;
    if (this.blocked === 'unauthorized') this.blocked = null;
    this.patch({ status: accountId === null ? 'signedOut' : 'idle' });
    if (accountId !== null) this.request('manual');
  }

  /**
   * Asks for a cycle; requests during a run collapse into one follow-up run. Backoff is
   * respected except for `manual` and `online`.
   */
  request(reason: SyncReason): void {
    this.start(reason);
  }

  /** `retry` is the engine's own follow-up: as urgent as `manual`, but refused rows stay known. */
  private start(reason: SyncReason | 'retry'): void {
    const urgent = reason === 'manual' || reason === 'retry';
    if (this.stopped || this.blocked === 'updateRequired') return;
    if (this.current) {
      this.rerun = true;
      return;
    }
    if (this.retryHandle !== null) {
      if (!urgent && reason !== 'online') return;
      this.clearRetry();
    }
    if (this.blocked === 'unauthorized' && !urgent) return;
    if (reason === 'manual') this.forgetRefused();
    void this.run('normal');
  }

  /** Runs a cycle now (or joins the running one) and reports its outcome. */
  syncNow(): Promise<SyncOutcome> {
    if (this.stopped) return Promise.resolve({ kind: 'busy' });
    if (!this.current) this.forgetRefused();
    this.clearRetry();
    if (this.blocked === 'unauthorized') this.blocked = null;
    return this.current ?? this.run('normal');
  }

  /** Restores the server from this device (ADR 0017 section 9). Allowed in status dataLoss. */
  restoreServerFromDevice(): Promise<SyncOutcome> {
    return this.explicit('restore');
  }

  /** "Ignore" after data loss: full pull, no restore (ADR 0017 section 9). */
  ignoreDataLoss(): Promise<SyncOutcome> {
    return this.explicit('ignore');
  }

  /**
   * After `accountMismatch`: takes the local data into the current, empty account. Answers
   * `accountNotEmpty` if the account already has data (ADR 0017 section 10).
   */
  adoptIntoCurrentAccount(): Promise<SyncOutcome> {
    return this.explicit('adopt');
  }

  /**
   * After `accountMismatch`, once the caller exported and emptied the local database: drops
   * clocks, outbox, quarantine and binding, then runs the normal first sync.
   */
  async discardBindingAndSync(): Promise<SyncOutcome> {
    await this.waitIdle();
    await this.sync.reset();
    this.patch({ status: this.accountId === null ? 'signedOut' : 'idle', lastSuccessAt: null });
    return this.syncNow();
  }

  /**
   * Tries quarantined items again (after an app update) and recomputes the affected cards.
   * Returns how many items were applied. The cycle also does this after every successful pull.
   */
  async retryQuarantine(): Promise<number> {
    const res = await this.sync.retryQuarantine();
    await this.recomputeCards(res.cardsToRecompute);
    return res.applied;
  }

  stop(): void {
    this.stopped = true;
    this.abortCycle();
    this.clearRetry();
  }

  /** Ends the running cycle at its next request; the next cycle gets a fresh signal. */
  private abortCycle(): void {
    this.cycleAbort.abort();
  }

  // ---------------------------------------------------------------------------------------

  private async explicit(mode: Mode): Promise<SyncOutcome> {
    await this.waitIdle();
    this.clearRetry();
    return this.run(mode);
  }

  private async waitIdle(): Promise<void> {
    while (this.current) await this.current; // run() never rejects
  }

  private run(mode: Mode): Promise<SyncOutcome> {
    if (this.cycleAbort.signal.aborted) this.cycleAbort = new AbortController();
    const signal = this.cycleAbort.signal;
    const p = (async (): Promise<SyncOutcome> => {
      this.patch({ status: 'syncing' });
      let outcome: SyncOutcome;
      try {
        const res = await this.lock(() => this.cycle(mode));
        outcome = res === 'busy' ? { kind: 'busy' } : res;
      } catch (e) {
        // an aborted cycle is not a failure: no backoff, the caller already moved on
        outcome = signal.aborted ? { kind: 'aborted' } : this.fail(e);
      }
      this.settle(outcome);
      try {
        await this.refreshPending();
      } catch (e) {
        this.patch(this.errorView(e));
      }
      return outcome;
    })();
    this.current = p;
    void p.then(() => {
      this.current = null;
      if (this.rerun) {
        this.rerun = false;
        if (this.retryHandle === null) this.start('retry');
      }
    });
    return p;
  }

  /** Status for outcomes that end a cycle without an error and without `fail`. */
  private settle(o: SyncOutcome): void {
    const status: Partial<Record<SyncOutcome['kind'], SyncStatusName>> = {
      signedOut: 'signedOut',
      dataLoss: 'dataLoss',
      accountMismatch: 'accountMismatch',
      accountNotEmpty: 'accountMismatch',
      busy: 'idle',
      aborted: this.accountId === null ? 'signedOut' : 'idle',
    };
    const s = status[o.kind];
    if (s && !(o.kind === 'aborted' && this.stopped)) this.patch({ status: s });
  }

  private fail(e: unknown): SyncOutcome {
    if (e instanceof Abort) {
      const o = e.outcome;
      if (o.kind === 'dataLoss') this.patch({ status: 'dataLoss' });
      else if (o.kind === 'accountMismatch') this.patch({ status: 'accountMismatch' });
      return o;
    }
    const failed = this.errorView(e);
    const message = failed.lastError;
    this.report({ what: 'cycle', kind: failed.lastErrorKind, error: e });
    switch (classifyFailure(e)) {
      case 'updateRequired':
        this.blocked = 'updateRequired';
        void this.persistStatus('updateRequired');
        this.patch({ status: 'updateRequired', ...failed });
        return { kind: 'updateRequired' };
      // The cookie belongs to another user than this engine's account: same pause as 401, the
      // host re-reads the account (ADR 0017 section 10) and replaces the engine.
      case 'accountMismatch':
      case 'unauthorized':
        this.blocked = 'unauthorized';
        this.patch({ status: 'unauthorized', ...failed });
        return { kind: 'unauthorized' };
      default: {
        const failures = this.view.failures + 1;
        const delay = backoffDelay(failures - 1, this.random);
        this.clearRetry();
        const at = this.deps.clock() + delay;
        this.retryHandle = this.timers.setTimeout(() => {
          this.retryHandle = null;
          this.start('retry');
        }, delay);
        this.patch({ status: 'retrying', failures, ...failed, nextRetryAt: at });
        return { kind: 'error', message, retryInMs: delay };
      }
    }
  }

  private async persistStatus(status: SyncState['status']): Promise<void> {
    try {
      const s = (await this.sync.getState()) ?? DEFAULT_STATE;
      await this.sync.setState({ ...s, status });
    } catch (e) {
      // the status is also kept in memory; surface the storage problem
      this.patch(this.errorView(e));
    }
  }

  private clearRetry(): void {
    if (this.retryHandle !== null) this.timers.clearTimeout(this.retryHandle);
    this.retryHandle = null;
    if (this.view.nextRetryAt !== null) this.patch({ nextRetryAt: null });
  }

  private patch(p: Partial<SyncStatusView>): void {
    this.view = { ...this.view, ...p };
    const snapshot = this.getStatus();
    // A broken listener must not end a cycle halfway or keep the others from hearing about it.
    for (const l of this.listeners) {
      try {
        l(snapshot);
      } catch (e) {
        this.report({ what: 'listener', error: e });
      }
    }
  }

  private errorView(e: unknown): { lastError: string; lastErrorKind: SyncErrorKind } {
    return {
      lastError: e instanceof Error ? e.message : String(e),
      lastErrorKind: syncErrorKind(e),
    };
  }

  private forgetRefused(): void {
    this.refusedRevs.clear();
    this.refusedSince = this.deps.clock();
  }

  private report(p: SyncProblem): void {
    // Also called while a failed cycle winds down: a broken callback must not end syncing for good.
    try {
      this.deps.onProblem?.(p);
    } catch (e) {
      console.error('sync problem callback failed', e);
    }
  }

  // ---------------------------------------------------------------------------------------

  private async cycle(mode: Mode): Promise<SyncOutcome> {
    const { transport } = this.deps;
    const account = this.accountId;
    if (account === null) return { kind: 'signedOut' };
    let state: SyncState = (await this.sync.getState()) ?? { ...DEFAULT_STATE };
    const save = async (patch: Partial<SyncState>): Promise<void> => {
      state = { ...state, ...patch };
      await this.sync.setState(state);
    };

    if (mode !== 'adopt' && state.accountId !== null && state.accountId !== account) {
      await save({ status: 'accountMismatch' });
      return { kind: 'accountMismatch' };
    }
    if (state.status === 'accountMismatch' && state.accountId === account) state.status = 'idle';
    if (mode === 'normal' && state.status === 'dataLoss') return { kind: 'dataLoss' };

    const deviceId = await this.deps.store.settings.getDeviceId();
    const fresh = mode === 'adopt';
    const sentAt = this.deps.clock();
    const hello = await transport.hello({
      deviceId,
      cursor: fresh ? 0 : state.cursor,
      lastPushSeq: fresh ? 0 : state.lastPushSeq,
      instanceId: fresh ? null : state.instanceId,
    });
    const receivedAt = this.deps.clock();
    const offset = hello.serverTime - (sentAt + receivedAt) / 2;
    await save({
      clockOffsetMs: Math.abs(offset) > CLOCK_OFFSET_THRESHOLD_MS ? Math.round(offset) : 0,
    });

    // An interrupted full upload (initial, adopt, restore) is resumed until it completed (ADR
    // 0017 section 9); the flag is persisted before anything else is bound or reset.
    const startUpload = { after: null } as const;
    let fullUpload = false;
    if (mode === 'adopt') {
      if (!hello.accountEmpty) return { kind: 'accountNotEmpty' };
      await save({
        accountId: account,
        instanceId: hello.instanceId,
        cursor: 0,
        lastPushSeq: 0,
        fullUploadPending: startUpload,
      });
      fullUpload = true;
    } else if (mode === 'restore' || mode === 'ignore') {
      await save({
        instanceId: hello.instanceId,
        cursor: 0,
        lastPushSeq: 0,
        ...(mode === 'restore' ? { fullUploadPending: startUpload } : {}),
      });
      fullUpload = mode === 'restore';
    } else if (hello.status === 'dataLoss') {
      await save({ status: 'dataLoss' });
      throw new Abort({ kind: 'dataLoss' });
    } else if (state.accountId === null) {
      await save({ accountId: account, fullUploadPending: startUpload });
      fullUpload = true;
    } else if (state.fullUploadPending) {
      fullUpload = true;
    }
    await save({ status: 'idle', instanceId: hello.instanceId });

    let pushed = 0;
    if (!this.repaired) {
      // Records written by a rolled-back older image carry no or outdated field clocks. The
      // check scans every record, so it runs once per engine start (also before a full upload,
      // so the repaired clocks and the outbox are consistent afterwards).
      await this.sync.repairStaleClocks();
    }
    this.repaired = true;
    let out: Awaited<ReturnType<typeof this.pushOutbox>> | undefined;
    if (fullUpload) {
      const up = await this.uploadAll(
        deviceId,
        hello,
        state,
        save,
        state.fullUploadPending?.after ?? null,
      );
      pushed += up.sent;
      // Not a single entry got through: the outbox would only run into the same wall now.
      if (up.seen.unsent.size > 0 && up.seen.accepted === 0)
        out = { pushed: 0, stuck: 0, refused: up.seen.refused.size, failure: up.seen.lastError };
    }
    out ??= await this.pushOutbox(deviceId, hello, state, save);
    pushed += out.pushed;
    const { stuck, refused, failure } = out;
    await this.mediaHook('afterPush');

    const pull = await this.pullAll(deviceId, hello, () => state, save);
    // items quarantined by an older app version may be readable now; failed recomputes retry
    pull.failures += await this.afterPull();
    // Everything is here now: a deck deleted elsewhere returns if notes added here still need it.
    if (failure === undefined) {
      const revived = await this.sync.reviveDecksInUse(this.deps.goneDeckName ?? 'Deck');
      if (revived > 0) pushed += (await this.pushOutbox(deviceId, hello, state, save)).pushed;
    }
    await this.mediaHook('afterPull');
    if (failure !== undefined) {
      // Nothing at all was accepted: probably the server's fault. The pull was still worth it.
      this.patch({ stuck, refused });
      throw failure;
    }
    await save({ lastSuccessAt: new Date(this.deps.clock() + state.clockOffsetMs).toISOString() });
    this.patch({
      status: 'idle',
      failures: 0,
      lastError: null,
      lastErrorKind: null,
      nextRetryAt: null,
      lastSuccessAt: state.lastSuccessAt,
      stuck,
      refused,
    });
    return { kind: 'ok', pushed, pulled: pull.pulled, stuck, recomputeFailures: pull.failures };
  }

  private async mediaHook(name: 'afterPush' | 'afterPull'): Promise<void> {
    const signal = this.cycleAbort.signal;
    if (signal.aborted) throw new Abort({ kind: 'aborted' });
    try {
      await this.deps.media?.[name]?.(signal);
    } catch (e) {
      this.deps.media?.onError?.(e);
    }
  }

  /**
   * Pushes a packet without the changes that are too big on their own: uploading them only to have
   * them refused would cost megabytes each time. One that also deletes goes out, once: the server
   * takes the deletion if it knows the record.
   */
  private async pushFitting(
    packet: PushRequest,
    seen: PacketRefusals,
  ): Promise<{ rejected: PushResponse['rejected']; maxSeq: number }> {
    const changes = packet.changes.filter((c) => !isRecordTooLarge(c) || isDeleted(c.f));
    const sent = new Set(changes);
    for (const c of packet.changes) if (!sent.has(c)) seen.refused.add(`${c.t}/${c.id}`);
    if (changes.length + packet.logs.length === 0) return { rejected: [], maxSeq: 0 };
    return this.pushPacket({ ...packet, changes }, seen);
  }

  /**
   * Pushes a packet. If the server refuses it as a whole (413 too big, 400 for an entry it cannot
   * read or store) the packet is halved until the culprit stands alone, so one broken entry never
   * blocks the others. A single entry that is too big or unreadable lands in `seen.refused` and
   * must stay queued. After too many of them the rest of the packet is left for later
   * (`seen.unsent`).
   */
  private async pushPacket(
    packet: PushRequest,
    seen: PacketRefusals = { refused: new Set(), tries: 0, unsent: new Set(), accepted: 0 },
  ): Promise<{ rejected: PushResponse['rejected']; maxSeq: number }> {
    if (seen.tries > MAX_REFUSED_PER_PUSH) {
      for (const c of packet.changes) seen.unsent.add(`${c.t}/${c.id}`);
      for (const l of packet.logs) seen.unsent.add(`reviewLogs/${l.id}`);
      return { rejected: [], maxSeq: 0 };
    }
    try {
      const res = await this.deps.transport.push(packet);
      this.reportDropped(res.rejected);
      // Kept in the outbox like unreadable entries: once shortened, a record goes out completely.
      const tooLarge = res.rejected.filter((r) => r.reason === 'tooLarge');
      for (const r of tooLarge) seen.refused.add(`${r.t}/${r.id}`);
      seen.accepted += packet.changes.length + packet.logs.length - tooLarge.length;
      return { rejected: res.rejected, maxSeq: res.maxSeq };
    } catch (e) {
      const status = e instanceof SyncTransportError ? e.status : undefined;
      const tooBig = status === 413;
      const unreadable = status === 400 && (e as SyncTransportError).code === 'validation';
      if (!tooBig && !unreadable) throw e;
      const { changes, logs } = packet;
      const n = changes.length + logs.length;
      if (n > 1) {
        const half = Math.ceil(n / 2);
        const cut = Math.max(0, half - changes.length);
        const first = await this.pushPacket(
          { ...packet, changes: changes.slice(0, half), logs: logs.slice(0, cut) },
          seen,
        );
        const second = await this.pushPacket(
          { ...packet, changes: changes.slice(half), logs: logs.slice(cut) },
          seen,
        );
        return {
          rejected: [...first.rejected, ...second.rejected],
          maxSeq: Math.max(first.maxSeq, second.maxSeq),
        };
      }
      const change = changes[0];
      const only = change
        ? { t: change.t, id: change.id }
        : logs[0] && { t: 'reviewLogs' as const, id: logs[0].id };
      if (!only) throw e;
      seen.refused.add(`${only.t}/${only.id}`);
      seen.tries++;
      // Too big is about this one entry, never a sign that the server refuses everything.
      if (tooBig) seen.accepted++;
      else seen.lastError = e as SyncTransportError;
      return { rejected: [], maxSeq: 0 };
    }
  }

  private reportDropped(rejected: PushResponse['rejected']): void {
    const count = rejected.filter((r) => r.reason === 'invalid').length;
    if (count > 0) this.report({ what: 'dropped', count });
  }

  /**
   * Pushes every record with all clocks and all logs; idempotent (ADR 0017 section 9). Outbox
   * rows that existed before the scan are acknowledged afterwards (only if unchanged since and
   * not rejected), so the following outbox push does not send them a second time.
   */
  private async uploadAll(
    deviceId: string,
    hello: HelloResponse,
    state: SyncState,
    save: (p: Partial<SyncState>) => Promise<void>,
    resumeAfter: ScanCursor | null,
  ): Promise<{ sent: number; seen: PacketRefusals }> {
    const covered = await this.sync.outboxMarks();
    const rejected = new Set<string>();
    const ahead: Array<{ t: OutboxTable; id: Id }> = [];
    // For all pages: once too many entries were refused, the rest goes through the outbox later.
    const seen: PacketRefusals = { refused: new Set(), tries: 0, unsent: new Set(), accepted: 0 };
    let lastPushSeq = state.lastPushSeq;
    let after = resumeAfter;
    let sent = 0;
    for (;;) {
      const page = await this.sync.scanAll(after, this.batch);
      if (page.changes.length + page.logs.length > 0) {
        const res = await this.pushFitting(
          {
            deviceId,
            instanceId: hello.instanceId,
            changes: page.changes,
            logs: page.logs,
          },
          seen,
        );
        const entries = [
          ...page.changes.map((c) => ({ t: c.t, id: c.id })),
          ...page.logs.map((l) => ({ t: 'reviewLogs' as const, id: l.id })),
        ];
        for (const e of entries) {
          const key = `${e.t}/${e.id}`;
          if (!seen.refused.has(key) && !seen.unsent.has(key)) continue;
          rejected.add(key);
          ahead.push(e);
        }
        for (const r of res.rejected) {
          rejected.add(`${r.t}/${r.id}`);
          if (r.reason === 'clockAhead') ahead.push({ t: r.t as OutboxTable, id: r.id });
        }
        sent += page.changes.length + page.logs.length;
        lastPushSeq = Math.max(lastPushSeq, res.maxSeq);
        await save({ lastPushSeq });
      }
      // records without an outbox row would be dropped; queue them for the outbox push
      if (ahead.length > 0) await this.sync.ensureQueued(ahead.splice(0));
      if (page.next === null) break;
      after = page.next;
      await save({ fullUploadPending: { after } });
      await this.yieldControl();
    }
    // after a resume the earlier pages are not known to match `covered`; the outbox push repeats
    if (resumeAfter === null)
      await this.sync.ack(covered.filter((m) => !rejected.has(`${m.t}/${m.id}`)));
    // The server may have lost images as well (restored backup). Images already uploaded would only
    // be compared again after a day or a restart, so offer all of them to the next media run.
    await this.deps.store.media.enqueueAllUploads();
    await save({ fullUploadPending: null });
    return { sent, seen };
  }

  private async pushOutbox(
    deviceId: string,
    hello: HelloResponse,
    state: SyncState,
    save: (p: Partial<SyncState>) => Promise<void>,
  ): Promise<{ pushed: number; stuck: number; refused: number; failure?: Error | undefined }> {
    let pushed = 0;
    let lastPushSeq = state.lastPushSeq;
    if (this.deps.clock() - this.refusedSince > FORGET_REFUSED_MS) this.forgetRefused();
    // rows the server cannot store: they stay queued, but are not sent again for a while
    const refused = new Set<string>();
    const isRefused = (m: OutboxMark): boolean => {
      const known = this.refusedRevs.get(`${m.t}/${m.id}`) === m.rev;
      if (known) refused.add(`${m.t}/${m.id}`);
      return known;
    };
    const finish = (stuck: number) => {
      if (refused.size > 0) this.report({ what: 'refused', count: refused.size });
      return { pushed, stuck, refused: refused.size };
    };
    // rows already restamped in this push; a second clockAhead for them leaves them stuck
    const restamped = new Set<string>();
    for (;;) {
      // Refused rows are the oldest: look past them, or they would hide the rows behind them.
      const page = await this.sync.pending(this.batch + this.refusedRevs.size);
      const marks = page.marks.filter((m) => !isRefused(m)).slice(0, this.batch);
      if (marks.length === 0) return finish(0);
      const sending = new Set(marks.map((m) => `${m.t}/${m.id}`));
      const seen: PacketRefusals = { refused: new Set(), tries: 0, unsent: new Set(), accepted: 0 };
      let res: Awaited<ReturnType<typeof this.pushPacket>>;
      try {
        res = await this.pushFitting(
          {
            deviceId,
            instanceId: hello.instanceId,
            changes: page.changes.filter((c) => sending.has(`${c.t}/${c.id}`)),
            logs: page.logs.filter((l) => sending.has(`reviewLogs/${l.id}`)),
          },
          seen,
        );
      } finally {
        // Also after a failure, so the next cycle gets past them.
        for (const m of marks)
          if (seen.refused.has(`${m.t}/${m.id}`)) {
            this.refusedRevs.set(`${m.t}/${m.id}`, m.rev);
            refused.add(`${m.t}/${m.id}`);
          }
      }
      // clockAhead rows are restamped with the corrected clock and sent once more (ADR 0017
      // section 1); tooLarge rows stay (`seen.refused`), invalid ones would never be accepted.
      const ahead = new Set(
        res.rejected.filter((r) => r.reason === 'clockAhead').map((r) => `${r.t}/${r.id}`),
      );
      const ackable = marks.filter(
        ({ t, id }) =>
          !ahead.has(`${t}/${id}`) &&
          !seen.refused.has(`${t}/${id}`) &&
          !seen.unsent.has(`${t}/${id}`),
      );
      await this.sync.ack(ackable);
      pushed += ackable.length;
      lastPushSeq = Math.max(lastPushSeq, res.maxSeq);
      await save({ lastPushSeq });
      const retry = marks.filter(
        (m) => ahead.has(`${m.t}/${m.id}`) && !restamped.has(`${m.t}/${m.id}`),
      );
      if (retry.length > 0) {
        await this.sync.restamp(retry);
        for (const m of retry) restamped.add(`${m.t}/${m.id}`);
        continue;
      }
      // Too many refusals at once: the next cycle goes on behind them, the pull must not wait.
      if (seen.unsent.size > 0)
        return pushed > 0 ? finish(ahead.size) : { ...finish(ahead.size), failure: seen.lastError };
      if (ackable.length === 0 && seen.refused.size === 0) return finish(ahead.size);
      await this.yieldControl();
    }
  }

  /**
   * Recomputes schedules from logs. Cards that fail are persisted in the repository's recompute
   * queue and retried in the next cycle, so a failure never loses a card. Returns the failures.
   */
  private async recomputeCards(ids: readonly Id[]): Promise<number> {
    const ok: Id[] = [];
    const failed: Id[] = [];
    let firstError: unknown;
    for (const id of ids) {
      try {
        let logs = await this.deps.store.reviews.listByCard(id);
        // A rating given meanwhile adds a log; the schedule must not fall back behind it.
        for (;;) {
          await this.deps.store.cards.setSchedule(id, await this.deps.recompute(id, logs));
          const now = await this.deps.store.reviews.listByCard(id);
          if (now.length === logs.length) break;
          logs = now;
        }
        ok.push(id);
      } catch (e) {
        firstError ??= e;
        failed.push(id);
      }
    }
    if (failed.length > 0) {
      this.report({ what: 'recompute', count: failed.length, error: firstError });
      await this.sync.queueRecompute(failed);
    }
    if (ok.length > 0) await this.sync.clearRecompute(ok);
    return failed.length;
  }

  /** Quarantine retry and queued recomputes after a successful pull; returns failures. */
  private async afterPull(): Promise<number> {
    const q = await this.sync.retryQuarantine();
    const queued = await this.sync.recomputeQueue();
    return this.recomputeCards([...new Set([...q.cardsToRecompute, ...queued])]);
  }

  private async pullAll(
    deviceId: string,
    hello: HelloResponse,
    getState: () => SyncState,
    save: (p: Partial<SyncState>) => Promise<void>,
  ): Promise<{ pulled: number; failures: number }> {
    let pulled = 0;
    let failures = 0;
    for (;;) {
      const page = await this.deps.transport.pull(getState().cursor, PULL_MAX_ITEMS, deviceId);
      if (page.instanceId.toLowerCase() !== hello.instanceId.toLowerCase()) {
        await save({ status: 'dataLoss' });
        throw new Abort({ kind: 'dataLoss' });
      }
      const res = await this.sync.applyRemote(page.changes, page.logs, page.purged);
      failures += await this.recomputeCards(res.cardsToRecompute);
      pulled += page.changes.length + page.logs.length + page.purged.length;
      await save({ cursor: page.cursor });
      if (!page.hasMore) return { pulled, failures };
      await this.yieldControl();
    }
  }
}

export function createSyncEngine(deps: SyncEngineDeps): SyncEngine {
  return new SyncEngine(deps);
}

export { SYNC_PROTOCOL_VERSION };
