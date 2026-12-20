// ADR 0019 section 9 (glossary, links, exams, day plans in .lernpaket) and ADR 0016 sections 1, 5.
import { builtinCardTypes, createRegistry } from '@kartei/card-types';
import { DEFAULT_SETTINGS, newId, type Id, type KarteiStore } from '@kartei/core';
import { createMemoryStore } from '@kartei/core/testing';
import { strToU8, unzipSync, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { applyImport, exportLernpaket, readLernpaket, type ImportReport } from './index.js';

const NOW = new Date('2030-03-01T08:00:00.000Z');
const LATER = new Date('2031-06-01T08:00:00.000Z');
const DAY = { timezone: 'Europe/Berlin', dayStartHour: 4 };
const registry = createRegistry(builtinCardTypes());
const applyOpts = (now: Date) => ({
  dayFrame: DAY,
  registry,
  settingsFor: () => DEFAULT_SETTINGS,
  now: () => now,
});

async function exportBytes(store: KarteiStore, kind: 'share' | 'backup'): Promise<Uint8Array> {
  const parts: Uint8Array[] = [];
  for await (const c of exportLernpaket(store, {
    kind,
    includeProgress: kind === 'backup',
    createdBy: 'test',
    now: () => NOW,
  }))
    parts.push(c);
  const all = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    all.set(p, at);
    at += p.length;
  }
  return all;
}

async function load(
  store: KarteiStore,
  bytes: Uint8Array,
  now: Date,
): Promise<Required<ImportReport>> {
  const read = await readLernpaket(bytes, { registry });
  return applyImport(read, store.importWriter, { ...applyOpts(now), applySettings: true });
}

interface Seed {
  store: KarteiStore;
  deckId: Id;
  noteId: Id;
  glossaryId: Id;
  entryId: Id;
}

async function seed(): Promise<Seed> {
  const store = createMemoryStore(() => NOW);
  const deck = await store.decks.create({ parentId: null, name: 'Pharma' });
  const { note } = await store.notes.create(
    {
      deckId: deck.id,
      type: 'basic',
      typeVersion: 1,
      fields: { front: 'a', back: 'b', reverse: false },
      tags: ['t1'],
      tier: 'kern',
      sources: [],
    },
    [{ ordinal: 1, key: 'f' }],
  );
  const { note: other } = await store.notes.create(
    {
      deckId: deck.id,
      type: 'basic',
      typeVersion: 1,
      fields: { front: 'c', back: 'd', reverse: false },
      tags: [],
      tier: 'kern',
      sources: [],
    },
    [{ ordinal: 1, key: 'f' }],
  );
  const g = await store.glossaries.create({ name: 'Begriffe' });
  const e = await store.glossaryEntries.create({
    glossaryId: g.id,
    term: 'Herz',
    synonyms: ['Cor'],
    short: 'Pumpe',
    sources: [],
  });
  await store.links.create({ fromNoteId: note.id, to: { noteId: other.id }, kind: 'see' });
  await store.links.create({ fromNoteId: note.id, to: { tag: 'kein-ziel' }, kind: 'see' });
  await store.links.create({ fromNoteId: note.id, to: { noteId: newId() }, kind: 'missing' });
  await store.exams.create({
    name: 'Klausur',
    date: '2030-06-01',
    scope: { deckIds: [deck.id] },
    targetRetention: 0.9,
  });
  await store.dayPlans.create({ date: '2030-03-02', kind: 'frei', minutes: 0 });
  return { store, deckId: deck.id, noteId: note.id, glossaryId: g.id, entryId: e.id };
}

const byId = <T extends { id: string }>(l: T[]): T[] =>
  [...l].sort((a, b) => (a.id < b.id ? -1 : 1));

async function planning(store: KarteiStore) {
  return {
    glossaries: byId(await store.glossaries.list()),
    entries: byId(await store.glossaryEntries.list()),
    links: byId(await store.links.list()),
    exams: byId(await store.exams.list()),
    dayPlans: await store.dayPlans.list(),
  };
}

function contentOf(bytes: Uint8Array): Record<string, unknown> {
  const files = unzipSync(bytes);
  return JSON.parse(new TextDecoder().decode(files['content.json'])) as Record<string, unknown>;
}

describe('glossary, links, exams and day plans in the .lernpaket (ADR 0019 section 9)', () => {
  it('a backup restores glossary, links, exams and day plans into an empty store unchanged', async () => {
    const s = await seed();
    const target = createMemoryStore(() => LATER);
    const report = await load(target, await exportBytes(s.store, 'backup'), LATER);

    expect(await planning(target)).toEqual(await planning(s.store));
    expect(report.glossaries.created).toBe(1);
    expect(report.glossaryEntries.created).toBe(1);
    expect(report.links).toMatchObject({ created: 3, discarded: 0 });
    expect(report.exams.created).toBe(1);
    expect(report.dayPlans.created).toBe(1);
    expect(report.unsupported).toEqual({});
  });

  it('a share carries glossary and links but no exams and no day plans', async () => {
    const s = await seed();
    const bytes = await exportBytes(s.store, 'share');
    const content = contentOf(bytes);
    expect(content['glossary']).toHaveLength(1);
    expect(content['links']).toHaveLength(3);
    expect(content).not.toHaveProperty('exams');
    expect(content).not.toHaveProperty('dayPlans');

    const target = createMemoryStore(() => LATER);
    await load(target, bytes, LATER);
    expect((await target.glossaries.list()).length).toBe(1);
    expect((await target.links.list()).length).toBe(3);
    expect(await target.exams.list()).toEqual([]);
    expect(await target.dayPlans.list()).toEqual([]);
  });

  it('a share file that contains exams or day plans does not import them and counts them', async () => {
    const s = await seed();
    const files = unzipSync(await exportBytes(s.store, 'backup'));
    const manifest = JSON.parse(new TextDecoder().decode(files['manifest.json'])) as object;
    const forged = zipSync({
      ...files,
      'manifest.json': strToU8(JSON.stringify({ ...manifest, kind: 'share' })),
    });
    const target = createMemoryStore(() => LATER);
    const report = await load(target, forged, LATER);
    expect(report.unsupported).toEqual({ exams: 1, dayPlans: 1 });
    expect(await target.exams.list()).toEqual([]);
    expect(await target.dayPlans.list()).toEqual([]);
  });

  it('importing the same file again creates no duplicates', async () => {
    const s = await seed();
    const bytes = await exportBytes(s.store, 'backup');
    const target = createMemoryStore(() => LATER);
    await load(target, bytes, LATER);
    const first = await planning(target);
    const again = await load(target, bytes, LATER);

    expect(await planning(target)).toEqual(first);
    expect(again.glossaries).toEqual({ created: 0, updated: 0 });
    expect(again.glossaryEntries).toMatchObject({ created: 0, updated: 0, unchanged: 1 });
    expect(again.links).toMatchObject({ created: 0, updated: 0, unchanged: 3 });
    expect(again.exams).toEqual({ created: 0, updated: 0, discarded: 0 });
    expect(again.dayPlans).toEqual({ created: 0, updated: 0 });
  });

  it('a changed glossary entry replaces the local one on re-import of a share (rule always)', async () => {
    const s = await seed();
    const bytes = await exportBytes(s.store, 'share');
    const target = createMemoryStore(() => LATER);
    await load(target, bytes, LATER);
    await target.glossaryEntries.update(s.entryId, { short: 'lokal geändert' });

    const report = await load(target, bytes, LATER);
    expect(report.glossaryEntries.updated).toBe(1);
    expect((await target.glossaryEntries.get(s.entryId))?.short).toBe('Pumpe');
  });

  it('a glossary deleted locally stays deleted and its entries are skipped', async () => {
    const s = await seed();
    const bytes = await exportBytes(s.store, 'share');
    const target = createMemoryStore(() => LATER);
    await load(target, bytes, LATER);
    await target.glossaries.softDelete(s.glossaryId);

    const report = await load(target, bytes, LATER);
    expect(await target.glossaries.list()).toEqual([]);
    expect(await target.glossaryEntries.list()).toEqual([]);
    expect(report.glossaryEntries.skippedDeleted).toBe(1);
  });

  it('an entry without a glossary lands in one fallback glossary, created once', async () => {
    const s = await seed();
    const files = unzipSync(await exportBytes(s.store, 'share'));
    const content = contentOf(await exportBytes(s.store, 'share'));
    content['glossaries'] = [];
    content['glossary'] = [
      { id: 'e1', term: 'Lose', short: 'x' },
      { id: 'e2', term: 'Lose2', glossaryId: 'unbekannt' },
    ];
    const bytes = zipSync({ ...files, 'content.json': strToU8(JSON.stringify(content)) });
    const target = createMemoryStore(() => LATER);
    await load(target, bytes, LATER);
    await load(target, bytes, LATER);

    const glossaries = await target.glossaries.list();
    expect(glossaries.map((g) => g.name).sort()).toEqual(['Import', 'Import']);
    expect(glossaries).toHaveLength(2);
    expect((await target.glossaryEntries.list()).length).toBe(2);
  });

  it('the fallback glossary takes the name the caller passes', async () => {
    const s = await seed();
    const files = unzipSync(await exportBytes(s.store, 'share'));
    const content = contentOf(await exportBytes(s.store, 'share'));
    content['glossaries'] = [];
    content['glossary'] = [{ id: 'e1', term: 'Lose', short: 'x' }];
    const bytes = zipSync({ ...files, 'content.json': strToU8(JSON.stringify(content)) });
    const target = createMemoryStore(() => LATER);
    const read = await readLernpaket(bytes, { registry, fallbackGlossaryName: 'Importiert' });
    await applyImport(read, target.importWriter, applyOpts(LATER));
    expect((await target.glossaries.list()).map((g) => g.name)).toEqual(['Importiert']);
  });

  it('a link whose source note does not exist is discarded and counted; missing targets are kept', async () => {
    const s = await seed();
    const files = unzipSync(await exportBytes(s.store, 'share'));
    const content = contentOf(await exportBytes(s.store, 'share'));
    (content['links'] as object[]).push({
      id: newId(),
      fromNoteId: newId(),
      to: { noteId: s.noteId },
      kind: 'orphan',
    });
    const bytes = zipSync({ ...files, 'content.json': strToU8(JSON.stringify(content)) });
    const target = createMemoryStore(() => LATER);
    const report = await load(target, bytes, LATER);

    expect(report.links).toMatchObject({ created: 3, discarded: 1 });
    const kinds = (await target.links.list()).map((l) => l.kind).sort();
    expect(kinds).toEqual(['missing', 'see', 'see']);
  });
});
