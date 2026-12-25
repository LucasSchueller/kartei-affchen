import type { Card } from './schema/entities.js';

/** Failures (FSRS lapses) from which a card counts as a problem card (concept 4.8). */
export const LEECH_LAPSES = 8;

export function isLeech(card: Pick<Card, 'schedule'>): boolean {
  return card.schedule.lapses >= LEECH_LAPSES;
}

/** Card flag: the card should be reviewed by the user. */
export const REVIEW_NEEDED_FLAG = 'review-needed';
