import {
  IdSchema,
  IsoDateTimeSchema,
  type Id,
  type IsoDateTime,
  type ReviewLog,
  type Tier,
} from '@kartei/core';
import { z } from 'zod';
import { isTimeEvent, replay } from './engine.js';
import { PomodoroStateSchema, type PomodoroState } from './timer.js';
import type { Session, SessionEvent } from './types.js';

export const SESSION_SNAPSHOT_VERSION = 1;

const SessionConfigSchema = z.looseObject({
  selection: z.enum(['due', 'all', 'mistakes', 'filter']),
  order: z.enum(['fixed', 'random', 'interleaved', 'due']),
  subdeckMode: z.enum(['sequential', 'mixed']),
  failedHandling: z.enum(['endOfRun', 'afterNCards', 'learningSteps', 'none']),
  failedAfterN: z.number().int().min(0),
  learningStepsMs: z.array(z.number().nonnegative()),
  /** Added with ADR 0013; absent in older snapshots (`learningStepsMs` / 0). */
  sessionStepsMs: z.array(z.number().nonnegative()).optional(),
  learnAheadMs: z.number().nonnegative().optional(),
  maxRetryRounds: z.number().int().min(0).nullable(),
  countsForFsrs: z.boolean(),
  /** Open string: an unknown scheme (newer client) falls back to `four` in `ratingOptions`. */
  ratingScheme: z.string().min(1),
  resumeInterrupted: z.boolean(),
  /** Added with M3; absent in older snapshots (both tiers). Unknown values are dropped on restore. */
  tiers: z.array(z.string()).optional(),
  /** Added with ADR 0019; absent in older snapshots (false). */
  studyLinkedOnFail: z.boolean().optional(),
});

const SessionPlanSchema = z.looseObject({
  cardIds: z.array(IdSchema),
  deckOf: z.record(z.string(), IdSchema),
  seed: z.number().int(),
});

const SessionEventSchema = z.discriminatedUnion('type', [
  z.looseObject({
    type: z.literal('rate'),
    cardId: IdSchema,
    logId: IdSchema,
    failed: z.boolean(),
    at: IsoDateTimeSchema,
    returnAt: IsoDateTimeSchema.optional(),
    /** Added with ADR 0019; absent in older snapshots. */
    addCardIds: z.array(IdSchema).optional(),
    /** `buryRelated`; absent in older snapshots. */
    buried: z.looseObject({ until: IsoDateTimeSchema, cardIds: z.array(IdSchema) }).optional(),
  }),
  z.looseObject({
    type: z.literal('setAside'),
    cardId: IdSchema,
    at: IsoDateTimeSchema,
    action: z.enum(['suspend', 'bury']),
    until: IsoDateTimeSchema.optional(),
    previousBuriedUntil: IsoDateTimeSchema.optional(),
  }),
  z.looseObject({ type: z.literal('dismiss'), cardId: IdSchema, at: IsoDateTimeSchema }),
  z.looseObject({ type: z.literal('pull'), at: IsoDateTimeSchema }),
  z.looseObject({ type: z.literal('remove'), cardIds: z.array(IdSchema), at: IsoDateTimeSchema }),
  z.looseObject({ type: z.literal('tick'), at: IsoDateTimeSchema }),
  z.looseObject({ type: z.literal('end'), at: IsoDateTimeSchema }),
]);

export const SessionSnapshotSchema = z.looseObject({
  schemaVersion: z.literal(SESSION_SNAPSHOT_VERSION),
  /** Equals `sessionId` in review logs. */
  id: IdSchema,
  rootDeckId: IdSchema,
  status: z.enum(['active', 'finished']),
  studyDay: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  startedAt: IsoDateTimeSchema,
  updatedAt: IsoDateTimeSchema,
  config: SessionConfigSchema,
  plan: SessionPlanSchema,
  events: z.array(SessionEventSchema),
  failedEver: z.array(IdSchema),
  /** Pomodoro state (ADR 0019 section 7); absent in older snapshots and without a timer. */
  timer: PomodoroStateSchema.optional(),
});
const KNOWN_KEYS: ReadonlySet<string> = new Set(Object.keys(SessionSnapshotSchema.shape));
export type SessionSnapshot = z.infer<typeof SessionSnapshotSchema>;

export interface SnapshotMeta {
  id: Id;
  rootDeckId: Id;
  status: 'active' | 'finished';
  studyDay: string;
  startedAt: IsoDateTime;
  updatedAt: IsoDateTime;
  failedEver: readonly Id[];
  timer?: PomodoroState | null;
  /** Unknown top-level fields carried over from `RestoreResult.extra`. */
  extra?: Readonly<Record<string, unknown>>;
}

/** Plain JSON copy of the session plus metadata (ADR 0008 section 4). */
export function toSnapshot(s: Session, meta: SnapshotMeta): SessionSnapshot {
  return JSON.parse(
    JSON.stringify({
      ...meta.extra,
      schemaVersion: SESSION_SNAPSHOT_VERSION,
      id: meta.id,
      rootDeckId: meta.rootDeckId,
      status: meta.status,
      studyDay: meta.studyDay,
      startedAt: meta.startedAt,
      updatedAt: meta.updatedAt,
      config: s.config,
      plan: s.plan,
      events: s.events,
      failedEver: meta.failedEver,
      ...(meta.timer ? { timer: meta.timer } : {}),
    }),
  ) as SessionSnapshot;
}

export type RestoreResult =
  | {
      kind: 'ok';
      id: Id;
      session: Session;
      startedAt: IsoDateTime;
      addedFromLogs: number;
      removed: readonly Id[];
      /** Cards rated wrong at least once and still in the session (derived from the events). */
      failedEver: readonly Id[];
      timer: PomodoroState | null;
      /** Unknown top-level snapshot fields, to be passed back to `toSnapshot`. */
      extra: Readonly<Record<string, unknown>>;
    }
  | { kind: 'discard'; reason: 'version' | 'invalid' | 'finished' | 'disabled' | 'otherDay' };

export interface RestoreContext {
  studyDay: string;
  liveCardIds: ReadonlySet<Id>;
  sessionLogs: readonly ReviewLog[];
  at: IsoDateTime;
}

const TIERS: readonly Tier[] = ['kern', 'vertiefung'];

/** Stored config with `tiers` completed (older snapshots had none: both tiers). */
function configOf(raw: z.infer<typeof SessionConfigSchema>): Session['config'] {
  const known = (raw.tiers ?? []).filter((t): t is Tier =>
    (TIERS as readonly string[]).includes(t),
  );
  return { ...raw, tiers: known.length === 0 ? [...TIERS] : known } as Session['config'];
}

/**
 * Rebuilds a session from a stored snapshot. Never throws: anything unusable is `discard`.
 * Adds ratings that only exist as logs (crash between log and snapshot), drops ratings whose
 * log was withdrawn, and removes cards that are deleted or left the subtree.
 */
export function restoreSession(raw: unknown, ctx: RestoreContext): RestoreResult {
  if (typeof raw !== 'object' || raw === null) return { kind: 'discard', reason: 'invalid' };
  const version = (raw as { schemaVersion?: unknown }).schemaVersion;
  if (typeof version !== 'number' || !Number.isInteger(version)) {
    return { kind: 'discard', reason: 'invalid' };
  }
  if (version !== SESSION_SNAPSHOT_VERSION) return { kind: 'discard', reason: 'version' };
  const parsed = SessionSnapshotSchema.safeParse(raw);
  if (!parsed.success) return { kind: 'discard', reason: 'invalid' };
  const snap = parsed.data;
  if (snap.status === 'finished') return { kind: 'discard', reason: 'finished' };
  if (!snap.config.resumeInterrupted) return { kind: 'discard', reason: 'disabled' };
  if (snap.config.selection === 'due' && snap.studyDay !== ctx.studyDay) {
    return { kind: 'discard', reason: 'otherDay' };
  }

  const mine = ctx.sessionLogs.filter((l) => l.sessionId === snap.id);
  const undone = new Set<string>();
  for (const l of mine) if (l.kind === 'undo' && l.undoes) undone.add(l.undoes);
  let events = snap.events as SessionEvent[];

  // A withdrawn rating (undo log written, snapshot not): drop it like `undo` does.
  for (const logId of undone) {
    const idx = events.findIndex((e) => e.type === 'rate' && e.logId === logId);
    if (idx < 0) continue;
    events = events.filter((e, i) => i < idx || (i > idx && !isTimeEvent(e)));
  }

  // Ratings that only exist as logs (crash between log and snapshot).
  const known = new Set(snap.events.flatMap((e) => (e.type === 'rate' ? [e.logId] : [])));
  const missing = mine
    .filter((l) => l.kind === 'review' && !undone.has(l.id) && !known.has(l.id))
    .sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : a.id < b.id ? -1 : 1));
  // Only a log for the card that is current at that point can be a lost rating; anything else
  // (e.g. a card removed after its log was written) is not appended, so no phantom `rate`.
  const added: SessionEvent[] = [];
  for (const l of missing) {
    const candidate: Session = {
      plan: snap.plan,
      config: configOf(snap.config),
      events,
    };
    if (replay(candidate).current !== l.cardId) continue;
    const e: SessionEvent = {
      type: 'rate',
      cardId: l.cardId,
      logId: l.id,
      failed: l.rating === 1,
      at: l.at,
    };
    added.push(e);
    events = [...events, e];
  }

  const session: Session = {
    plan: snap.plan,
    config: configOf(snap.config),
    events,
  };

  const already = new Set(replay(session).removed);
  const gone = [...new Set(snap.plan.cardIds)].filter(
    (c) => !ctx.liveCardIds.has(c) && !already.has(c),
  );
  const finalSession: Session =
    gone.length > 0
      ? { ...session, events: [...events, { type: 'remove', cardIds: gone, at: ctx.at }] }
      : session;

  const removedAll = new Set(replay(finalSession).removed);
  const failedEver = replay(finalSession).failedEver.filter((c) => !removedAll.has(c));
  const extra: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(snap)) if (!KNOWN_KEYS.has(k)) extra[k] = v;

  return {
    kind: 'ok',
    failedEver,
    timer: snap.timer ?? null,
    extra,
    id: snap.id,
    session: finalSession,
    startedAt: snap.startedAt,
    addedFromLogs: added.length,
    removed: gone,
  };
}
