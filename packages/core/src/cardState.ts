import type { Card } from './schema/entities.js';

/** Failures (FSRS lapses) from which a card counts as a problem card (concept 4.8). */
export const LEECH_LAPSES = 8;

export function isLeech(card: Pick<Card, 'schedule'>): boolean {
  return card.schedule.lapses >= LEECH_LAPSES;
}

/** Card flag: the card should be reviewed by the user. */
export const REVIEW_NEEDED_FLAG = 'review-needed';

/** Card flag: the user's own mark. Unlike `REVIEW_NEEDED_FLAG`, the app never sets or clears it. */
export const MARKED_FLAG = 'marked';

/** Coloured Anki flags are kept as `anki:<colour>` (ADR 0015) and count as a mark (ADR 0030). */
const ANKI_FLAG_PREFIX = 'anki:';

const isMark = (flag: string): boolean => flag === MARKED_FLAG || flag.startsWith(ANKI_FLAG_PREFIX);

export function isMarked(card: Pick<Card, 'flags'>): boolean {
  return card.flags?.some(isMark) ?? false;
}

/** The flags with the mark set or removed; all other flags stay. */
export function withMark(flags: readonly string[] | undefined, marked: boolean): string[] {
  const now = flags ?? [];
  if (!marked) return now.filter((flag) => !isMark(flag));
  return now.some(isMark) ? [...now] : [...now, MARKED_FLAG];
}

/** Note on the mark, `undefined` without one. A removed mark hides its note but keeps it. */
export function markNoteOf(card: Pick<Card, 'flags' | 'markNote'>): string | undefined {
  return (isMarked(card) && card.markNote?.trim()) || undefined;
}
