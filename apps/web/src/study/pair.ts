import type { Id, KarteiStore } from '@kartei/core';
import {
  buildSessionPlan,
  loadStudyContext,
  sessionConfigFrom,
  settingsOf,
  type StudyEntry,
} from '@kartei/session';

/**
 * All cards of the deck and its sub-decks in random order (concept 4.9, "Lernen mit anderen").
 * Read once; nothing is ever written. Null if the deck does not exist.
 */
export async function loadPairCards(
  store: KarteiStore,
  deckId: Id,
  seed: number,
): Promise<{ deckName: string; entries: StudyEntry[] } | null> {
  const ctx = await loadStudyContext(store, new Date());
  const deck = ctx.decks.find((d) => d.id === deckId);
  const settings = settingsOf(ctx);
  const root = settings.get(deckId);
  if (!deck || !root) return null;
  const plan = buildSessionPlan(
    deckId,
    ctx,
    { ...sessionConfigFrom(root), selection: 'all', order: 'random', subdeckMode: 'mixed' },
    seed,
  );
  const cards = new Map(ctx.cards.map((c) => [c.id, c]));
  const notes = new Map(ctx.notes.map((n) => [n.id, n]));
  const decks = new Map(ctx.decks.map((d) => [d.id, d]));
  const entries = plan.cardIds.flatMap((id) => {
    const card = cards.get(id);
    const note = card && notes.get(card.noteId);
    const own = note && decks.get(note.deckId);
    const ownSettings = own && settings.get(own.id);
    if (!card || !note || !own || !ownSettings) return [];
    return [{ card, note, deck: own, settings: ownSettings, previousFailedSubItems: [] }];
  });
  return { deckName: deck.name, entries };
}

export interface PairProgress {
  index: number;
  known: number;
  unknown: number;
}

export const PAIR_START: PairProgress = { index: 0, known: 0, unknown: 0 };

/** `null` = "next" without a verdict. */
export function pairStep(p: PairProgress, known: boolean | null): PairProgress {
  return {
    index: p.index + 1,
    known: p.known + (known === true ? 1 : 0),
    unknown: p.unknown + (known === false ? 1 : 0),
  };
}

/** Whether to hint at swapping roles before the card at `index` (never for the first). */
export function swapRoles(index: number, every: number): boolean {
  return every !== 0 && index !== 0 && index % every === 0;
}
