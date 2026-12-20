import type { Id, ReviewLog } from '@kartei/core';
import { prepareLogs, windowOf, type StatsContext } from './context.js';

export const RETENTION_DAYS = 30;
/** Below this many answers the rate is not shown ("noch zu wenig Daten"). */
export const RETENTION_MIN_ANSWERS = 20;

export interface Retention {
  /** Share of answers that were remembered, `null` when there is too little data. */
  rate: number | null;
  answers: number;
  remembered: number;
  enoughData: boolean;
}

function finish(answers: number, remembered: number): Retention {
  const enoughData = answers >= RETENTION_MIN_ANSWERS;
  return { rate: enoughData ? remembered / answers : null, answers, remembered, enoughData };
}

/**
 * True retention (ADR 0019 section 8): share of "remembered" (rating above 1) among the answers
 * of the last 30 study days that count for FSRS and were given to a card in the review state
 * (not in a learning phase). Undone answers do not count. `byDeck` is filled when `deckOfCard`
 * is given.
 */
export function retention(
  logs: readonly ReviewLog[],
  ctx: StatsContext,
  deckOfCard?: (cardId: Id) => Id | undefined,
): { overall: Retention; byDeck: Map<Id, Retention> } {
  const { from, today } = windowOf(ctx, RETENTION_DAYS);
  const { logs: eff, days } = prepareLogs(logs, ctx);
  let answers = 0;
  let remembered = 0;
  const deck = new Map<Id, { a: number; r: number }>();
  for (let i = 0; i < eff.length; i += 1) {
    const l = eff[i]!;
    if (!l.countedForFsrs || l.fsrsBefore.state !== 2) continue;
    const d = days[i]!;
    if (d < from || d > today) continue;
    const ok = l.rating > 1 ? 1 : 0;
    answers += 1;
    remembered += ok;
    const deckId = deckOfCard?.(l.cardId);
    if (deckId !== undefined) {
      const e = deck.get(deckId) ?? { a: 0, r: 0 };
      e.a += 1;
      e.r += ok;
      deck.set(deckId, e);
    }
  }
  return {
    overall: finish(answers, remembered),
    byDeck: new Map([...deck].map(([id, e]) => [id, finish(e.a, e.r)])),
  };
}
