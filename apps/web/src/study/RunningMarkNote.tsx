import { isMarked, markNoteOf, type Id } from '@kartei/core';
import { MarkNote } from '../browser/MarkNote';
import { useLive } from '../store/useLive';

/** Offers the note on the mark once the running card is marked. */
export function RunningMarkNote({ cardId }: { cardId: Id }) {
  const card = useLive((s) => s.cards.get(cardId), [cardId]);
  if (card.status !== 'ready' || !card.value || !isMarked(card.value)) return null;
  return <MarkNote cardId={cardId} note={markNoteOf(card.value)} />;
}
