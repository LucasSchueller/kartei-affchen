import { type CardTypeRegistry } from '@kartei/card-types';
import type { CardSchedule, Deck, Id, IsoDateTime, ReviewLog, Tier } from '@kartei/core';
import type { DayOptions } from '@kartei/scheduler';
import {
  forecast,
  progress,
  repsPerDay,
  retention,
  weakestCards,
  type ProgressBuckets,
  type StatCard,
  type StatsContext,
} from '@kartei/stats';
import { deckPaths } from './decks.js';

export const MAX_TEXT = 600;

/** Shortens on a character boundary; surrogate pairs stay whole. */
export function clip(text: string, max = MAX_TEXT): string {
  const chars = [...text.trim()];
  return chars.length <= max ? chars.join('') : `${chars.slice(0, max - 1).join('')}…`;
}

/** Question and answer of a note as text, for the first card it makes. */
export function noteText(
  registry: CardTypeRegistry,
  note: { type: string; fields: unknown },
): { front: string; back: string } | null {
  const def = registry.get(note.type);
  const parsed = def?.fieldsSchema.safeParse(note.fields);
  if (!def || !parsed?.success) return null;
  const card = def.generateCards(parsed.data)[0];
  if (!card) return null;
  const faces = def.faces(parsed.data, card);
  // Clozes carry the same text on both sides, once is enough.
  return { front: clip(faces.front), back: faces.back === faces.front ? '' : clip(faces.back) };
}

/** The columns of a review log the summaries need; read from the synced logs. */
export interface LogRow {
  id: Id;
  cardId: Id;
  at: IsoDateTime;
  rating: 1 | 2 | 3 | 4;
  kind: string;
  undoes: Id | null;
  mode: ReviewLog['mode'];
  countedForFsrs: boolean;
  stateBefore: number;
}

/** Learning state after the last answer of a card (`schedule` itself is never synced). */
export interface StateRow {
  cardId: Id;
  state: number;
  stability: number;
  lapses: number;
  due: IsoDateTime;
}

export interface CardRow {
  id: Id;
  deckId: Id;
  tier: Tier;
  suspended: boolean;
}

const NEVER = '1970-01-01T00:00:00.000Z';

const schedule = (s: Partial<StateRow>): CardSchedule => ({
  due: s.due ?? NEVER,
  lastReview: null,
  stability: s.stability ?? 0,
  difficulty: 0,
  state: s.state ?? 0,
  status: 'new',
  reps: 0,
  lapses: s.lapses ?? 0,
  scheduledDays: 0,
  learningStep: 0,
});

/** The statistics package works on whole logs; fields it does not look at are filled in. */
const toLog = (r: LogRow, o: DayOptions): ReviewLog => ({
  id: r.id,
  cardId: r.cardId,
  at: r.at,
  rating: r.rating,
  durationMs: 0,
  mode: r.mode,
  countedForFsrs: r.countedForFsrs,
  kind: r.kind,
  ...(r.undoes === null ? {} : { undoes: r.undoes }),
  fsrsBefore: schedule({ state: r.stateBefore }),
  fsrsAfter: schedule({}),
  scheduler: {
    model: 'FSRS-6',
    adapter: 2,
    timezone: o.timezone,
    dayStartHour: o.dayStartHour,
    desiredRetention: 0.9,
    learningSteps: [],
    relearningSteps: [],
    maximumInterval: 36500,
    enableFuzz: false,
    weightsId: null,
  },
  deviceId: r.id,
});

function toStatCards(cards: readonly CardRow[], states: readonly StateRow[]): StatCard[] {
  const byCard = new Map(states.map((s) => [s.cardId, s]));
  return cards.map((c) => ({
    id: c.id,
    deckId: c.deckId,
    tier: c.tier,
    suspended: c.suspended,
    schedule: schedule(byCard.get(c.id) ?? {}),
  }));
}

export interface LearningData {
  cards: readonly CardRow[];
  logs: readonly LogRow[];
  states: readonly StateRow[];
}

export interface WeakCardView {
  cardId: Id;
  answers: number;
  failed: number;
  failRatePercent: number;
  lapses: number;
}

/** Cards most often answered wrong in the last 90 study days, worst first. */
export function weakest(data: LearningData, ctx: StatsContext): WeakCardView[] {
  const logs = data.logs.map((l) => toLog(l, ctx));
  return weakestCards(logs, toStatCards(data.cards, data.states), ctx)
    .filter((w) => w.failed > 0)
    .map((w) => ({
      cardId: w.cardId,
      answers: w.answers,
      failed: w.failed,
      failRatePercent: Math.round(w.failRate * 100),
      lapses: w.lapses,
    }));
}

export interface DeckOverview extends ProgressBuckets {
  id: Id;
  path: string;
}

export interface StudyOverview {
  studyDay: string;
  answersToday: number;
  answersLast7Days: number;
  answersLast30Days: number;
  /** Null while there are too few answers. */
  retentionPercent: number | null;
  dueToday: number;
  cards: ProgressBuckets;
  /** Decks that hold cards themselves, without their sub-decks. */
  decks: DeckOverview[];
}

/** Numbers of the statistics page for the given cards. */
export function studyOverview(
  data: LearningData,
  decks: readonly Deck[],
  ctx: StatsContext,
): StudyOverview {
  const known = new Set(data.cards.map((c) => c.id));
  const logs = data.logs.filter((l) => known.has(l.cardId)).map((l) => toLog(l, ctx));
  const cards = toStatCards(data.cards, data.states);
  const perDay = repsPerDay(logs, ctx).map((d) => ({
    day: d.day,
    count: d.new + d.review + d.retry,
  }));
  const sum = (days: number): number =>
    perDay.slice(-days).reduce((total, d) => total + d.count, 0);
  const { rate } = retention(logs, ctx).overall;
  const paths = deckPaths(decks);
  const perDeck: DeckOverview[] = [...progress(cards)].map(([id, p]) => ({
    id,
    path: paths.get(id) ?? '',
    new: p.kern.new + p.vertiefung.new,
    working: p.kern.working + p.vertiefung.working,
    consolidated: p.kern.consolidated + p.vertiefung.consolidated,
  }));
  perDeck.sort((a, b) => a.path.localeCompare(b.path, 'de'));
  const total = (key: keyof ProgressBuckets): number => perDeck.reduce((n, d) => n + d[key], 0);
  return {
    studyDay: perDay.at(-1)?.day ?? '',
    answersToday: sum(1),
    answersLast7Days: sum(7),
    answersLast30Days: sum(30),
    retentionPercent: rate === null ? null : Math.round(rate * 100),
    dueToday: forecast(cards, ctx)[0]?.due ?? 0,
    cards: {
      new: total('new'),
      working: total('working'),
      consolidated: total('consolidated'),
    },
    decks: perDeck,
  };
}
