import type { KarteiStore, ReviewLog } from '@kartei/core';
import { studyDay, studyDayStart } from '@kartei/scheduler';
import {
  rewardGain,
  rewards,
  type RewardGain,
  type Rewards,
  type StatsContext,
} from '@kartei/stats';

async function contextOf(store: KarteiStore, now: Date): Promise<StatsContext> {
  const user = await store.settings.getUser();
  return {
    now: now.toISOString(),
    timezone: user.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone,
    dayStartHour: user.dayStartHour,
  };
}

const BEGINNING = '1970-01-01T00:00:00.000Z';

export async function loadRewards(store: KarteiStore, now: Date): Promise<Rewards> {
  const ctx = await contextOf(store, now);
  return rewards(await store.reviews.listSince(BEGINNING), ctx);
}

/** Bananas of today only: a short index range, so the start page stays fast with a long history. */
export async function loadBananasToday(store: KarteiStore, now: Date): Promise<number> {
  const ctx = await contextOf(store, now);
  const today = studyDay(ctx.now, ctx);
  const logs = await store.reviews.listSince(studyDayStart(today, ctx));
  return rewards(logs, ctx).bananasToday;
}

export interface SessionRewards {
  before: Rewards;
  after: Rewards;
  gain: RewardGain;
}

/** What the answers since `since` added. */
export async function loadSessionRewards(
  store: KarteiStore,
  since: string,
  now: Date,
): Promise<SessionRewards> {
  const ctx = await contextOf(store, now);
  const logs: ReviewLog[] = await store.reviews.listSince(BEGINNING);
  const before = rewards(
    logs.filter((l) => l.at < since),
    ctx,
  );
  const after = rewards(logs, ctx);
  return { before, after, gain: rewardGain(before, after) };
}
