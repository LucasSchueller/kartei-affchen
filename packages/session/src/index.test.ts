import { KarteiError } from '@kartei/core';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  RATING_SCHEMES,
  arrangeCards,
  createRng,
  deriveSeed,
  dispatch,
  isFailure,
  newSeed,
  packageName,
  ratingOptions,
  replay,
  shuffle,
  stepToMs,
  toGrade,
  undo,
  type FailedHandling,
  type Session,
  type SessionConfig,
  type SessionEvent,
} from './index.js';

const id = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const [A, B, C, D, E] = [1, 2, 3, 4, 5].map(id) as [string, string, string, string, string];
const T0 = Date.parse('2026-01-01T10:00:00.000Z');
const at = (sec: number): string => new Date(T0 + sec * 1000).toISOString();

const baseConfig: SessionConfig = {
  selection: 'all',
  order: 'fixed',
  subdeckMode: 'sequential',
  failedHandling: 'endOfRun',
  failedAfterN: 2,
  learningStepsMs: [60_000, 600_000],
  maxRetryRounds: null,
  countsForFsrs: true,
  ratingScheme: 'binary',
  resumeInterrupted: false,
  tiers: ['kern', 'vertiefung'],
};

function mk(cards: string[], config: Partial<SessionConfig> = {}, seed = 7): Session {
  return {
    plan: { cardIds: cards, deckOf: Object.fromEntries(cards.map((c) => [c, id(900)])), seed },
    config: { ...baseConfig, ...config },
    events: [],
  };
}

let logN = 0;
/** Rates the current card; `failed` decides the outcome, `sec` is the clock. */
function rate(s: Session, failed: boolean, sec: number): Session {
  const cur = replay(s).current;
  if (cur === null) throw new Error('no current card');
  return dispatch(s, { type: 'rate', cardId: cur, logId: id(1000 + logN++), failed, at: at(sec) });
}

/** Plays a whole session; `fails` says whether the n-th rating of a card fails. */
function play(s: Session, fails: (card: string, attempt: number) => boolean): string[] {
  return playSession(s, fails).seen;
}

function playSession(
  s: Session,
  fails: (card: string, attempt: number) => boolean,
): { seen: string[]; session: Session } {
  const seen: string[] = [];
  let sec = 0;
  for (let guard = 0; guard < 500; guard++) {
    let st = replay(s);
    if (st.status === 'waiting') {
      s = dispatch(s, { type: 'tick', at: st.nextDueAt as string });
      st = replay(s);
    }
    if (st.status !== 'active') break;
    const card = st.current as string;
    seen.push(card);
    s = rate(s, fails(card, (st.attempts[card] ?? 0) + 1), (sec += 1));
  }
  return { seen, session: s };
}

describe('@kartei/session', () => {
  it('exposes its package name', () => {
    expect(packageName).toBe('@kartei/session');
  });
});

describe('rating schemes (ADR 0008 section 6)', () => {
  it('maps values to grades', () => {
    const grades = (s: string): number[] => ratingOptions(s).map((o) => o.grade);
    expect(grades('binary')).toEqual([1, 3]);
    expect(grades('four')).toEqual([1, 2, 3, 4]);
    expect(grades('confidence5')).toEqual([1, 1, 2, 3, 4]);
    expect(Object.keys(RATING_SCHEMES)).toHaveLength(3);
  });
  it('falls back to four, rejects unknown values', () => {
    expect(ratingOptions('future')).toBe(RATING_SCHEMES.four);
    expect(toGrade('binary', 2)).toBe(3);
    expect(() => toGrade('binary', 3)).toThrow(RangeError);
    expect(isFailure(1)).toBe(true);
    expect(isFailure(2)).toBe(false);
  });
});

describe('rng', () => {
  it('is deterministic per seed and shuffles differ across seeds', () => {
    const items = Array.from({ length: 20 }, (_, i) => i);
    expect(shuffle(items, createRng(1))).toEqual(shuffle(items, createRng(1)));
    expect(shuffle(items, createRng(1))).not.toEqual(shuffle(items, createRng(2)));
    expect(shuffle(items, createRng(1)).sort((a, b) => a - b)).toEqual(items);
    expect(deriveSeed(1, 1)).not.toBe(deriveSeed(1, 2));
    expect(newSeed(() => 0.5)).toBe(2147483648);
  });
  it('stepToMs parses units', () => {
    expect(stepToMs('10m')).toBe(600_000);
    expect(stepToMs('30s')).toBe(30_000);
    expect(stepToMs('1d')).toBe(86_400_000);
    expect(() => stepToMs('abc')).toThrow(RangeError);
    expect(() => stepToMs('0m')).toThrow(RangeError);
  });
});

describe('scenario 1: endOfRun with fixed order', () => {
  const fails = (bad: string[]) => (c: string, n: number) => bad.includes(c) && n === 1;
  it('repeats B and D, then stops', () => {
    expect(play(mk([A, B, C, D, E]), fails([B, D]))).toEqual([A, B, C, D, E, B, D]);
  });
  it('D failing again gets another round; a new plan starts at A again', () => {
    const s = mk([A, B, C, D, E]);
    expect(play(s, (c, n) => (c === B && n === 1) || (c === D && n <= 2))).toEqual([
      A,
      B,
      C,
      D,
      E,
      B,
      D,
      D,
    ]);
    expect(play(mk([A, B, C, D, E]), () => false)).toEqual([A, B, C, D, E]);
  });
  it('maxRetryRounds 2 ends after the second failure round, D stays in failedEver', () => {
    const s = mk([A, B, C, D, E], { maxRetryRounds: 2 });
    let st = s;
    const seen: string[] = [];
    for (;;) {
      const r = replay(st);
      if (r.status !== 'active') break;
      seen.push(r.current as string);
      st = rate(st, r.current === D || (r.current === B && r.round === 0), seen.length);
    }
    expect(seen).toEqual([A, B, C, D, E, B, D, D]);
    const fin = replay(st);
    expect(fin.status).toBe('finished');
    expect(fin.round).toBe(2);
    expect(fin.failedEver).toEqual([B, D]);
  });
  it('maxRetryRounds 0 means no repetition, null means unlimited', () => {
    expect(play(mk([A, B], { maxRetryRounds: 0 }), () => true)).toEqual([A, B]);
    expect(play(mk([A, B], { maxRetryRounds: null }), (_, n) => n < 6)).toHaveLength(12);
  });
  it('random order reshuffles retry rounds deterministically', () => {
    const cards = Array.from({ length: 12 }, (_, i) => id(i + 1));
    const run = (): string[] => play(mk(cards, { order: 'random' }, 99), (_, n) => n === 1);
    const first = run();
    expect(first).toEqual(run());
    expect(first.slice(12).sort()).toEqual([...cards].sort());
  });
});

describe('scenario 2: afterNCards, learningSteps, none', () => {
  it('afterNCards inserts N places later, or at the end', () => {
    const s = mk([A, B, C, D], { failedHandling: 'afterNCards', failedAfterN: 2 });
    expect(play(s, (c, n) => c === A && n === 1)).toEqual([A, B, C, A, D]);
    const s2 = mk([A, B], { failedHandling: 'afterNCards', failedAfterN: 5 });
    expect(play(s2, (c, n) => c === A && n === 1)).toEqual([A, B, A]);
  });
  it('afterNCards honours maxRetryRounds per card', () => {
    const s = mk([A, B], { failedHandling: 'afterNCards', failedAfterN: 1, maxRetryRounds: 2 });
    expect(play(s, (c) => c === A)).toEqual([A, B, A, A]);
  });
  it('learningSteps waits, ignores early ticks, follows two steps', () => {
    let s = mk([A], { failedHandling: 'learningSteps' });
    s = rate(s, true, 0);
    let st = replay(s);
    expect(st.status).toBe('waiting');
    expect(st.nextDueAt).toBe(at(60));
    expect(st.waiting).toEqual([{ cardId: A, dueAt: at(60), step: 0 }]);
    s = dispatch(s, { type: 'tick', at: at(59) });
    expect(replay(s)).toEqual(st);
    s = dispatch(s, { type: 'tick', at: at(60) });
    st = replay(s);
    expect(st.current).toBe(A);
    expect(st.currentMode).toBe('retryRound');
    s = rate(s, false, 61);
    st = replay(s);
    expect(st.status).toBe('waiting');
    expect(st.waiting[0]).toEqual({ cardId: A, dueAt: at(61 + 600), step: 1 });
    s = dispatch(s, { type: 'tick', at: at(700) });
    s = rate(s, false, 701);
    expect(replay(s).status).toBe('finished');
  });
  it('a failure in a learning step restarts at step 0', () => {
    let s = mk([A], { failedHandling: 'learningSteps' });
    s = rate(s, true, 0);
    s = dispatch(s, { type: 'tick', at: at(60) });
    s = rate(s, true, 61);
    expect(replay(s).waiting[0]).toEqual({ cardId: A, dueAt: at(121), step: 0 });
  });
  it('correct first answers never wait; released cards slot in behind the current card', () => {
    let s = mk([A, B, C], { failedHandling: 'learningSteps', learningStepsMs: [1000] });
    s = rate(s, true, 0);
    s = rate(s, false, 1); // B correct at +1s releases A behind C
    expect(replay(s).queue).toEqual([C, A]);
  });
  it('none: failures are not repeated but kept in failedEver', () => {
    const s = mk([A, B], { failedHandling: 'none' });
    expect(play(s, () => true)).toEqual([A, B]);
  });
  it('empty learning steps behave like none', () => {
    expect(
      play(mk([A], { failedHandling: 'learningSteps', learningStepsMs: [] }), () => true),
    ).toEqual([A]);
  });
});

describe('all failure strategies combined with max rounds', () => {
  const handlings: FailedHandling[] = ['endOfRun', 'afterNCards', 'learningSteps', 'none'];
  it('always terminates, covers every card, never repeats beyond the cap', () => {
    fc.assert(
      fc.property(
        fc.constantFrom(...handlings),
        fc.constantFrom(null, 0, 1, 2, 3),
        fc.constantFrom<'fixed' | 'random'>('fixed', 'random'),
        fc.integer({ min: 1, max: 8 }),
        fc.integer({ min: 1, max: 4 }),
        fc.array(fc.boolean(), { minLength: 1, maxLength: 40 }),
        (failedHandling, maxRetryRounds, order, size, n, outcomes) => {
          const cards = Array.from({ length: size }, (_, i) => id(i + 1));
          const s = mk(cards, { failedHandling, maxRetryRounds, order, failedAfterN: n });
          let i = 0;
          // finite failures, then all correct
          const { seen, session } = playSession(s, () => outcomes[i++] ?? false);
          expect(replay(session).status).toBe('finished');
          expect(new Set(seen)).toEqual(new Set(cards));
          if (maxRetryRounds !== null && failedHandling !== 'endOfRun') {
            for (const c of cards) {
              expect(seen.filter((x) => x === c).length).toBeLessThanOrEqual(1 + maxRetryRounds);
            }
          }
          if (maxRetryRounds === 0 || failedHandling === 'none') expect(seen).toHaveLength(size);
        },
      ),
    );
  });
  it.each([
    ['afterNCards', { failedAfterN: 0 }],
    ['endOfRun', {}],
  ] as const)('endless failures with %s stay active and can be ended', (failedHandling, extra) => {
    let s = mk([A, B], { failedHandling, maxRetryRounds: null, ...extra });
    for (let i = 0; i < 200; i++) s = rate(s, true, i);
    expect(replay(s).status).toBe('active');
    expect(replay(s).current).not.toBeNull();
    s = dispatch(s, { type: 'end', at: at(1000) });
    expect(replay(s).status).toBe('finished');
    expect(replay(s).current).toBeNull();
  });
  it('endless failures with learningSteps keep waiting; end finishes from waiting', () => {
    let s = mk([A], { failedHandling: 'learningSteps', maxRetryRounds: null });
    for (let i = 0; i < 200; i++) {
      s = rate(s, true, i * 1000);
      s = dispatch(s, { type: 'tick', at: replay(s).nextDueAt as string });
    }
    s = rate(s, true, 300_000);
    expect(replay(s).status).toBe('waiting');
    s = dispatch(s, { type: 'end', at: at(300_001) });
    const st = replay(s);
    expect(st.status).toBe('finished');
    expect(st.current).toBeNull();
  });
  it('without failures every strategy shows each card exactly once', () => {
    for (const failedHandling of handlings) {
      expect(play(mk([A, B, C], { failedHandling }), () => false)).toEqual([A, B, C]);
    }
  });
});

describe('determinism', () => {
  const eventArb = fc.array(
    fc.record({
      failed: fc.boolean(),
      sec: fc.integer({ min: 0, max: 900 }),
      kind: fc.integer({ min: 0, max: 9 }),
    }),
    { maxLength: 40 },
  );
  it('same seed and events give the same state, independent of how it was built', () => {
    fc.assert(
      fc.property(
        fc.constantFrom(...(['endOfRun', 'afterNCards', 'learningSteps', 'none'] as const)),
        fc.constantFrom<'fixed' | 'random'>('fixed', 'random'),
        fc.integer({ min: 0, max: 2 ** 32 - 1 }),
        eventArb,
        (failedHandling, order, seed, steps) => {
          const cards = [A, B, C, D, E];
          let s = mk(cards, { failedHandling, order, maxRetryRounds: 3 }, seed);
          let sec = 0;
          for (const st of steps) {
            sec += st.sec;
            const cur = replay(s).current;
            const e: SessionEvent =
              st.kind === 0
                ? { type: 'tick', at: at(sec) }
                : st.kind === 1
                  ? { type: 'remove', cardIds: [cards[st.sec % 5] as string], at: at(sec) }
                  : cur === null
                    ? { type: 'tick', at: at(sec) }
                    : {
                        type: 'rate',
                        cardId: cur,
                        logId: id(5000 + sec),
                        failed: st.failed,
                        at: at(sec),
                      };
            s = dispatch(s, e);
          }
          const copy: Session = JSON.parse(JSON.stringify(s)) as Session;
          expect(replay(copy)).toEqual(replay(s));
          expect(replay(s)).toEqual(replay(s));
        },
      ),
    );
  });
});

describe('remove', () => {
  it('drops cards from queue, retry and waiting', () => {
    let s = mk([A, B, C, D], { failedHandling: 'endOfRun' });
    s = rate(s, true, 1); // A -> retry
    s = dispatch(s, { type: 'remove', cardIds: [A, C], at: at(2) });
    let st = replay(s);
    expect(st.queue).toEqual([B, D]);
    expect(st.retry).toEqual([]);
    expect(st.progress).toEqual({ done: 0, total: 2 });
    expect([...st.removed].sort()).toEqual([A, C]);

    s = mk([A, B], { failedHandling: 'learningSteps' });
    s = rate(s, true, 0);
    s = dispatch(s, { type: 'remove', cardIds: [A], at: at(1) });
    st = replay(s);
    expect(st.waiting).toEqual([]);
    expect(st.current).toBe(B);
  });
  it('removing the current card moves on; removing everything finishes', () => {
    let s = mk([A, B]);
    s = dispatch(s, { type: 'remove', cardIds: [A], at: at(1) });
    expect(replay(s).current).toBe(B);
    s = dispatch(s, { type: 'remove', cardIds: [B], at: at(2) });
    expect(replay(s).status).toBe('finished');
  });
});

describe('dispatch, modes, end', () => {
  it('rejects rating a card that is not current', () => {
    const s = mk([A, B]);
    expect(() =>
      dispatch(s, { type: 'rate', cardId: B, logId: id(1), failed: false, at: at(0) }),
    ).toThrow(KarteiError);
  });
  it('currentMode follows selection and attempts', () => {
    expect(replay(mk([A], { selection: 'due' })).currentMode).toBe('scheduled');
    expect(replay(mk([A], { selection: 'mistakes' })).currentMode).toBe('offSchedule');
    let s = mk([A, B], { selection: 'due', failedHandling: 'afterNCards', failedAfterN: 0 });
    s = rate(s, true, 1);
    expect(replay(s).current).toBe(A);
    expect(replay(s).currentMode).toBe('retryRound');
    s = mk([A, B], { selection: 'due' });
    s = rate(s, true, 1);
    s = rate(s, false, 2);
    expect(replay(s).currentMode).toBe('retryRound');
    expect(replay(s).round).toBe(1);
  });
  it('end finishes the session and ignores later events', () => {
    let s = mk([A, B]);
    s = dispatch(s, { type: 'end', at: at(1) });
    const st = replay(s);
    expect(st.status).toBe('finished');
    expect(st.current).toBeNull();
    expect(() => rate(s, false, 2)).toThrow();
  });
  it('tracks progress and rated count', () => {
    let s = mk([A, B, C]);
    s = rate(s, true, 1);
    s = rate(s, false, 2);
    expect(replay(s).progress).toEqual({ done: 2, total: 3 });
    expect(replay(s).rated).toBe(2);
  });
});

describe('undo', () => {
  it('returns null without a rating', () => {
    expect(undo(mk([A]))).toBeNull();
    expect(undo(dispatch(mk([A]), { type: 'tick', at: at(1) }))).toBeNull();
  });
  it('undoes repeatedly back to the start, for every strategy', () => {
    for (const failedHandling of ['endOfRun', 'afterNCards', 'learningSteps', 'none'] as const) {
      const start = mk([A, B, C, D, E], { failedHandling, failedAfterN: 1 });
      const states: ReturnType<typeof replay>[] = [];
      let s = start;
      for (const failed of [true, false, true, false]) {
        const st = replay(s);
        states.push(st);
        if (st.status === 'waiting') s = dispatch(s, { type: 'tick', at: st.nextDueAt as string });
        s = rate(s, failed, states.length * 1000);
      }
      for (let i = states.length - 1; i >= 0; i--) {
        const r = undo(s);
        expect(r).not.toBeNull();
        s = (r as NonNullable<typeof r>).session;
        expect(replay(s)).toEqual(states[i]);
      }
      expect(undo(s)).toBeNull();
    }
  });
  it('after an explicit end, undo drops the end and the card is current again', () => {
    let s = mk([A, B]);
    s = rate(s, false, 1);
    s = rate(s, false, 2);
    s = dispatch(s, { type: 'end', at: at(3) });
    expect(replay(s).status).toBe('finished');
    const r = undo(s);
    expect(r?.session.events.map((e) => e.type)).toEqual(['rate']);
    expect(replay(r?.session as Session).current).toBe(B);
  });
  it('reports the target, drops later ticks, keeps remove', () => {
    let s = mk([A, B], { failedHandling: 'learningSteps' });
    s = rate(s, true, 0);
    const logA = (s.events[0] as { logId: string }).logId;
    s = dispatch(s, { type: 'tick', at: at(5) });
    s = dispatch(s, { type: 'remove', cardIds: [B], at: at(6) });
    const r = undo(s);
    expect(r?.target).toEqual({ cardId: A, logId: logA });
    expect(r?.session.events.map((e) => e.type)).toEqual(['remove']);
    expect(replay(r?.session as Session).current).toBe(A);
  });
});

describe('arrangeCards (order x subdeckMode)', () => {
  const groups = [
    { deckId: id(901), cardIds: [id(1), id(2), id(3)] },
    { deckId: id(902), cardIds: [id(4), id(5)] },
    { deckId: id(903), cardIds: [id(6)] },
  ];
  const [c1, c2, c3, c4, c5, c6] = [1, 2, 3, 4, 5, 6].map(id) as [
    string,
    string,
    string,
    string,
    string,
    string,
  ];
  it('fixed sequential / mixed', () => {
    expect(arrangeCards(groups, 'fixed', 'sequential', 1)).toEqual([c1, c2, c3, c4, c5, c6]);
    expect(arrangeCards(groups, 'fixed', 'mixed', 1)).toEqual([c1, c4, c6, c2, c5, c3]);
  });
  it('interleaved is fixed + mixed in both modes; due keeps planner order', () => {
    expect(arrangeCards(groups, 'interleaved', 'sequential', 1)).toEqual([c1, c4, c6, c2, c5, c3]);
    expect(arrangeCards(groups, 'interleaved', 'mixed', 1)).toEqual([c1, c4, c6, c2, c5, c3]);
    expect(arrangeCards(groups, 'due', 'sequential', 1)).toEqual([c1, c2, c3, c4, c5, c6]);
    const dueKey = { [c5]: 0, [c1]: 1, [c6]: 1, [c3]: 2 };
    expect(arrangeCards(groups, 'due', 'mixed', 1, dueKey)).toEqual([c5, c1, c6, c3, c2, c4]);
    expect(arrangeCards(groups, 'due', 'mixed', 1)).toEqual([c1, c2, c3, c4, c5, c6]);
  });
  it('random sequential keeps groups contiguous, random mixed mixes across', () => {
    const seq = arrangeCards(groups, 'random', 'sequential', 5);
    expect(new Set(seq.slice(0, 3))).toEqual(new Set([c1, c2, c3]));
    expect(new Set(seq.slice(3, 5))).toEqual(new Set([c4, c5]));
    expect(seq[5]).toBe(c6);
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 2 ** 32 - 1 }), (seed) => {
        const mixed = arrangeCards(groups, 'random', 'mixed', seed);
        expect([...mixed].sort()).toEqual([c1, c2, c3, c4, c5, c6]);
        expect(mixed).toEqual(arrangeCards(groups, 'random', 'mixed', seed));
      }),
    );
    expect(arrangeCards(groups, 'random', 'mixed', 1)).not.toEqual(
      arrangeCards(groups, 'random', 'mixed', 2),
    );
  });
  it('handles empty input', () => {
    expect(arrangeCards([], 'fixed', 'mixed', 1)).toEqual([]);
  });
});

describe('ADR 0013: learning steps in the session', () => {
  const MIN = 60;
  const ahead = { learnAheadMs: 20 * 60_000 };
  /** Rates the current card with an FSRS step that ends `afterSec` seconds after `sec`. */
  function rateStep(s: Session, failed: boolean, sec: number, afterSec: number): Session {
    const cur = replay(s).current as string;
    return dispatch(s, {
      type: 'rate',
      cardId: cur,
      logId: id(2000 + logN++),
      failed,
      at: at(sec),
      returnAt: at(sec + afterSec),
    });
  }

  it('endOfRun: a passed card with a short step comes back in the next round, not as a failure', () => {
    let s = mk([A, B, C], { selection: 'due', ...ahead });
    s = rateStep(s, false, 1, 10 * MIN);
    s = rate(s, true, 2);
    s = rate(s, false, 3);
    const st = replay(s);
    expect(st.round).toBe(1);
    expect(st.queue).toEqual([B, A]);
    expect(st.pendingSteps).toEqual([A]);
    expect(st.failedEver).toEqual([B]);
    expect(st.status).toBe('active');
  });

  it('a step inside learnAhead is shown at once, one outside makes the session wait', () => {
    let s = mk([A], { selection: 'due', ...ahead });
    s = rateStep(s, false, 1, 10 * MIN);
    expect(replay(s)).toMatchObject({ status: 'active', current: A, round: 1 });
    let far = mk([A], { selection: 'due', ...ahead });
    far = rateStep(far, false, 1, 60 * MIN);
    const st = replay(far);
    expect(st.status).toBe('waiting');
    expect(st.nextDueAt).toBe(at(1 + 40 * MIN));
    expect(replay(dispatch(far, { type: 'tick', at: at(1 + 40 * MIN) })).current).toBe(A);
  });

  it('pull shows the earliest waiting card now and undo drops it like a tick', () => {
    let s = mk([A, B], { selection: 'due', ...ahead });
    s = rateStep(s, false, 1, 60 * MIN);
    s = rateStep(s, false, 2, 90 * MIN);
    expect(replay(s).status).toBe('waiting');
    const pulled = dispatch(s, { type: 'pull', at: at(3) });
    expect(replay(pulled).current).toBe(A);
    const back = undo(pulled);
    expect(back?.session.events.some((e) => e.type === 'pull')).toBe(false);
    expect(back?.target.cardId).toBe(B);
  });

  it('afterNCards puts the card after N cards, or waits when it is not inside the window', () => {
    let s = mk([A, B, C, D], { selection: 'due', failedHandling: 'afterNCards', ...ahead });
    s = rateStep(s, false, 1, 10 * MIN);
    expect(replay(s).queue).toEqual([B, C, A, D]);
    let later = mk([A, B], { selection: 'due', failedHandling: 'afterNCards', ...ahead });
    later = rateStep(later, false, 1, 60 * MIN);
    const st = replay(later);
    expect(st.queue).toEqual([B]);
    expect(st.waiting).toHaveLength(1);
  });

  it('learningSteps and none wait for the FSRS time, session steps do not apply', () => {
    for (const failedHandling of ['learningSteps', 'none'] as const) {
      let s = mk([A, B], { selection: 'due', failedHandling, ...ahead });
      s = rateStep(s, true, 1, 30 * MIN);
      let st = replay(s);
      expect(st.waiting).toEqual([{ cardId: A, dueAt: at(1 + 30 * MIN), step: 0 }]);
      // Queue not empty: only the due time releases the card.
      s = dispatch(s, { type: 'tick', at: at(2 + 20 * MIN) });
      expect(replay(s).queue).toEqual([B]);
      // Queue empty: learn ahead shows it 20 minutes early.
      s = rate(s, false, 2 + 20 * MIN + 1);
      st = replay(s);
      expect(st.current).toBe(A);
    }
  });

  it('maxRetryRounds does not count step returners', () => {
    let s = mk([A], { selection: 'due', maxRetryRounds: 0, ...ahead });
    s = rateStep(s, false, 1, 10 * MIN);
    expect(replay(s).current).toBe(A);
    s = rate(s, false, 2);
    expect(replay(s).status).toBe('finished');
  });

  it('a card that is rated again loses its pending step', () => {
    let s = mk([A], { selection: 'due', ...ahead });
    s = rateStep(s, false, 1, 10 * MIN);
    s = rateStep(s, false, 2, 20 * MIN);
    expect(replay(s).pendingSteps).toEqual([A]);
    s = rate(s, false, 3);
    expect(replay(s).pendingSteps).toEqual([]);
  });

  it('endOfRun: failures come before step returners in the next round', () => {
    let s = mk([A, B, C], { selection: 'due', ...ahead });
    s = rateStep(s, false, 1, 10 * MIN);
    s = rateStep(s, true, 2, 1 * MIN);
    s = rateStep(s, false, 3, 10 * MIN);
    expect(replay(s).queue).toEqual([B, A, C]);
  });

  it('maxRetryRounds still limits failures under due, only step returners are exempt', () => {
    let s = mk([A, B], { selection: 'due', maxRetryRounds: 1, ...ahead });
    s = rateStep(s, true, 1, MIN);
    s = rateStep(s, false, 2, 10 * MIN);
    // Round 1: A (failure) and B (step).
    expect(replay(s).queue).toEqual([A, B]);
    s = rateStep(s, true, 3, MIN); // A fails again: max reached, no further round
    s = rateStep(s, false, 4, 10 * MIN); // B is only a step returner: comes back
    const st = replay(s);
    expect(st.round).toBe(2);
    expect(st.queue).toEqual([B]);
    s = rate(s, false, 5);
    expect(replay(s).status).toBe('finished');
  });

  it('afterNCards: maxRetryRounds 0 stops failures but not step returners', () => {
    let s = mk([A, B, C], {
      selection: 'due',
      failedHandling: 'afterNCards',
      maxRetryRounds: 0,
      ...ahead,
    });
    s = rateStep(s, true, 1, MIN);
    expect(replay(s).queue).toEqual([B, C]);
    s = rateStep(s, false, 2, 10 * MIN);
    expect(replay(s).queue).toEqual([C, B]);
  });

  it('configs without learnAheadMs have no learn-ahead window: the card waits for its time', () => {
    let s = mk([A], { selection: 'due' });
    s = rateStep(s, false, 1, 10 * MIN);
    expect(replay(s)).toMatchObject({ status: 'waiting', nextDueAt: at(1 + 10 * MIN) });
  });
});

describe('ADR 0013: dismiss', () => {
  it('removes the card everywhere but keeps it as progress and in failedEver', () => {
    let s = mk([A, B]);
    s = rate(s, true, 1);
    s = rate(s, true, 2);
    s = dispatch(s, { type: 'dismiss', cardId: A, at: at(3) });
    const st = replay(s);
    expect(st.dismissed).toEqual([A]);
    expect(st.failedEver).toEqual([A, B]);
    expect(st.queue).not.toContain(A);
    expect(st.retry).not.toContain(A);
    expect(st.progress).toEqual({ done: 2, total: 2 });
    expect(st.failures[A]).toBe(1);
  });

  it('counts failures per card and survives undo', () => {
    let s = mk([A], { failedHandling: 'afterNCards', failedAfterN: 0 });
    for (let i = 1; i <= 3; i++) s = rate(s, true, i);
    expect(replay(s).failures[A]).toBe(3);
    s = dispatch(s, { type: 'dismiss', cardId: A, at: at(4) });
    expect(replay(s).status).toBe('finished');
    const r = undo(s);
    expect(r?.session.events.some((e) => e.type === 'dismiss')).toBe(true);
    expect(replay(r!.session).failures[A]).toBe(2);
    // The dismissed card is gone, so nothing is left to rate.
    expect(replay(r!.session).status).toBe('finished');
  });

  it('ignores a card that is not in the plan', () => {
    const s = dispatch(mk([A]), { type: 'dismiss', cardId: B, at: at(1) });
    expect(replay(s).dismissed).toEqual([]);
  });
});
