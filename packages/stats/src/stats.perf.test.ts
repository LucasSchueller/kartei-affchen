// Timing tests run in their own serial pass (`test:perf`), never next to the parallel unit run.
import { describe, expect, it } from 'vitest';
import { heatmap, repsPerDay } from './activity.js';
import { forecast, progress, weakestCards, weakestFields } from './cards.js';
import { card, CTX, log } from './fixtures.js';
import { retention } from './retention.js';

describe('statistics performance (ADR 0019 section 8)', () => {
  it('computes every statistic for 100,000 logs and 10,000 cards in under 500 ms', () => {
    const cards = Array.from({ length: 10_000 }, (_, i) =>
      card({
        id: i + 1,
        deckId: 1 + (i % 20),
        schedule: {
          state: 2,
          stability: i % 40,
          due: new Date(Date.parse(CTX.now) + (i % 50) * 86_400_000).toISOString(),
          lapses: i % 7,
        },
        subItems: { x: { failCount: i % 5 } },
      }),
    );
    const t0 = Date.parse(CTX.now);
    const logs = Array.from({ length: 100_000 }, (_, i) =>
      log({
        cardId: (i % 10_000) + 1,
        at: new Date(t0 - ((i * 311) % (365 * 86_400_000))).toISOString(),
        rating: i % 5 === 0 ? 1 : 3,
      }),
    );
    const start = Date.now();
    heatmap(logs, CTX);
    repsPerDay(logs, CTX);
    retention(logs, CTX, () => undefined);
    forecast(cards, CTX);
    progress(cards);
    weakestCards(logs, cards, CTX);
    weakestFields(cards);
    const ms = Date.now() - start;
    expect(ms).toBeLessThan(500);
  });
});
