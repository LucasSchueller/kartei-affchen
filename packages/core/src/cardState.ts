import type { Card } from './schema/entities.js';

/** Lapses from which a card counts as a problem card (leech). */
export const LEECH_LAPSES = 8;

/** Entry of `card.flags` for cards the user wants to check ("zu prüfen"). */
export const REVIEW_NEEDED_FLAG = 'review-needed';

export function isLeech(card: Card): boolean {
  return card.schedule.lapses >= LEECH_LAPSES;
}
