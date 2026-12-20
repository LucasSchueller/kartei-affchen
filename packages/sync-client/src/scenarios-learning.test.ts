import { describe, expect, it } from 'vitest';
import { World, makeDevice, newServer, seedDeck, MIN, type Device } from './harness.test-util.js';

async function ok(d: Device) {
  expect((await d.engine.syncNow()).kind).toBe('ok');
}

describe('learning records between two devices (ADR 0019 section 1, ADR 0017 sections 2 to 5)', () => {
  it('merges field edits of one glossary entry and syncs links, back references and note deletion', async () => {
    const world = new World();
    const server = newServer(world);
    const a = makeDevice(world, server);
    const b = makeDevice(world, server);

    const { note } = await seedDeck(a, 1);
    const target = (await seedDeck(a, 1)).note;
    const glossary = await a.store.glossaries.create({ name: 'Pharma' });
    const entry = await a.store.glossaryEntries.create({
      glossaryId: glossary.id,
      term: 'Adrenalin',
      synonyms: [],
      short: 'old',
      sources: [],
    });
    const link = await a.store.links.create({
      fromNoteId: note.id,
      to: { noteId: target.id },
      kind: 'related',
    });
    await ok(a);
    await ok(b);
    expect((await b.store.glossaryEntries.get(entry.id))?.short).toBe('old');

    // both offline: A changes `short`, B changes `synonyms` of the same entry
    world.t += 5 * MIN;
    await a.store.glossaryEntries.update(entry.id, { short: 'new' });
    world.t += MIN;
    await b.store.glossaryEntries.update(entry.id, { synonyms: ['Epinephrin'] });
    world.t += MIN;
    await ok(a);
    await ok(b);
    await ok(a);
    for (const d of [a, b]) {
      expect(await d.store.glossaryEntries.get(entry.id)).toMatchObject({
        short: 'new',
        synonyms: ['Epinephrin'],
      });
    }

    // back reference is visible on B
    expect((await b.store.links.listTo(target.id)).map((l) => l.id)).toEqual([link.id]);

    // soft-deleting the source note on A removes the outgoing link on B as well
    world.t += MIN;
    await a.store.notes.softDelete(note.id);
    await ok(a);
    await ok(b);
    expect(await b.store.links.listFrom(note.id)).toEqual([]);
    expect(await b.store.links.listTo(target.id)).toEqual([]);
  });
});
