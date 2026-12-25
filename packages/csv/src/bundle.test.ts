import { builtinCardTypes, createRegistry } from '@kartei/card-types';
import { cardIdFor, DEFAULT_USER_SETTINGS, resolveSettings } from '@kartei/core';
import { createMemoryStore } from '@kartei/core/testing';
import { renderMarkdown } from '@kartei/content';
import { applyImport } from '@kartei/format';
import { describe, expect, it } from 'vitest';
import {
  buildCsvBundle,
  csvDeckTarget,
  csvRecords,
  guessMapping,
  textToMarkdown,
  type CsvMapping,
} from './bundle.js';
import { parseCsv } from './parse.js';

const DECK = '018f0000-0000-7000-8000-000000000001';

async function run(store: ReturnType<typeof createMemoryStore>, text: string, m: CsvMapping) {
  const decks = await store.decks.list();
  const target = csvDeckTarget(decks, 'Liste', () => DECK);
  const deckId = 'deckId' in target ? target.deckId : target.newDeck.id;
  const { records } = csvRecords(parseCsv(text, ';').rows, m, deckId);
  const existing = await store.importWriter.findNotes({
    externalIds: records.map((r) => r.externalId),
    ids: [],
  });
  const { bundle, issues } = buildCsvBundle({
    records,
    target,
    decks,
    existing,
    now: new Date(),
  });
  const report = await applyImport(bundle, store.importWriter, {
    registry: createRegistry(builtinCardTypes()),
    dayFrame: { timezone: 'Europe/Berlin', dayStartHour: DEFAULT_USER_SETTINGS.dayStartHour },
    settingsFor: (id) => resolveSettings(id, new Map(), new Map(), null),
  });
  return { report, issues, notes: await store.notes.listByDecks([DECK]) };
}

describe('csv import', () => {
  it('creates once, updates the back on a second run and keeps card and unmapped values', async () => {
    const store = createMemoryStore();
    const first = await run(store, 'Herz;Pumpe\nLunge;Gas\n', { front: 0, back: 1 });
    expect(first.report.notes.created).toBe(2);
    const note = first.notes.find((n) => n.fields['front'] === 'Herz')!;
    await store.notes.update(note.id, { tags: ['meins'], extra: 'eigener Zusatz' }, [
      { key: 'fwd', ordinal: 1 },
    ]);
    const [card] = await store.cards.listByNotes([note.id]);

    const again = await run(store, 'Herz;Muskelpumpe\nLunge;Gas\n', { front: 0, back: 1 });
    expect(again.report.notes).toMatchObject({ created: 0, updated: 1, unchanged: 1 });
    expect(again.notes).toHaveLength(2);
    const updated = again.notes.find((n) => n.id === note.id)!;
    expect(updated.fields['back']).toBe('Muskelpumpe');
    expect(updated.tags).toEqual(['meins']);
    expect(updated.extra).toBe('eigener Zusatz');
    expect((await store.cards.listByNotes([note.id]))[0]?.id).toBe(card?.id);
    expect(card?.id).toBe(cardIdFor(note.id, 'fwd'));
    expect(await store.decks.list()).toHaveLength(1);
  });

  it('uses the ID column, so a corrected front updates the same note', async () => {
    const store = createMemoryStore();
    await run(store, 'q-1;Alt;x\n', { externalId: 0, front: 1, back: 2 });
    const second = await run(store, 'q-1;Neu;x\n', { externalId: 0, front: 1, back: 2 });
    expect(second.notes).toHaveLength(1);
    expect(second.notes[0]?.fields['front']).toBe('Neu');
  });

  it('does not touch another list that uses the same IDs', async () => {
    const store = createMemoryStore();
    await run(store, '1;Herz;Pumpe\n', { externalId: 0, front: 1, back: 2 });
    const other = await store.decks.create({ parentId: null, name: 'Andere' });
    const { records } = csvRecords(
      parseCsv('1;Adrenalin;Dosis\n', ';').rows,
      { externalId: 0, front: 1, back: 2 },
      other.id,
    );
    const found = await store.importWriter.findNotes({
      externalIds: records.map((r) => r.externalId),
      ids: [],
    });
    expect(found).toEqual([]);
  });

  it('lists rows without a front and duplicates with their line', () => {
    const rows = parseCsv(';x\na;1\na;2\nb;3\n', ';').rows;
    const { records, issues } = csvRecords(rows, { front: 0, back: 1 }, DECK);
    expect(records).toHaveLength(2);
    expect(issues).toEqual([
      { line: 1, code: 'emptyFront' },
      { line: 3, code: 'duplicate' },
    ]);
  });

  it('guesses columns from German headers', () => {
    expect(guessMapping(['ID', 'Antwort', 'Frage', 'Tags'], 4)).toEqual({
      externalId: 0,
      back: 1,
      front: 2,
      tags: 3,
    });
    expect(guessMapping(null, 3)).toEqual({ front: 0, back: 1 });
  });

  it.each([
    '<img src=x onerror=alert(1)>',
    '# keine Überschrift',
    '1. keine Liste',
    '- kein Punkt',
    '**nicht fett** und [kein](Link)',
    '![](media:018f0000-0000-7000-8000-000000000001)',
    '&amp; bleibt',
  ])('shows %s as plain text', (cell) => {
    const html = renderMarkdown(textToMarkdown(cell));
    const shown = html
      .replace(/<\/?p>/g, '')
      .replace(/&#x3C;|&lt;/g, '<')
      .replace(/&#x26;|&amp;/g, '&');
    expect(shown.trim()).toBe(cell);
  });
});
