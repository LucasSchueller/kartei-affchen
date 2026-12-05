import { DEFAULT_SETTINGS, type ReviewLog } from '@kartei/core';
import { initialSchedule, snapshotFromSettings } from '@kartei/scheduler';
import { describe, expect, it } from 'vitest';
import {
  SESSION_SNAPSHOT_VERSION,
  dispatch,
  replay,
  restoreSession,
  toSnapshot,
  undo,
  type RestoreContext,
  type Session,
  type SessionConfig,
} from './index.js';

const id = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const [A, B, C, D] = [1, 2, 3, 4].map(id) as [string, string, string, string];
const T0 = Date.parse('2026-01-01T10:00:00.000Z');
const at = (sec: number): string => new Date(T0 + sec * 1000).toISOString();
const SID = id(500);
const ROOT = id(900);

const config: SessionConfig = {
  selection: 'due',
  order: 'fixed',
  subdeckMode: 'sequential',
  failedHandling: 'endOfRun',
  failedAfterN: 2,
  learningStepsMs: [60_000],
  maxRetryRounds: null,
  countsForFsrs: true,
  ratingScheme: 'four',
  resumeInterrupted: true,
  tiers: ['kern', 'vertiefung'],
};

const base = (events: Session['events'] = []): Session => ({
  plan: { cardIds: [A, B, C, D], deckOf: { [A]: ROOT, [B]: ROOT, [C]: ROOT, [D]: ROOT }, seed: 3 },
  config,
  events,
});

const meta = (failedEver: string[] = []) => ({
  id: SID,
  rootDeckId: ROOT,
  status: 'active' as const,
  studyDay: '2026-01-01',
  startedAt: at(0),
  updatedAt: at(10),
  failedEver,
});

const log = (n: number, cardId: string, rating: 1 | 2 | 3 | 4, extra: object = {}): ReviewLog => ({
  id: id(1000 + n),
  cardId,
  at: at(n),
  rating,
  durationMs: 1,
  mode: 'scheduled',
  countedForFsrs: true,
  kind: 'review',
  sessionId: SID,
  fsrsBefore: initialSchedule(),
  fsrsAfter: initialSchedule(),
  scheduler: snapshotFromSettings(DEFAULT_SETTINGS),
  deviceId: id(7),
  ...extra,
});

const ctx = (over: Partial<RestoreContext> = {}): RestoreContext => ({
  studyDay: '2026-01-01',
  liveCardIds: new Set([A, B, C, D]),
  sessionLogs: [],
  at: at(100),
  ...over,
});

const rate = (cardId: string, n: number, failed = false) =>
  ({ type: 'rate', cardId, logId: id(1000 + n), failed, at: at(n) }) as const;

describe('snapshot round trip', () => {
  it('restores the identical state through JSON', () => {
    let s = base();
    s = dispatch(s, rate(A, 1));
    s = dispatch(s, rate(B, 2, true));
    const snap = toSnapshot(s, meta([B]));
    expect(snap.schemaVersion).toBe(SESSION_SNAPSHOT_VERSION);
    const r = restoreSession(JSON.parse(JSON.stringify(snap)), ctx());
    expect(r.kind).toBe('ok');
    if (r.kind !== 'ok') return;
    expect(r.id).toBe(SID);
    expect(r.startedAt).toBe(at(0));
    expect(r.addedFromLogs).toBe(0);
    expect(r.removed).toEqual([]);
    expect(replay(r.session)).toEqual(replay(s));
    expect(r.session).toEqual(s);
  });

  it('carries unknown top-level fields through restore and save', () => {
    const snap = { ...toSnapshot(base(), meta()), future: { x: 1 } };
    const r = restoreSession(snap, ctx());
    if (r.kind !== 'ok') throw new Error('expected ok');
    expect(r.extra).toEqual({ future: { x: 1 } });
    const saved = toSnapshot(r.session, { ...meta(), extra: r.extra });
    expect(saved).toHaveProperty('future', { x: 1 });
    expect(saved.schemaVersion).toBe(1);
  });
});

describe('discard', () => {
  const snap = (over: object = {}, cfg: Partial<SessionConfig> = {}) => ({
    ...toSnapshot({ ...base(), config: { ...config, ...cfg } }, meta()),
    ...over,
  });
  it('unknown or newer version', () => {
    expect(restoreSession(snap({ schemaVersion: 2 }), ctx())).toEqual({
      kind: 'discard',
      reason: 'version',
    });
    expect(restoreSession(snap({ schemaVersion: 0 }), ctx())).toEqual({
      kind: 'discard',
      reason: 'version',
    });
  });
  it('invalid input never throws', () => {
    for (const raw of [
      null,
      undefined,
      'x',
      5,
      [],
      {},
      { schemaVersion: 'a' },
      snap({ plan: 1 }),
    ]) {
      expect(restoreSession(raw, ctx())).toEqual({ kind: 'discard', reason: 'invalid' });
    }
    expect(restoreSession(snap({ config: { ...config, order: 'zigzag' } }), ctx()).kind).toBe(
      'discard',
    );
  });
  it('finished, disabled, other day', () => {
    expect(restoreSession(snap({ status: 'finished' }), ctx())).toEqual({
      kind: 'discard',
      reason: 'finished',
    });
    expect(restoreSession(snap({}, { resumeInterrupted: false }), ctx())).toEqual({
      kind: 'discard',
      reason: 'disabled',
    });
    expect(restoreSession(snap(), ctx({ studyDay: '2026-01-02' }))).toEqual({
      kind: 'discard',
      reason: 'otherDay',
    });
  });
  it('other day is fine when the selection is not due', () => {
    expect(
      restoreSession(snap({}, { selection: 'all' }), ctx({ studyDay: '2026-01-02' })).kind,
    ).toBe('ok');
  });
});

describe('crash recovery from logs', () => {
  it('adds a rating that exists only as a log, exactly once', () => {
    let s = base();
    s = dispatch(s, rate(A, 1));
    const snap = toSnapshot(s, meta());
    const logs = [log(1, A, 3), log(2, B, 1)];
    const r = restoreSession(snap, ctx({ sessionLogs: logs }));
    if (r.kind !== 'ok') throw new Error('expected ok');
    expect(r.addedFromLogs).toBe(1);
    expect(r.session.events.filter((e) => e.type === 'rate')).toHaveLength(2);
    expect(replay(r.session).current).toBe(C);
    expect(replay(r.session).failedEver).toEqual([B]);
    // restoring again from the repaired snapshot adds nothing
    const again = restoreSession(toSnapshot(r.session, meta([B])), ctx({ sessionLogs: logs }));
    if (again.kind !== 'ok') throw new Error('expected ok');
    expect(again.addedFromLogs).toBe(0);
    expect(again.session.events).toEqual(r.session.events);
  });

  it('ignores logs of other sessions and a withdrawn rating', () => {
    const snap = toSnapshot(base(), meta());
    const logs = [
      log(1, A, 3, { sessionId: id(501) }),
      log(2, A, 3),
      log(3, A, 3, { kind: 'undo', undoes: id(1002) }),
    ];
    const r = restoreSession(snap, ctx({ sessionLogs: logs }));
    if (r.kind !== 'ok') throw new Error('expected ok');
    expect(r.addedFromLogs).toBe(0);
    expect(replay(r.session).current).toBe(A);
  });

  it('drops a rating whose undo log was written before the crash', () => {
    let s = base();
    s = dispatch(s, rate(A, 1));
    s = dispatch(s, rate(B, 2));
    const snap = toSnapshot(s, meta());
    const logs = [log(1, A, 3), log(2, B, 3), log(3, B, 3, { kind: 'undo', undoes: id(1002) })];
    const r = restoreSession(snap, ctx({ sessionLogs: logs }));
    if (r.kind !== 'ok') throw new Error('expected ok');
    expect(r.addedFromLogs).toBe(0);
    expect(r.session.events).toEqual(undo(s)?.session.events);
    expect(replay(r.session).current).toBe(B);
  });
});

describe('deleted and changed cards', () => {
  it('a deleted card leaves queue and retry list', () => {
    let s = base();
    s = dispatch(s, rate(A, 1, true));
    const snap = toSnapshot(s, meta([A]));
    expect(replay(s).retry).toEqual([A]);
    const r = restoreSession(snap, ctx({ liveCardIds: new Set([B, D]) }));
    if (r.kind !== 'ok') throw new Error('expected ok');
    expect([...r.removed].sort()).toEqual([A, C].sort());
    const st = replay(r.session);
    expect(st.queue).toEqual([B, D]);
    expect(st.retry).toEqual([]);
    expect(st.removed).toEqual(expect.arrayContaining([A, C]));
    expect(st.progress.total).toBe(2);
  });

  it('a card already removed in the snapshot is not removed again', () => {
    const s = dispatch(base(), { type: 'remove', cardIds: [C], at: at(5) });
    const r = restoreSession(toSnapshot(s, meta()), ctx({ liveCardIds: new Set([A, B, D]) }));
    if (r.kind !== 'ok') throw new Error('expected ok');
    expect(r.removed).toEqual([]);
    expect(r.session.events).toEqual(s.events);
  });

  it('a changed card stays in the session (the engine holds only ids)', () => {
    const s = dispatch(base(), rate(A, 1));
    const r = restoreSession(toSnapshot(s, meta()), ctx());
    if (r.kind !== 'ok') throw new Error('expected ok');
    expect(r.removed).toEqual([]);
    expect(replay(r.session).queue).toEqual([B, C, D]);
  });

  it('failedEver drops deleted cards and ignores a stale snapshot list', () => {
    let s = base();
    s = dispatch(s, rate(A, 1, true));
    s = dispatch(s, rate(B, 2, true));
    const r = restoreSession(
      toSnapshot(s, meta([A, B, C])),
      ctx({ liveCardIds: new Set([B, C, D]) }),
    );
    if (r.kind !== 'ok') throw new Error('expected ok');
    expect(r.failedEver).toEqual([B]);
  });
});

describe('phantom ratings', () => {
  it('a log of a card removed after its log was written adds no rate', () => {
    let s = base();
    s = dispatch(s, rate(A, 1));
    s = dispatch(s, { type: 'remove', cardIds: [B], at: at(2) });
    const logs = [log(1, A, 3), log(2, B, 3)]; // record() wrote the log, then reported 'gone'
    const r = restoreSession(
      toSnapshot(s, meta()),
      ctx({ sessionLogs: logs, liveCardIds: new Set([A, C, D]) }),
    );
    if (r.kind !== 'ok') throw new Error('expected ok');
    expect(r.addedFromLogs).toBe(0);
    expect(r.session.events).toEqual(s.events);
    expect(undo(r.session)?.target.cardId).toBe(A);
  });
});

describe('undo after a failed snapshot', () => {
  it('two withdrawn ratings are both dropped, like two undo() calls', () => {
    let s = base();
    s = dispatch(s, rate(A, 1));
    s = dispatch(s, rate(B, 2));
    s = dispatch(s, rate(C, 3));
    const logs = [
      log(1, A, 3),
      log(2, B, 3),
      log(3, C, 3),
      log(4, C, 3, { kind: 'undo', undoes: id(1003) }),
      log(5, B, 3, { kind: 'undo', undoes: id(1002) }),
    ];
    const r = restoreSession(toSnapshot(s, meta()), ctx({ sessionLogs: logs }));
    if (r.kind !== 'ok') throw new Error('expected ok');
    const expected = undo(undo(s)!.session)!.session.events;
    expect(r.session.events).toEqual(expected);
    expect(replay(r.session).current).toBe(B);
  });
  it('drops ticks and end after the withdrawn rating but keeps removes', () => {
    let s = base();
    s = dispatch(s, rate(A, 1));
    s = dispatch(s, { type: 'remove', cardIds: [D], at: at(2) });
    s = dispatch(s, { type: 'tick', at: at(3) });
    const logs = [log(1, A, 3), log(4, A, 3, { kind: 'undo', undoes: id(1001) })];
    const r = restoreSession(
      toSnapshot(s, meta()),
      ctx({ sessionLogs: logs, liveCardIds: new Set([A, B, C]) }),
    );
    if (r.kind !== 'ok') throw new Error('expected ok');
    expect(r.session.events).toEqual([{ type: 'remove', cardIds: [D], at: at(2) }]);
  });
});

describe('stored tiers', () => {
  const restored = (tiers: unknown) => {
    const snap = toSnapshot(base(), meta());
    const config: Record<string, unknown> = { ...snap.config };
    if (tiers === undefined) delete config['tiers'];
    else config['tiers'] = tiers;
    const r = restoreSession({ ...snap, config }, ctx());
    if (r.kind !== 'ok') throw new Error('expected ok');
    return r.session.config.tiers;
  };
  it('keeps known tiers, drops unknown ones', () => {
    expect(restored(['kern', 'x'])).toEqual(['kern']);
  });
  it('missing, empty or only unknown tiers mean both tiers', () => {
    const both = ['kern', 'vertiefung'];
    expect(restored(undefined)).toEqual(both);
    expect(restored([])).toEqual(both);
    expect(restored(['x', 'y'])).toEqual(both);
  });
});

describe('ADR 0013 events and config', () => {
  const withAhead = (events: Session['events'] = []): Session => ({
    ...base(events),
    config: { ...config, learnAheadMs: 1_200_000, sessionStepsMs: [120_000] },
  });

  it('round-trips returnAt, dismiss and pull', () => {
    let s = withAhead();
    s = dispatch(s, { ...rate(A, 1), returnAt: at(601) });
    s = dispatch(s, { type: 'dismiss', cardId: B, at: at(2) });
    s = dispatch(s, { type: 'pull', at: at(3) });
    const r = restoreSession(JSON.parse(JSON.stringify(toSnapshot(s, meta()))), ctx());
    if (r.kind !== 'ok') throw new Error('expected ok');
    expect(r.session).toEqual(s);
    expect(replay(r.session)).toEqual(replay(s));
    expect(r.session.config.learnAheadMs).toBe(1_200_000);
  });

  it('an old snapshot without the new fields still restores', () => {
    const r = restoreSession(toSnapshot(base([rate(A, 1)]), meta()), ctx());
    if (r.kind !== 'ok') throw new Error('expected ok');
    expect(r.session.config.learnAheadMs).toBeUndefined();
    expect(replay(r.session).rated).toBe(1);
  });

  it('a withdrawn rating also drops later pulls but keeps dismiss', () => {
    const s = withAhead([
      { ...rate(A, 1), returnAt: at(3600) },
      { type: 'dismiss', cardId: B, at: at(2) },
      { type: 'pull', at: at(3) },
    ]);
    const undoLog = log(9, A, 3, { kind: 'undo', undoes: id(1001), countedForFsrs: false });
    const r = restoreSession(toSnapshot(s, meta()), ctx({ sessionLogs: [undoLog] }));
    if (r.kind !== 'ok') throw new Error('expected ok');
    expect(r.session.events.map((e) => e.type)).toEqual(['dismiss']);
    expect(undo(s)?.session.events.map((e) => e.type)).toEqual(['dismiss']);
  });

  it('restores a waiting card; once inside the learn-ahead window it is shown (scenario 4)', () => {
    let s = withAhead();
    s = dispatch(s, { ...rate(A, 1), returnAt: at(3600) });
    for (const st of [rate(B, 2), rate(C, 3), rate(D, 4)]) s = dispatch(s, st);
    const r = restoreSession(toSnapshot(s, meta()), ctx());
    if (r.kind !== 'ok') throw new Error('expected ok');
    expect(replay(r.session).status).toBe('waiting');
    const later = dispatch(r.session, { type: 'tick', at: at(3600 - 15 * 60) });
    expect(replay(later).current).toBe(A);
  });
});
