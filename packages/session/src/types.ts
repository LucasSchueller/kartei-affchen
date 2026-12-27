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
  /** Session-local steps (kept for older clients; equals `sessionStepsMs`). */
  learningStepsMs: readonly number[];
  /** Steps of `failedHandling: 'learningSteps'`; missing in old snapshots: `learningStepsMs`. */
  sessionStepsMs?: readonly number[];
  /** Learning cards due within this time are shown early. Missing in old snapshots: 0. */
  learnAheadMs?: number;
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
  /** Failed cards pull in linked cards (ADR 0019 section 3). Missing in old snapshots: false. */
  studyLinkedOnFail?: boolean;
}

/** At most this many linked cards join the failure round per failed rating (ADR 0019 section 3). */
export const MAX_LINKED_PER_FAIL = 3;

export interface SessionPlan {
  cardIds: readonly Id[];
  deckOf: Readonly<Record<Id, Id>>;
  seed: number;
}

export type SessionEvent =
  | {
      type: 'rate';
      cardId: Id;
      logId: Id;
      failed: boolean;
      at: IsoDateTime;
      /** FSRS due time of a learning step that ends today; the card comes back (ADR 0013). */
      returnAt?: IsoDateTime;
      /**
       * Linked cards that join the next failure round with this failure, without FSRS influence
       * (ADR 0019 section 3). Part of the rating, so undo withdraws them with it.
       */
      addCardIds?: readonly Id[];
      /**
       * Related cards of the same note that are buried with this rating (`buryRelated`). They
       * leave the session; undo brings them back.
       */
      buried?: { until: IsoDateTime; cardIds: readonly Id[] };
    }
  /**
   * The user suspended or buried the card: it leaves the session without a rating. Undo takes it
   * back (card state and session).
   */
  | {
      type: 'setAside';
      cardId: Id;
      at: IsoDateTime;
      action: 'suspend' | 'bury';
      /** `bury` only: the value written to the card, and the one it replaced. */
      until?: IsoDateTime;
      previousBuriedUntil?: IsoDateTime;
    }
  /** Card is done for today: leaves queue, round and wait list, still counts as progress. */
  | { type: 'dismiss'; cardId: Id; at: IsoDateTime }
  /** Shows the earliest waiting card now. Time dependent like `tick`. */
  | { type: 'pull'; at: IsoDateTime }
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
  /** Number of failures per card in this session. */
  failures: Readonly<Record<Id, number>>;
  /** Cards dismissed for today with `dismiss`. */
  dismissed: readonly Id[];
  /** Cards still to come back only because of an FSRS learning step (not failures). */
  pendingSteps: readonly Id[];
  rated: number;
  /** Cards added by `rate.addCardIds` (linked cards); they never count for FSRS. */
  added: readonly Id[];
  /** Cards removed by `remove` events (addition to the ADR sketch). */
  removed: readonly Id[];
  /** done = distinct cards rated at least once or dismissed; total = plan size plus added minus removed. */
  progress: { done: number; total: number };
}
