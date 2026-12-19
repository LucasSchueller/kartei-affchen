import { createMemoryStore } from '@kartei/core/testing';
import { newId, type Card, type KarteiStore, type ReviewLog } from '@kartei/core';
import { applyReview, recomputeSchedule } from '@kartei/scheduler';
import { MemorySyncServer } from '@kartei/sync-protocol/testing';
import { createSyncEngine, type SyncEngine, type SyncEngineDeps } from './engine.js';
import {
  ManualTimers,
  createMemoryTransport,
  flush,
  type MemoryTransportOptions,
} from './testing.js';

export const HOUR = 3_600_000;
export const DAY = 24 * HOUR;
export const MIN = 60_000;

/** Shared simulated wall clock; every device adds its own skew. */
export class World {
  constructor(public t = Date.UTC(2026, 11, 1, 8, 0, 0)) {}
}

export interface Device {
  store: KarteiStore;
  engine: SyncEngine;
  timers: ManualTimers;
  offline: { value: boolean };
  calls: { method: string; items: number }[];
  clock: () => number;
}

export interface DeviceOptions {
  skewMs?: number;
  accountId?: string | null;
  transport?: MemoryTransportOptions;
  engine?: Partial<SyncEngineDeps>;
}

export function makeDevice(world: World, server: MemorySyncServer, o: DeviceOptions = {}): Device {
  const skew = o.skewMs ?? 0;
  const clock = (): number => world.t + skew;
  const store = createMemoryStore(() => new Date(clock()));
  const offline = { value: false };
  const calls: Device['calls'] = [];
  const timers = new ManualTimers();
  const transport = createMemoryTransport(server, {
    offline: () => offline.value,
    onCall: (method, items) => calls.push({ method, items }),
    ...o.transport,
  });
  const engine = createSyncEngine({
    store,
    transport,
    clock,
    recompute: recomputeSchedule,
    accountId: o.accountId === undefined ? 'account-1' : o.accountId,
    timers,
    random: () => 0.5,
    ...o.engine,
  });
  return { store, engine, timers, offline, calls, clock };
}

export function newServer(world: World): MemorySyncServer {
  return new MemorySyncServer(() => world.t);
}

const SNAPSHOT = {
  model: 'FSRS-6' as const,
  adapter: 1 as const,
  desiredRetention: 0.9,
  learningSteps: ['1m', '10m'],
  relearningSteps: ['10m'],
  maximumInterval: 36500,
  enableFuzz: false,
  weightsId: null,
};

/** Rates a card like the session engine would: apply, then `reviews.record`. */
export async function review(
  d: Device,
  cardId: string,
  rating: 1 | 2 | 3 | 4,
  atMs: number,
): Promise<ReviewLog> {
  const card = (await d.store.cards.get(cardId)) as Card;
  const at = new Date(atMs).toISOString();
  const after = await applyReview({
    cardId,
    before: card.schedule,
    grade: rating,
    at,
    snapshot: SNAPSHOT,
  });
  const log: ReviewLog = {
    id: newId(),
    cardId,
    at,
    rating,
    durationMs: 1000,
    mode: 'scheduled',
    countedForFsrs: true,
    kind: 'review',
    fsrsBefore: card.schedule,
    fsrsAfter: after,
    scheduler: SNAPSHOT,
    deviceId: await d.store.settings.getDeviceId(),
  };
  const res = await d.store.reviews.record(log, after, card.schedule);
  if (res !== 'ok') throw new Error(`record failed: ${res}`);
  return log;
}

export const blob = (text: string, type = 'image/webp') => ({
  size: text.length,
  type,
  arrayBuffer: () => Promise.resolve(new ArrayBuffer(text.length)),
});

/** Deck with one note and `n` cards; returns ids. */
export async function seedDeck(d: Device, n: number) {
  const deck = await d.store.decks.create({ parentId: null, name: 'Deck' });
  const { note, cards } = await d.store.notes.create(
    {
      deckId: deck.id,
      type: 'basic',
      typeVersion: 1,
      fields: { Vorderseite: 'v0', Rückseite: 'r0' },
      tags: [],
      tier: 'kern',
      sources: [],
    },
    Array.from({ length: n }, (_, i) => ({ ordinal: i + 1, key: `c${i + 1}` })),
  );
  return { deck, note, cards };
}

/** Expected schedule of a card on a device: recomputed from all its logs. */
export async function expectedSchedule(d: Device, cardId: string) {
  return recomputeSchedule(cardId, await d.store.reviews.listByCard(cardId));
}

export { flush };
