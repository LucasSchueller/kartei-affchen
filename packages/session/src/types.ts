import type { Id, IsoDateTime, SessionFilter, Tier } from '@kartei/core';
import type { RatingScheme } from './rating.js';

export type Selection = 'due' | 'all' | 'mistakes' | 'filter';
export type Order = 'fixed' | 'random' | 'interleaved' | 'due';
export type FailedHandling = 'endOfRun' | 'afterNCards' | 'learningSteps' | 'none';

/** Frozen at session start (ADR 0008 section 2). */
export interface SessionConfig {
  selection: Selection;
  order: Order;
  subdeckMode: 'sequential' | 'mixed';
  failedHandling: FailedHandling;
  failedAfterN: number;
  learningStepsMs: readonly number[];
  /** null = unlimited. endOfRun: failure rounds; otherwise repeats per card. 0 = no repeat. */
  maxRetryRounds: number | null;
  countsForFsrs: boolean;
  ratingScheme: RatingScheme;
  resumeInterrupted: boolean;
  /** Tiers of notes that take part (`showTier` of the root deck). Missing in old snapshots: both. */
  tiers: readonly Tier[];
  /** Only for `selection: 'mistakes'` (ADR 0008 section 2). Default 'lastRun'. */
  mistakesScope?: 'lastRun' | 'days';
  /** Study days looked back for mistakesScope 'days'. Default 7. */
  mistakesDays?: number;
  /** Only for `selection: 'filter'`. */
  filter?: SessionFilter;
}

export interface SessionPlan {
  cardIds: readonly Id[];
  deckOf: Readonly<Record<Id, Id>>;
  seed: number;
}

export type SessionEvent =
  | { type: 'rate'; cardId: Id; logId: Id; failed: boolean; at: IsoDateTime }
  | { type: 'remove'; cardIds: readonly Id[]; at: IsoDateTime }
  | { type: 'tick'; at: IsoDateTime }
  | { type: 'end'; at: IsoDateTime };

export interface Session {
  plan: SessionPlan;
  config: SessionConfig;
  events: readonly SessionEvent[];
}

export type ReviewMode = 'scheduled' | 'offSchedule' | 'retryRound';

export interface SessionState {
  status: 'active' | 'waiting' | 'finished';
  current: Id | null;
  currentMode: ReviewMode | null;
  /** 0 = first pass, n = n-th failure round (endOfRun). */
  round: number;
  queue: readonly Id[];
  retry: readonly Id[];
  waiting: readonly { cardId: Id; dueAt: IsoDateTime; step: number }[];
  nextDueAt: IsoDateTime | null;
  attempts: Readonly<Record<Id, number>>;
  failedEver: readonly Id[];
  rated: number;
  /** Cards removed by `remove` events (addition to the ADR sketch). */
  removed: readonly Id[];
  /** done = distinct cards rated at least once; total = plan size minus removed. */
  progress: { done: number; total: number };
}
