import {
  buildDeckTree,
  compareByPosition,
  resolveSettings,
  shownDeckIds,
  archivedDeckIds,
  type Card,
  type CardSpec,
  type Deck,
  type Id,
  type KarteiStore,
  type Note,
  type PresetSettings,
} from '@kartei/core';
import { initialSchedule } from '@kartei/scheduler';
import type { StudyEntry } from '@kartei/session';

async function settingsResolver(
  store: KarteiStore,
  decks: readonly Deck[],
): Promise<(deckId: Id) => PresetSettings> {
  const [presets, user] = await Promise.all([store.presets.list(), store.settings.getUser()]);
  const byId = new Map(decks.map((d) => [d.id, d]));
  const presetById = new Map(presets.map((p) => [p.id, p]));
  return (deckId) => resolveSettings(deckId, byId, presetById, user.defaultPresetId);
}

export interface DeckCards {
  deck: Deck;
  /** Every card in the order of the deck's card list, suspended ones included. */
  entries: StudyEntry[];
  /** Archived decks are never studied. */
  archived: boolean;
}

/**
 * All cards of a deck for looking at them. Read once like a session, so a card never changes under
 * the reader; nothing is ever written. Null if the deck does not exist.
 */
export async function loadDeckCards(
  store: KarteiStore,
  deckId: Id,
  withChildren: boolean,
): Promise<DeckCards | null> {
  const decks = await store.decks.list();
  const byId = new Map(decks.map((d) => [d.id, d]));
  const deck = byId.get(deckId);
  if (!deck) return null;
  const ids = withChildren ? shownDeckIds(buildDeckTree(decks), deckId) : [deckId];
  const notes = await store.notes.listByDecks(ids);
  const cards = await store.cards.listByNotes(notes.map((n) => n.id));
  const settingsOf = await settingsResolver(store, decks);
  const cardsOf = new Map<Id, Card[]>();
  for (const card of cards) {
    const list = cardsOf.get(card.noteId);
    if (list) list.push(card);
    else cardsOf.set(card.noteId, [card]);
  }
  const settings = new Map(ids.map((id) => [id, settingsOf(id)]));
  const entries = notes
    .map((note) => {
      const own = (cardsOf.get(note.id) ?? []).sort((a, b) => a.ordinal - b.ordinal);
      return { id: note.id, position: own[0]?.position ?? '', note, own };
    })
    .sort(compareByPosition)
    .flatMap(({ note, own }) =>
      own.map((card) => ({
        card,
        note,
        deck: byId.get(note.deckId) ?? deck,
        settings: settings.get(note.deckId) ?? settingsOf(note.deckId),
        previousFailedSubItems: [],
      })),
    );
  return { deck, entries, archived: archivedDeckIds(decks).has(deckId) };
}

/** Place of a card id or of the first card of a note id; the first card if it is gone. */
export function indexOfCard(entries: readonly StudyEntry[], id: Id | undefined): number {
  if (id === undefined) return 0;
  const card = entries.findIndex((e) => e.card.id === id);
  return Math.max(0, card >= 0 ? card : entries.findIndex((e) => e.note.id === id));
}

export type NoteDraft = Pick<
  Note,
  'type' | 'typeVersion' | 'fields' | 'tags' | 'tier' | 'sources' | 'extra' | 'annotation'
>;

/** The cards an unsaved note would make. They exist only for the preview. */
export async function draftCards(
  store: KarteiStore,
  deckId: Id,
  noteId: Id,
  draft: NoteDraft,
  specs: readonly CardSpec[],
): Promise<StudyEntry[]> {
  const decks = await store.decks.list();
  const deck = decks.find((d) => d.id === deckId);
  if (!deck) return [];
  const settings = (await settingsResolver(store, decks))(deckId);
  const { createdAt, updatedAt } = deck;
  const base = { createdAt, updatedAt, deletedAt: null };
  const note: Note = { ...draft, ...base, id: noteId, deckId };
  return specs.map((spec) => ({
    card: {
      ...base,
      id: `${noteId}:${spec.key}`,
      noteId,
      ordinal: spec.ordinal,
      position: '',
      suspended: false,
      schedule: initialSchedule(),
    },
    note,
    deck,
    settings,
    previousFailedSubItems: [],
  }));
}
