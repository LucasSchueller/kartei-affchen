import { isMarked, type Id } from '@kartei/core';
import {
  buildSessionPlan,
  sessionConfigFrom,
  settingsOf,
  type StudyContext,
} from '@kartei/session';

/** Value of the `list` search parameter of the study page. */
export const MARKED_LIST = 'marked';

/**
 * Marked cards of the deck and its sub-decks, due or not, in the order of the deck settings.
 * Suspended cards and archived sub-decks are left out, as in every session.
 */
export function markedCardIds(ctx: StudyContext, deckId: Id, seed: number): readonly Id[] {
  const root = settingsOf(ctx).get(deckId);
  if (!root) return [];
  const marked = { ...ctx, cards: ctx.cards.filter(isMarked) };
  return buildSessionPlan(deckId, marked, { ...sessionConfigFrom(root), selection: 'all' }, seed)
    .cardIds;
}
