import type { AnkiCard, AnkiCollection, AnkiDeck, AnkiRevlogEntry } from '../types.js';
import type { ImportBundle } from '@kartei/format';
import { classifyNotetype, type NotetypeClass } from './classify.js';
import { mapDecks } from './decks.js';
import { ANKI_DEFAULT_DECK_ID } from './ids.js';
import { FieldConverter, mapNote, type NoteContext } from './notes.js';
import { emptyRevlogStats } from './revlog.js';
import type { AnkiMappingStats, MapAnkiOptions } from './types.js';

export * from './types.js';
export {
  ANKI_NAMESPACE,
  deckIdFor,
  deckIdForName,
  logIdFor,
  noteExternalId,
  noteIdFor,
  rootDeckIdFor,
  templateExternalId,
} from './ids.js';
export { classifyNotetype, type NotetypeClass } from './classify.js';
export { REVIEW_TAG, MediaResolveError } from './notes.js';
export { mapRevlog, type LogImportMeta, type RevlogStats } from './revlog.js';
export { renderTemplate, templateRefs } from './template.js';

function emptyStats(): AnkiMappingStats {
  return {
    notes: { total: 0, basic: 0, cloze: 0, fallback: 0, skippedNoCards: 0, skippedNoNotetype: 0, skippedImageOcclusion: 0, errors: 0, skippedError: 0 },
    fallbackByNotetype: {},
    cards: { total: 0, mapped: 0, empty: 0, suspended: 0, flagged: 0, buriedIgnored: 0, stateWithoutHistory: 0,
      newWithHistory: 0, fromFilteredDeck: 0, otherDeck: 0, deckMissing: 0 },
    logs: { ...emptyRevlogStats(), total: 0, ofEmptyCards: 0, ofSkippedNotes: 0, orphan: 0 },
    media: { referenced: 0, resolved: 0, missing: 0, svg: 0, unused: 0 },
    decks: { created: 0, filteredSkipped: 0, parentsCreated: 0 },
    html: { color: 0, font: 0, underline: 0, script: 0, unknownTag: 0, svg: 0 },
  }; // prettier-ignore
}

/**
 * Maps a read Anki collection onto an `ImportBundle` (ADR 0015), which `applyImport` writes
 * (ADR 0016). Pure apart from the injected media resolver: no DOM, no storage. All ids are
 * deterministic, so importing the same file again changes nothing and newer reviews are added.
 */
export async function mapAnkiCollection(
  c: AnkiCollection,
  o: MapAnkiOptions,
): Promise<{ bundle: ImportBundle; stats: AnkiMappingStats }> {
  const stats = emptyStats();
  const revlogStats = emptyRevlogStats();
  const nowDate = o.now();
  const at = nowDate.toISOString();
  stats.notes.total = c.notes.length;
  stats.cards.total = c.cards.length;
  stats.logs.total = c.revlog.length;

  // Effective deck of every card: filtered decks give the card back to its original deck.
  const deckById = new Map<number, AnkiDeck>(c.decks.map((d) => [d.id, d]));
  const isNormal = (id: number) => {
    const d = deckById.get(id);
    return d !== undefined && !d.isFiltered;
  };
  const effective = new Map<number, number>();
  for (const card of c.cards) {
    let id = card.deckId;
    // Only a filtered (or vanished) deck gives the card back; a stale `odid` elsewhere is ignored.
    if (card.originalDeckId !== 0 && (deckById.get(id)?.isFiltered ?? true)) {
      stats.cards.fromFilteredDeck++;
      id = card.originalDeckId;
    }
    if (!isNormal(id)) {
      stats.cards.deckMissing++;
      id = ANKI_DEFAULT_DECK_ID;
    }
    effective.set(card.id, id);
  }
  const decks = [...c.decks];
  if (!deckById.has(ANKI_DEFAULT_DECK_ID)) {
    decks.push({
      id: ANKI_DEFAULT_DECK_ID,
      name: 'Default',
      path: ['Default'],
      parentId: null,
      description: '',
      isFiltered: false,
    });
  }

  const notetypes = new Map(c.notetypes.map((nt) => [nt.id, nt]));
  const classes = new Map<number, NotetypeClass>();
  for (const nt of c.notetypes) classes.set(nt.id, classifyNotetype(nt));

  const cardsByNote = new Map<number, AnkiCard[]>();
  for (const card of c.cards)
    cardsByNote.set(card.noteId, [...(cardsByNote.get(card.noteId) ?? []), card]);
  for (const list of cardsByNote.values()) list.sort((a, b) => a.ord - b.ord);
  const revlogByCard = new Map<number, AnkiRevlogEntry[]>();
  for (const e of c.revlog) revlogByCard.set(e.cardId, [...(revlogByCard.get(e.cardId) ?? []), e]);
  for (const [cardId, list] of revlogByCard) {
    if (!effective.has(cardId)) stats.logs.orphan += list.length;
  }

  // Only decks of cards that will be imported count as used (the default deck needs cards).
  const used = new Set<number>();
  for (const note of c.notes) {
    const cls = classes.get(note.notetypeId);
    if (!cls || cls.kind === 'imageOcclusion' || cls.kind === 'imageOcclusionAddon') continue;
    for (const card of cardsByNote.get(note.id) ?? []) used.add(effective.get(card.id) as number);
  }
  const deckMap = mapDecks(decks, used, at, o.rootDeck);
  stats.decks = {
    created: deckMap.decks.length,
    filteredSkipped: deckMap.filteredSkipped,
    parentsCreated: deckMap.parentsCreated,
  };

  const converter = new FieldConverter(o.media);
  const ctx: NoteContext = {
    converter,
    deckOf: (card) => {
      const anki = effective.get(card.id) ?? ANKI_DEFAULT_DECK_ID;
      const id = deckMap.idOf(anki) ?? deckMap.idOf(ANKI_DEFAULT_DECK_ID);
      if (id === undefined) throw new Error('deck not mapped');
      return { id, name: deckMap.nameOf(anki) };
    },
    revlogOf: (id) => revlogByCard.get(id) ?? [],
    stats,
    revlogStats,
  };

  const notes: ImportBundle['notes'] = [];
  const sorted = [...c.notes].sort((a, b) => a.id - b.id);
  for (const note of sorted) {
    const nt = notetypes.get(note.notetypeId);
    const cls = classes.get(note.notetypeId);
    const cards = cardsByNote.get(note.id) ?? [];
    if (!nt || !cls) {
      stats.notes.skippedNoNotetype++;
    } else {
      const before = notes.length;
      notes.push(...(await mapNote(nt, cls, note, cards, ctx, nowDate.getTime())));
      if (notes.length > before) continue;
    }
    // Skipped note: its history is not imported.
    for (const card of cards)
      stats.logs.ofSkippedNotes += (revlogByCard.get(card.id) ?? []).filter(
        (e) => e.ease !== 0,
      ).length;
  }

  Object.assign(stats.logs, ctx.revlogStats);
  stats.media = converter.mediaStats;
  stats.media.unused = c.media.names().filter((n) => !converter.referenced.has(n)).length;
  stats.html = { ...converter.dropped };

  const unsupported: Record<string, number> = {};
  if (stats.notes.skippedImageOcclusion > 0)
    unsupported['anki.imageOcclusion'] = stats.notes.skippedImageOcclusion;
  if (stats.cards.empty > 0) unsupported['anki.emptyCards'] = stats.cards.empty;
  if (stats.media.svg > 0) unsupported['anki.svgMedia'] = stats.media.svg;

  return {
    bundle: {
      origin: 'anki',
      // 'backup' so new Anki reviews of existing cards are merged; a share would drop them.
      kind: 'backup',
      presets: [],
      sources: [],
      decks: deckMap.decks,
      structureUpdate: 'never',
      notes,
      unsupported,
    },
    stats,
  };
}
