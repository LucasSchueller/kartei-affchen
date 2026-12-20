import {
  newId,
  type Card,
  type CardSchedule,
  type IsoDateTime,
  type KarteiStore,
  type ReviewLog,
} from '@kartei/core';

/** Writes one review log (and the card state) for tests; `durationMs` is what counts as learned time. */
export async function logReview(
  store: KarteiStore,
  card: Card,
  at: IsoDateTime,
  durationMs: number,
): Promise<void> {
  const before = card.schedule;
  const after: CardSchedule = {
    ...before,
    reps: before.reps + 1,
    status: 'review',
    state: 2,
    lastReview: at,
  };
  const log: ReviewLog = {
    id: newId(),
    cardId: card.id,
    at,
    rating: 3,
    durationMs,
    mode: 'scheduled',
    countedForFsrs: true,
    kind: 'review',
    fsrsBefore: before,
    fsrsAfter: after,
    scheduler: {
      model: 'FSRS-6',
      adapter: 1,
      desiredRetention: 0.9,
      learningSteps: [],
      relearningSteps: [],
      maximumInterval: 36500,
      enableFuzz: false,
      weightsId: null,
    },
    deviceId: newId(),
  };
  await store.reviews.record(log, after, before);
}
