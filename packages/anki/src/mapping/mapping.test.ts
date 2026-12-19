/**
 * Anki mapping (ADR 0015 sections 2, 3, 4, 7, 8, 9) on generated packages only. Every test
 * names the ADR case it covers. Imports run through `applyImport` into the memory store, so
 * the checks are on what a user would actually get.
 */
import { createHash } from 'node:crypto';
import { builtinCardTypes, createRegistry } from '@kartei/card-types';
import { DEFAULT_SETTINGS, cardIdFor, mediaIdFor, type KarteiStore, type Note } from '@kartei/core';
import { createMemoryStore } from '@kartei/core/testing';
import { applyImport, type ApplyImportOptions, type ImportBundle } from '@kartei/format';
import { recomputeSchedule } from '@kartei/scheduler';
import { beforeAll, describe, expect, it } from 'vitest';
import { readAnkiPackage, type AnkiCollection } from '../index.js';
import { buildFixtures, CREATED, VARIANTS } from '../testing/fixtures.js';
import {
  buildRichFixtures,
  DECK,
  NOTE,
  NT,
  RICH_VARIANTS,
  type RichVariantName,
} from '../testing/fixtures.rich.js';
import {
  REVIEW_TAG,
  deckIdFor,
  deckIdForName,
  mapAnkiCollection,
  noteExternalId,
  noteIdFor,
  templateExternalId,
  type MediaResolver,
} from './index.js';

const NOW = new Date('2030-03-01T08:00:00.000Z');
const DAY = { timezone: 'Europe/Berlin', dayStartHour: 4 };

/** Fake of the worker resolver: id from the SHA-256 of the bytes, SVG refused, counts calls. */
function resolverFor(c: AnkiCollection): MediaResolver & { calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    resolve(name) {
      calls.push(name);
      const bytes = c.media.get(name);
      if (!bytes || /\.svg$/i.test(name)) return Promise.resolve(null);
      const hash = createHash('sha256').update(bytes).digest('hex');
      const mime = name.endsWith('.mp3') ? 'audio/mpeg' : 'image/png';
      return Promise.resolve({ mediaId: mediaIdFor(hash), mime });
    },
  };
}

const map = (c: AnkiCollection) => mapAnkiCollection(c, { media: resolverFor(c), now: () => NOW });

function opts(): ApplyImportOptions {
  return {
    dayFrame: DAY,
    registry: createRegistry(builtinCardTypes()),
    settingsFor: () => DEFAULT_SETTINGS,
    now: () => NOW,
  };
}

const newStore = (): KarteiStore => createMemoryStore(() => NOW);

async function dump(store: KarteiStore) {
  const r = store.exportReader;
  const notes = await r.pageNotes(null, 10_000);
  const cards = await r.listCardsByNotes(notes.map((n) => n.id));
  const logs = await r.pageLogs(null, 100_000);
  return { notes, cards, logs, decks: await r.listDecks() };
}

const byExt = (notes: readonly Note[], ext: string): Note => {
  const n = notes.find((x) => x.externalId === ext);
  if (!n) throw new Error(`no note ${ext}`);
  return n;
};
const bundleNote = (b: ImportBundle, ext: string) => {
  const n = b.notes.find((x) => x.note.externalId === ext);
  if (!n) throw new Error(`no bundle note ${ext}`);
  return n;
};
const guidOf = (c: AnkiCollection, id: number) =>
  (c.notes.find((n) => n.id === id) as { guid: string }).guid;

describe.each(VARIANTS.filter((v) => v !== 'apkg-dummy-only'))('basic package %s', (name) => {
  let col: AnkiCollection;
  beforeAll(async () => {
    const files = await buildFixtures();
    col = await readAnkiPackage(files[name], {
      container: name.startsWith('colpkg') ? 'colpkg' : 'apkg',
    });
  });

  it('maps every non-occlusion note and imports without invalid notes (ADR 0015 section 2)', async () => {
    const { bundle, stats } = await map(col);
    expect(stats.notes).toMatchObject({
      basic: 5,
      cloze: 2,
      fallback: 0,
      skippedImageOcclusion: 2,
      errors: 0,
      skippedError: 0,
    });
    const store = newStore();
    const report = await applyImport(bundle, store.importWriter, opts());
    expect(report.notes).toMatchObject({ created: 7, skippedInvalid: 0 });
    const reversed = bundleNote(bundle, noteExternalId('g-rev-1'));
    expect(reversed.note.fields).toMatchObject({ reverse: true });
    expect(reversed.cards?.map((c) => c.key)).toEqual(['fwd', 'rev']);
    // `[sound:]` becomes a media link, the audio file is resolved.
    expect(String(reversed.note.fields.front)).toMatch(/\[Audio: aussprache\.mp3\]\(media:/);
  });
});

describe.each(RICH_VARIANTS)('rich package %s', (variant: RichVariantName) => {
  const withDefaultCards = variant === 'colpkg-rich-anki2';
  let col: AnkiCollection;
  let bundle: ImportBundle;
  let stats: Awaited<ReturnType<typeof map>>['stats'];
  let store: KarteiStore;
  let db: Awaited<ReturnType<typeof dump>>;

  beforeAll(async () => {
    const files = await buildRichFixtures();
    col = await readAnkiPackage(files[variant], { container: 'colpkg' });
    ({ bundle, stats } = await map(col));
    store = newStore();
    await applyImport(bundle, store.importWriter, opts());
    db = await dump(store);
  });

  const ext = (id: number) => noteExternalId(guidOf(col, id));
  const cardsOfNote = (noteId: string) => db.cards.filter((c) => c.noteId === noteId);
  const logsOfCard = (cardId: string) => db.logs.filter((l) => l.cardId === cardId);

  it('detects German stock notetypes by structure, not name (ADR 0015 section 2)', () => {
    expect(byExt(db.notes, ext(NOTE.htmlSubSup)).type).toBe('basic');
    expect(byExt(db.notes, ext(NOTE.typing)).type).toBe('basic');
    expect(byExt(db.notes, ext(NOTE.cloze))).toMatchObject({
      type: 'cloze',
      fields: { mode: 'perCloze' },
    });
    expect(byExt(db.notes, ext(NOTE.cloze)).fields.text).toBe('{{c1::Mitose}} und {{c2::Meiose}}');
    expect(byExt(db.notes, ext(NOTE.clozeHint)).fields.text).toBe(
      '{{c1::Chloroplast::Organell}} macht Zucker',
    );
    // Typing answer: the input box is not a shown field, so it is a plain basic note.
    expect(byExt(db.notes, ext(NOTE.typing)).fields).toMatchObject({
      front: 'Pferd',
      back: 'horse',
    });
  });

  it('creates the reverse card of "optional reversed" only when Anki had ord 1 (ADR 0015 section 2)', () => {
    const withRev = byExt(db.notes, ext(NOTE.optionalWith));
    const without = byExt(db.notes, ext(NOTE.optionalWithout));
    expect(withRev.fields).toMatchObject({ front: 'Katze', back: 'cat', reverse: true });
    expect(without.fields).toMatchObject({ front: 'Maus', back: 'mouse', reverse: false });
    expect(cardsOfNote(withRev.id)).toHaveLength(2);
    expect(cardsOfNote(without.id)).toHaveLength(1);
    // The "add reverse" flag is a condition only: no noise in extra.
    expect(withRev.extra).toBeUndefined();
  });

  it('keeps fields no template maps in extra (ADR 0015 section 2)', () => {
    // Cloze "Zusatz" is the only other field: no prefix.
    expect(byExt(db.notes, ext(NOTE.cloze)).extra).toBe('Zellteilung');
    expect(byExt(db.notes, ext(NOTE.clozeEmptyCard)).extra).toBeUndefined();
  });

  it('turns a notetype with three templates into three basic notes with tag and own history (ADR 0015 section 4)', () => {
    const guid = guidOf(col, NOTE.threeTemplates);
    const notes = [0, 1, 2].map((ord) => byExt(db.notes, templateExternalId(guid, ord)));
    for (const n of notes) {
      expect(n.type).toBe('basic');
      expect(n.tags).toContain(REVIEW_TAG);
      expect(cardsOfNote(n.id)).toHaveLength(1);
    }
    expect(notes.map((n) => n.fields.front)).toEqual(['aqua', 'Wasser', 'Aqua est vita.']);
    expect(notes[1]?.fields.back).toMatch(/^aqua\\?\s+\[Audio: aussprache\.mp3\]\(media:/);
    // Template 0 shows Wort and Bedeutung: Beispiel and Aussprache go to extra with names.
    expect(notes[0]?.extra).toMatch(
      /^\*\*Beispiel:\*\* Aqua est vita\.\n\n\*\*Aussprache:\*\* \[Audio/,
    );
    // Note without an example: only two Anki cards, so only two notes.
    const guid2 = guidOf(col, NOTE.threeTemplatesNoExample);
    expect(db.notes.filter((n) => n.externalId?.startsWith(`anki:${guid2}:`))).toHaveLength(2);
    expect(stats.fallbackByNotetype['Vokabel mit drei Richtungen']).toBe(2);
    expect(stats.notes.fallback).toBe(5);
  });

  it('maps the history of each fallback template to its own card', async () => {
    // Add a review to the second template card and import that collection.
    const ankiCard = col.cards.find((c) => c.noteId === NOTE.threeTemplates && c.ord === 1);
    const changed: AnkiCollection = {
      ...col,
      revlog: [
        ...col.revlog,
        {
          id: (CREATED + 86_400 * 3) * 1000,
          cardId: ankiCard!.id,
          ease: 3,
          interval: 1,
          lastInterval: 0,
          factor: 0,
          time: 1000,
          type: 0,
        },
      ],
    };
    const { bundle: b } = await map(changed);
    const note = bundleNote(b, templateExternalId(guidOf(col, NOTE.threeTemplates), 1));
    expect(note.logs).toHaveLength(1);
    expect(note.logs?.[0]?.cardId).toBe(cardIdFor(note.note.id, 'fwd'));
    expect(
      bundleNote(b, templateExternalId(guidOf(col, NOTE.threeTemplates), 0)).logs,
    ).toHaveLength(0);
  });

  it('maps revlog: ease to rating, filtered preview not counted, forget resets (ADR 0015 section 7)', () => {
    const logsOf = (id: number) => {
      const n = byExt(db.notes, ext(id));
      return logsOfCard(cardIdFor(n.id, 'fwd'));
    };
    const review = logsOf(NOTE.review);
    expect(review.map((l) => l.rating)).toEqual([3, 3, 3, 4]);
    expect(
      review.every((l) => l.countedForFsrs && l.mode === 'scheduled' && l.kind === 'review'),
    ).toBe(true);
    expect(review[0]?.answer).toEqual({ scheme: 'anki', value: 3 });

    const resched = logsOf(NOTE.filteredResched);
    expect(resched.map((l) => [l.mode, l.countedForFsrs])).toEqual([
      ['scheduled', true],
      ['scheduled', true],
      ['offSchedule', true],
    ]);
    const preview = logsOf(NOTE.filteredPreview);
    expect(preview.map((l) => [l.mode, l.countedForFsrs])).toEqual([
      ['scheduled', true],
      ['scheduled', true],
      ['offSchedule', false],
      ['offSchedule', false],
    ]);

    // "Forget": both earlier reviews stay for statistics, do not count; the card is new again.
    const forgotten = logsOf(NOTE.forgotten);
    expect(forgotten).toHaveLength(2);
    expect(
      forgotten.every(
        (l) =>
          !l.countedForFsrs && (l as { import?: { beforeReset?: boolean } }).import?.beforeReset,
      ),
    ).toBe(true);
    const fcard = db.cards.find((c) => c.id === forgotten[0]?.cardId);
    expect(fcard?.schedule).toMatchObject({ status: 'new', reps: 0 });

    // Manual and rescheduling entries (ease 0) never become logs.
    expect(logsOf(NOTE.rescheduled)).toHaveLength(2);
    expect(logsOf(NOTE.suspended)).toHaveLength(2);
    expect(stats.logs.manual).toBe(3);
  });

  it('stores every card state as recomputed from its logs (ADR 0007, ADR 0015 section 7)', async () => {
    for (const card of db.cards) {
      const logs = db.logs.filter((l) => l.cardId === card.id);
      expect(card.schedule).toEqual(await recomputeSchedule(card.id, logs));
    }
    const review = byExt(db.notes, ext(NOTE.review));
    expect(db.cards.find((c) => c.noteId === review.id)?.schedule.status).toBe('review');
  });

  it('takes suspended and flags, ignores buried, imports a state without history as new (ADR 0015 section 8)', () => {
    const card = (id: number) => db.cards.find((c) => c.noteId === byExt(db.notes, ext(id)).id);
    expect(card(NOTE.suspended)?.suspended).toBe(true);
    expect(card(NOTE.leech)?.suspended).toBe(true);
    expect(card(NOTE.buriedScheduler)).toMatchObject({ suspended: false });
    expect(card(NOTE.buriedScheduler)?.buriedUntil).toBeUndefined();
    expect(card(NOTE.flagged)?.flags).toEqual(['anki:green']);
    expect(byExt(db.notes, ext(NOTE.flagged)).tags).toContain('marked');
    expect(card(NOTE.stateWithoutLog)?.schedule.status).toBe('new');
    expect(stats.cards).toMatchObject({
      suspended: 2,
      buriedIgnored: 2,
      flagged: 1,
      stateWithoutHistory: 1,
    });
  });

  it('puts cards of a filtered deck into their original deck, no filtered deck is created (ADR 0015 section 8)', () => {
    for (const id of [NOTE.filteredResched, NOTE.filteredPreview]) {
      expect(byExt(db.notes, ext(id)).deckId).toBe(deckIdFor(DECK.cell));
    }
    expect(db.decks.find((d) => d.id === deckIdFor(DECK.filtered))).toBeUndefined();
    expect(stats.cards.fromFilteredDeck).toBe(2);
  });

  it('builds the deck tree from the :: paths, alphabetically, default deck only with cards (ADR 0015 section 8)', () => {
    const byId = new Map(db.decks.map((d) => [d.id, d]));
    const pathOf = (id: string): string => {
      const d = byId.get(id)!;
      return d.parentId ? `${pathOf(d.parentId)}::${d.name}` : d.name;
    };
    const paths = db.decks.map((d) => pathOf(d.id)).sort();
    const expected = [
      'Biologie',
      'Biologie::Zelle',
      'Biologie::Zelle::Organellen',
      'Leerer Stapel',
      'Prüfung',
      'Prüfung::Woche 1',
      'Sprachen',
      'Sprachen::Latein',
      ...(withDefaultCards ? ['Default'] : []),
    ].sort();
    expect(paths).toEqual(expected);
    expect(byId.get(deckIdForName('Prüfung'))?.name).toBe('Prüfung');
    const roots = db.decks
      .filter((d) => d.parentId === null)
      .sort((a, b) => (a.position < b.position ? -1 : 1));
    expect(roots.map((d) => d.name)).toEqual([
      'Biologie',
      ...(withDefaultCards ? ['Default'] : []),
      'Leerer Stapel',
      'Prüfung',
      'Sprachen',
    ]);
  });

  it('converts HTML safely and resolves media once per name (ADR 0015 sections 3 and 6)', () => {
    const sub = byExt(db.notes, ext(NOTE.htmlSubSup));
    expect(sub.fields.front).toContain('H₂O');
    expect(sub.fields.back).toContain('Ca²⁺');
    const styles = byExt(db.notes, ext(NOTE.htmlStyles));
    expect(String(styles.fields.back)).not.toMatch(/javascript|<span|<font/);
    const media = byExt(db.notes, ext(NOTE.mediaCases));
    // Same bytes under two names: one media id.
    const ids = [...String(media.fields.front).matchAll(/media:([0-9a-f-]+)/g)].map((m) => m[1]);
    expect(ids).toHaveLength(2);
    expect(new Set(ids).size).toBe(1);
    expect(media.fields.back).toContain('[Bild fehlt: fehlt.png]');
    const svg = byExt(db.notes, ext(NOTE.soundAndSvg));
    expect(svg.fields.back).toContain('[Bild fehlt: schema.svg]');
    expect(stats.media).toMatchObject({ missing: 1, svg: 1 });
    expect(stats.html.underline).toBeGreaterThan(0);
  });

  it('skips the cloze card without a cloze, with its history (ADR 0015 section 2)', () => {
    const n = byExt(db.notes, ext(NOTE.clozeEmptyCard));
    expect(cardsOfNote(n.id).map((c) => c.id)).toEqual([cardIdFor(n.id, 'c1')]);
    expect(stats.cards.empty).toBe(1);
    expect(bundle.unsupported['anki.emptyCards']).toBe(1);
  });

  it('a second import of the same file adds nothing (ADR 0015 section 9)', async () => {
    const again = await map(col);
    const report = await applyImport(again.bundle, store.importWriter, opts());
    expect(report.notes).toMatchObject({ created: 0, updated: 0, conflicts: 0 });
    expect(report.notes.unchanged).toBe(db.notes.length);
    expect(report.cards).toEqual({ created: 0, restored: 0, removed: 0 });
    expect(report.logs.added).toBe(0);
    expect(report.decks.created).toBe(0);
    expect(await dump(store)).toEqual(db);
  });

  it('a file with more reviews adds only those and recomputes the card (ADR 0015 section 9)', async () => {
    const s = newStore();
    await applyImport(bundle, s.importWriter, opts());
    const ankiCard = col.cards.find((c) => c.noteId === NOTE.review)!;
    const later: AnkiCollection = {
      ...col,
      notes: col.notes.map((n) => (n.id === NOTE.review ? { ...n } : n)),
      revlog: [
        ...col.revlog,
        {
          id: (CREATED + 86_400 * 50) * 1000,
          cardId: ankiCard.id,
          ease: 1,
          interval: -600,
          lastInterval: 30,
          factor: 2400,
          time: 5000,
          type: 1,
        },
      ],
    };
    const before = await dump(s);
    const report = await applyImport((await map(later)).bundle, s.importWriter, opts());
    expect(report.logs.added).toBe(1);
    expect(report.notes.created).toBe(0);
    const after = await dump(s);
    expect(after.logs).toHaveLength(before.logs.length + 1);
    const cardId = cardIdFor(noteIdFor(ext(NOTE.review)), 'fwd');
    const card = after.cards.find((c) => c.id === cardId)!;
    const logs = after.logs.filter((l) => l.cardId === cardId);
    expect(logs).toHaveLength(5);
    expect(card.schedule).toEqual(await recomputeSchedule(cardId, logs));
    expect(card.schedule.lapses).toBe(1);
    // Every other card is untouched.
    expect(after.cards.filter((c) => c.id !== cardId)).toEqual(
      before.cards.filter((c) => c.id !== cardId),
    );
  });

  it('a nested cloze card with reviews keeps its history the fallback way (ADR 0015 sections 2 and 4)', async () => {
    const cards = col.cards.filter((c) => c.noteId === NOTE.cloze);
    const nested: AnkiCollection = {
      ...col,
      notes: col.notes.map((n) =>
        n.id === NOTE.cloze
          ? { ...n, fields: ['{{c1::Zell {{c2::teilung}} heute}}', 'Zusatz'] }
          : n,
      ),
      revlog: [
        ...col.revlog,
        {
          id: (CREATED + 86_400 * 4) * 1000,
          cardId: cards[1]!.id,
          ease: 3,
          interval: 1,
          lastInterval: 0,
          factor: 0,
          time: 900,
          type: 0,
        },
      ],
    };
    const { bundle: b, stats: s } = await map(nested);
    const guid = guidOf(col, NOTE.cloze);
    expect(b.notes.some((n) => n.note.externalId === noteExternalId(guid))).toBe(false);
    const second = bundleNote(b, templateExternalId(guid, 1));
    expect(second.note.tags).toContain(REVIEW_TAG);
    expect(second.logs).toHaveLength(1);
    expect(s.cards.empty).toBe(stats.cards.empty);
  });

  it('counts reviews after a forget again (ADR 0015 section 7)', async () => {
    const ankiCard = col.cards.find((c) => c.noteId === NOTE.forgotten)!;
    const later: AnkiCollection = {
      ...col,
      revlog: [
        ...col.revlog,
        {
          id: (CREATED + 86_400 * 12) * 1000,
          cardId: ankiCard.id,
          ease: 3,
          interval: -600,
          lastInterval: 0,
          factor: 0,
          time: 2000,
          type: 0,
        },
      ],
    };
    const note = bundleNote((await map(later)).bundle, ext(NOTE.forgotten));
    expect(note.logs?.map((l) => l.countedForFsrs)).toEqual([false, false, true]);
  });

  it('keeps real content of a field used only as a condition, drops switch values', async () => {
    const changed: AnkiCollection = {
      ...col,
      notes: col.notes.map((n) =>
        n.id === NOTE.optionalWithout
          ? { ...n, fields: ['Maus', 'mouse', 'Merke: Mehrzahl Mäuse'] }
          : n,
      ),
    };
    const { bundle: b } = await map(changed);
    expect(bundleNote(b, ext(NOTE.optionalWithout)).note.extra).toBe('Merke: Mehrzahl Mäuse');
    expect(bundleNote(b, ext(NOTE.optionalWith)).note.extra).toBeUndefined();
  });

  it('ignores a stale original deck of a card in a normal deck', async () => {
    const changed: AnkiCollection = {
      ...col,
      cards: col.cards.map((c) =>
        c.noteId === NOTE.review ? { ...c, originalDeckId: DECK.latin } : c,
      ),
    };
    const { bundle: b } = await map(changed);
    expect(bundleNote(b, ext(NOTE.review)).note.deckId).toBe(deckIdFor(DECK.cell));
  });

  it('counts image occlusion notes as not yet imported (F7b)', () => {
    expect(stats.notes.skippedImageOcclusion).toBe(8);
    expect(bundle.notes.some((n) => n.note.externalId?.includes('g-io'))).toBe(false);
    expect(col.notetypes.find((n) => n.id === NT.occlusionAddon)).toBeDefined();
  });

  it('can put all root decks below one parent', async () => {
    const { bundle: b } = await mapAnkiCollection(col, {
      media: resolverFor(col),
      now: () => NOW,
      rootDeck: { name: 'Anki-Import' },
    });
    const root = b.decks[0]!;
    expect(root).toMatchObject({ name: 'Anki-Import', parentId: null });
    expect(b.decks.filter((d) => d.parentId === null)).toHaveLength(1);
    expect(b.decks.find((d) => d.id === deckIdFor(DECK.biology))?.parentId).toBe(root.id);
  });
});

describe('media resolver', () => {
  it('is asked once per name and a failure stops the mapping', async () => {
    const files = await buildRichFixtures();
    const col = await readAnkiPackage(files['colpkg-rich-anki21b'], { container: 'colpkg' });
    const r = resolverFor(col);
    await mapAnkiCollection(col, { media: r, now: () => NOW });
    expect(r.calls.length).toBe(new Set(r.calls).size);
    await expect(
      mapAnkiCollection(col, {
        media: { resolve: () => Promise.reject(new Error('quota')) },
        now: () => NOW,
      }),
    ).rejects.toThrow('Media resolver failed');
  });
});
