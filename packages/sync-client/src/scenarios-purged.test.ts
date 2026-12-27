import { expect, it } from 'vitest';
import type { Card, Deck, Note } from '@kartei/core';
import {
  DAY,
  MIN,
  World,
  expectedSchedule,
  makeDevice,
  newServer,
  review,
  seedDeck,
  type Device,
} from './harness.test-util.js';

// ADR 0033: what the server removed for good can come back under the same ids.

async function ok(d: Device) {
  expect((await d.engine.syncNow()).kind).toBe('ok');
}

const alive = <T extends Deck | Note | Card>(x: T, at: number): T => ({
  ...x,
  deletedAt: null,
  updatedAt: new Date(at).toISOString(),
});

/** Two synced devices, a learned note that A deletes, both know it. */
async function deleted() {
  const world = new World();
  const server = newServer(world);
  const [a, b] = [makeDevice(world, server), makeDevice(world, server)];
  const { deck, note, cards } = await seedDeck(a, 1);
  const card = cards[0]!;
  await review(a, card.id, 3, world.t + MIN);
  await ok(a);
  await ok(b);
  world.t += 5 * MIN;
  await a.store.decks.softDelete(deck.id);
  await ok(a);
  await ok(b);
  return { world, server, a, b, deck, note, card };
}

it('a note imported again after the purge reaches the other device with its history', async () => {
  const { world, server, a, b, deck, note, card } = await deleted();
  world.t += 91 * DAY;
  expect(server.purgeDeleted(90)).toBeGreaterThan(0);
  await ok(a);
  await ok(b);
  expect(await a.store.importWriter.findNotes({ externalIds: [], ids: [note.id] })).toEqual([]);

  await a.store.importWriter.commit({
    decks: [alive(deck, world.t)],
    notes: [alive(note, world.t)],
    cards: [{ ...alive(card, world.t), schedule: await expectedSchedule(a, card.id) }],
  });
  await ok(a);
  await ok(b);
  expect((await b.store.notes.listByDecks([deck.id])).map((n) => n.id)).toEqual([note.id]);
  const [mine, theirs] = await Promise.all([a, b].map((d) => d.store.cards.get(card.id)));
  expect(theirs?.schedule).toEqual(mine?.schedule);
  expect(theirs?.schedule.reps).toBe(1);
});

it('a device that restored the note while offline keeps it and brings it back everywhere', async () => {
  const { world, server, a, b, deck, note, card } = await deleted();
  b.offline.value = true;
  world.t += 91 * DAY;
  const w = b.store.importWriter;
  await w.commit({
    decks: (await w.findDecks([deck.id])).map((x) => alive(x, world.t)),
    notes: (await w.findNotes({ externalIds: [], ids: [note.id] })).map((x) => alive(x, world.t)),
    cards: (await w.listCardsByNotes([note.id])).map((x) => alive(x, world.t)),
  });
  server.purgeDeleted(90);
  await ok(a);
  b.offline.value = false;
  await ok(b);
  await ok(b);
  await ok(a);
  for (const d of [a, b]) {
    expect((await d.store.notes.listByDecks([deck.id])).map((n) => n.fields)).toEqual([
      note.fields,
    ]);
    expect((await d.store.cards.get(card.id))?.schedule.reps).toBe(1);
  }
});
