import type {
  CardSchedule,
  Id,
  IsoDateTime,
  PresetSettings,
  ReviewLog,
  SchedulerSnapshot,
} from '@kartei/core';
import { DefaultScheduler, type StepUnit } from 'ts-fsrs';
import { fromStudyDayShifted, studyDayShiftMs, type DayOptions } from './day.js';
import { resetFilter } from './reset.js';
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
  day?: DayOptions,
): SchedulerSnapshot {
  return {
    model: 'FSRS-6',
    // With a day frame the snapshot is adapter 2 (study day, ADR 0014), without it adapter 1 (UTC day).
    adapter: day ? 2 : 1,
    ...(day ? { timezone: day.timezone, dayStartHour: day.dayStartHour } : {}),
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

/**
 * Day frame of a snapshot: adapter 1 has none (ts-fsrs counts UTC days), adapter 2 maps
 * instants so that the UTC day equals the study day (ADR 0014).
 */
const warnedZones = new Set<string>();

/** The package has no DOM or Node typings, so the console is reached through globalThis. */
function warn(message: string): void {
  (globalThis as { console?: { warn(m: string): void } }).console?.warn(message);
}

function isValidTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

function frameOf(s: SchedulerSnapshot): DayOptions | null {
  if (s.adapter !== 2) return null;
  if (typeof s.timezone !== 'string' || typeof s.dayStartHour !== 'number') {
    throw new RangeError('Scheduler snapshot adapter 2 needs timezone and dayStartHour');
  }
  if (!isValidTimeZone(s.timezone)) {
    if (!warnedZones.has(s.timezone)) {
      warnedZones.add(s.timezone);
      warn(`Unknown time zone "${s.timezone}" in scheduler snapshot, counting UTC days`);
    }
    return null;
  }
  return { timezone: s.timezone, dayStartHour: s.dayStartHour };
}

interface Shifter {
  /** Shift of "now"; due dates are moved by it and back, so their distance to now stays real. */
  now: number;
  /** Virtual instant of a past review. */
  past(iso: IsoDateTime): Date;
  /** Real due date from the shifted one: day intervals keep the study-day clock time across DST. */
  due(shifted: Date, scheduledDays: number): Date;
}

function shifterFor(s: SchedulerSnapshot, at: IsoDateTime): Shifter {
  const f = frameOf(s);
  const nowMs = Date.parse(at);
  if (f === null) return { now: 0, past: (iso) => new Date(iso), due: (d) => d };
  const now0 = studyDayShiftMs(nowMs, f);
  return {
    now: now0,
    past: (iso) => {
      const ms = Date.parse(iso);
      return new Date(ms + studyDayShiftMs(ms, f));
    },
    due: (d, days) =>
      days > 0 ? new Date(fromStudyDayShifted(d.getTime(), f)) : new Date(d.getTime() - now0),
  };
}

function toTs(cardId: Id, c: CardSchedule, sh: Shifter): TsCard {
  return {
    cardId: cardId.toLowerCase(),
    dueAt: new Date(Date.parse(c.due) + sh.now),
    lastReviewAt: c.lastReview === null ? null : sh.past(c.lastReview),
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

function fromTs(c: TsCard, sh: Shifter, at: IsoDateTime): CardSchedule {
  return {
    due: sh.due(c.dueAt, c.scheduledDays).toISOString(),
    // ts-fsrs stamps the (shifted) review time; the real one is `at`
    lastReview: c.lastReviewAt === null ? null : new Date(at).toISOString(),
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

/**
 * A last review after `at` comes from a clock that ran ahead. It counts as done right now:
 * negative elapsed time makes the scheduler throw, and the card could not be rated any more.
 */
function notAfter(before: CardSchedule, at: IsoDateTime): CardSchedule {
  return before.lastReview !== null && Date.parse(before.lastReview) > Date.parse(at)
    ? { ...before, lastReview: at }
    : before;
}

/** Applies one rating to a stored schedule. Pure and deterministic. */
export async function applyReview(i: ReviewInput): Promise<CardSchedule> {
  const sch = await schedulerFor(i.snapshot);
  const sh = shifterFor(i.snapshot, i.at);
  const { card } = sch.review({
    card: toTs(i.cardId, notAfter(i.before, i.at), sh),
    grade: i.grade,
    now: new Date(Date.parse(i.at) + sh.now),
  });
  return fromTs(card, sh, i.at);
}

/** Result of each of the four ratings; `[g]` equals `applyReview` with grade `g`. */
export async function previewReview(
  i: Omit<ReviewInput, 'grade'>,
): Promise<Record<Grade, CardSchedule>> {
  const sch = await schedulerFor(i.snapshot);
  const out = {} as Record<Grade, CardSchedule>;
  const sh = shifterFor(i.snapshot, i.at);
  const items = sch.preview({
    card: toTs(i.cardId, notAfter(i.before, i.at), sh),
    now: new Date(Date.parse(i.at) + sh.now),
  });
  for (const item of items) {
    out[item.grade] = fromTs(item.card, sh, i.at);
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
 * snapshot stored in the log. A 'reset' log voids everything up to it and the logs it names.
 * Unknown kinds are skipped, not an error.
 */
export async function recomputeSchedule(
  cardId: Id,
  logs: readonly ReviewLog[],
): Promise<CardSchedule> {
  const isVoid = resetFilter(cardId, logs);
  const relevant = effectiveLogs(logs)
    .filter(
      (l) => l.cardId.toLowerCase() === cardId.toLowerCase() && l.countedForFsrs && !isVoid(l),
    )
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
