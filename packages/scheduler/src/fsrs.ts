import type {
  CardSchedule,
  Id,
  IsoDateTime,
  PresetSettings,
  ReviewLog,
  SchedulerSnapshot,
} from '@kartei/core';
import { DefaultScheduler, type StepUnit } from 'ts-fsrs';
import { effectiveLogs } from './undo.js';

/** FSRS rating: 1 again, 2 hard, 3 good, 4 easy. */
export type Grade = 1 | 2 | 3 | 4;

/** Fixed "last known" instant every card starts from (ADR 0007). */
export const SCHEDULER_EPOCH: IsoDateTime = '2000-01-01T00:00:00.000Z';

const GRADES: readonly Grade[] = [1, 2, 3, 4];
const DEFAULT_LEARNING_STEPS = ['1m', '10m'];
const DEFAULT_RELEARNING_STEPS = ['10m'];
const DEFAULT_MAXIMUM_INTERVAL = 36500;

/** Schedule of a card that was never reviewed, independent of its creation date. */
export function initialSchedule(): CardSchedule {
  return {
    due: SCHEDULER_EPOCH,
    lastReview: null,
    stability: 0,
    difficulty: 0,
    state: 0,
    status: 'new',
    reps: 0,
    lapses: 0,
    scheduledDays: 0,
    learningStep: 0,
  };
}

/**
 * Freezes the scheduling-relevant settings of a preset into the snapshot stored with
 * every review log. Optimized weights are not resolved yet (M1: default weights only);
 * `weightsId` is recorded for later.
 */
export function snapshotFromSettings(
  s: PresetSettings,
  weightsId: string | null = null,
): SchedulerSnapshot {
  return {
    model: 'FSRS-6',
    adapter: 1,
    desiredRetention: s.desiredRetention,
    learningSteps: [...(s.learningSteps ?? DEFAULT_LEARNING_STEPS)],
    relearningSteps: [...DEFAULT_RELEARNING_STEPS],
    maximumInterval: DEFAULT_MAXIMUM_INTERVAL,
    enableFuzz: true,
    weightsId,
  };
}

type TsScheduler = Awaited<ReturnType<typeof DefaultScheduler<'FSRS-6'>>>;
type TsCard = ReturnType<TsScheduler['newCard']>;

const schedulerCache = new Map<string, Promise<TsScheduler>>();

function snapshotKey(s: SchedulerSnapshot): string {
  return JSON.stringify([
    s.model,
    s.adapter,
    s.desiredRetention,
    s.learningSteps,
    s.relearningSteps,
    s.maximumInterval,
    s.enableFuzz,
    s.weightsId,
  ]);
}

function schedulerFor(s: SchedulerSnapshot): Promise<TsScheduler> {
  const key = snapshotKey(s);
  let p = schedulerCache.get(key);
  if (!p) {
    p = DefaultScheduler({
      version: 'FSRS-6',
      desiredRetention: s.desiredRetention,
      learningSteps: s.learningSteps as StepUnit[],
      relearningSteps: s.relearningSteps as StepUnit[],
      maximumInterval: s.maximumInterval,
      enableFuzz: s.enableFuzz,
    });
    schedulerCache.set(key, p);
    // never keep a rejected promise, the next call must retry
    p.catch(() => {
      if (schedulerCache.get(key) === p) schedulerCache.delete(key);
    });
  }
  return p;
}

function toTs(cardId: Id, c: CardSchedule): TsCard {
  return {
    cardId: cardId.toLowerCase(),
    dueAt: new Date(c.due),
    lastReviewAt: c.lastReview === null ? null : new Date(c.lastReview),
    stability: c.stability,
    difficulty: c.difficulty,
    state: c.state,
    scheduleStatus: c.status,
    reps: c.reps,
    lapses: c.lapses,
    scheduledDays: c.scheduledDays,
    learningStep: c.learningStep,
  } as TsCard;
}

function fromTs(c: TsCard): CardSchedule {
  return {
    due: c.dueAt.toISOString(),
    lastReview: c.lastReviewAt === null ? null : c.lastReviewAt.toISOString(),
    stability: c.stability,
    difficulty: c.difficulty,
    state: c.state,
    status: c.scheduleStatus,
    reps: c.reps,
    lapses: c.lapses,
    scheduledDays: c.scheduledDays,
    learningStep: c.learningStep,
  };
}

/** Input of {@link applyReview} and {@link previewReview}. */
export interface ReviewInput {
  cardId: Id;
  before: CardSchedule;
  grade: Grade;
  at: IsoDateTime;
  snapshot: SchedulerSnapshot;
}

/** Applies one rating to a stored schedule. Pure and deterministic. */
export async function applyReview(i: ReviewInput): Promise<CardSchedule> {
  const sch = await schedulerFor(i.snapshot);
  const { card } = sch.review({
    card: toTs(i.cardId, i.before),
    grade: i.grade,
    now: new Date(i.at),
  });
  return fromTs(card);
}

/** Result of each of the four ratings; `[g]` equals `applyReview` with grade `g`. */
export async function previewReview(
  i: Omit<ReviewInput, 'grade'>,
): Promise<Record<Grade, CardSchedule>> {
  const sch = await schedulerFor(i.snapshot);
  const out = {} as Record<Grade, CardSchedule>;
  for (const item of sch.preview({ card: toTs(i.cardId, i.before), now: new Date(i.at) })) {
    out[item.grade] = fromTs(item.card);
  }
  for (const g of GRADES) {
    if (!(g in out)) throw new Error(`preview is missing grade ${g}`);
  }
  return out;
}

/** Order of logs by (at, id), ids compared case-insensitively. */
export function compareLogs(a: ReviewLog, b: ReviewLog): number {
  const d = Date.parse(a.at) - Date.parse(b.at);
  if (d !== 0) return d;
  const ia = a.id.toLowerCase();
  const ib = b.id.toLowerCase();
  return ia < ib ? -1 : ia > ib ? 1 : 0;
}

/**
 * Rebuilds a card's schedule from its logs (ADR 0007): only effective logs (ADR 0008, not withdrawn by an 'undo') of this card with
 * `kind: 'review'` and `countedForFsrs`, sorted by (at, id), each applied with the
 * snapshot stored in the log. Unknown kinds are skipped, not an error.
 */
export async function recomputeSchedule(
  cardId: Id,
  logs: readonly ReviewLog[],
): Promise<CardSchedule> {
  const relevant = effectiveLogs(logs)
    .filter((l) => l.cardId.toLowerCase() === cardId.toLowerCase() && l.countedForFsrs)
    .sort(compareLogs);
  let state = initialSchedule();
  for (const log of relevant) {
    state = await applyReview({
      cardId,
      before: state,
      grade: log.rating,
      at: log.at,
      snapshot: log.scheduler,
    });
  }
  return state;
}
