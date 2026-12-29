import { ANKI_IMPORT_DEVICE_ID, type ReviewLog } from '@kartei/core';
import { describe, expect, it } from 'vitest';
import { CTX, log } from './fixtures.js';
import {
  LEVEL_STEPS,
  levelOf,
  MAX_LEVEL,
  rewardGain,
  rewards,
  type BadgeId,
  type Rewards,
} from './rewards.js';

const badge = (r: Rewards, id: BadgeId) => r.badges.find((b) => b.id === id)!;
const known = (n: number, day: string): ReviewLog[] =>
  Array.from({ length: n }, (_, i) =>
    log({ cardId: i + 1, at: `${day}T10:${String(i).padStart(2, '0')}:00.000Z` }),
  );

describe('rewards', () => {
  it('gives one banana per known answer and none for a miss', () => {
    const r = rewards(
      [
        log({ at: '2026-03-09T10:00:00.000Z' }),
        log({ at: '2026-03-10T10:00:00.000Z', rating: 1 }),
        log({ at: '2026-03-10T10:01:00.000Z', rating: 2 }),
      ],
      CTX,
    );
    expect(r).toMatchObject({ bananas: 2, bananasToday: 1 });
  });

  it('takes back the banana of an undone answer', () => {
    const r = rewards(
      [
        log({ id: 1, at: '2026-03-10T10:00:00.000Z' }),
        log({ id: 2, at: '2026-03-10T10:00:05.000Z', kind: 'undo', undoes: 1 }),
      ],
      CTX,
    );
    expect(r.bananas).toBe(0);
    expect(badge(r, 'answers').count).toBe(0);
  });

  it('leaves out history imported from Anki', () => {
    const imported = known(30, '2026-03-01').map((l) => ({
      ...l,
      deviceId: ANKI_IMPORT_DEVICE_ID,
    }));
    const r = rewards([...imported, ...known(1, '2026-03-10')], CTX);
    expect(r.bananas).toBe(1);
    expect(r.level.level).toBe(1);
    // The gap to the import is no comeback either.
    expect(badge(r, 'comeback').count).toBe(0);
  });

  it('counts study days in total, so a pause costs nothing, and greets the return', () => {
    const r = rewards(
      ['2026-02-01', '2026-02-02', '2026-03-10'].flatMap((day) => known(1, day)),
      CTX,
    );
    expect(badge(r, 'days')).toMatchObject({ count: 3, stars: 1, next: 7 });
    expect(badge(r, 'comeback')).toMatchObject({ count: 1, stars: 1 });
    expect(r.week.map((d) => d.active)).toEqual([false, false, false, false, false, false, true]);
  });

  it('does not join runs of two days and starts over after a miss', () => {
    const r = rewards(
      [
        ...known(4, '2026-03-08'),
        ...known(3, '2026-03-09'),
        log({ at: '2026-03-09T11:00:00.000Z', rating: 1 }),
        log({ at: '2026-03-09T11:01:00.000Z' }),
      ],
      CTX,
    );
    expect(badge(r, 'run')).toMatchObject({ count: 4, stars: 0, next: 5 });
  });

  it('counts a card once when it was missed and known later', () => {
    const r = rewards(
      [
        log({ cardId: 7, at: '2026-03-10T10:00:00.000Z', rating: 1 }),
        log({ cardId: 7, at: '2026-03-10T10:01:00.000Z' }),
        log({ cardId: 7, at: '2026-03-10T10:02:00.000Z' }),
      ],
      CTX,
    );
    expect(badge(r, 'recovered').count).toBe(1);
  });

  it('keeps a consolidated card when it is forgotten later', () => {
    const at = (l: ReviewLog, stability: number): ReviewLog => ({
      ...l,
      fsrsAfter: { ...l.fsrsAfter, state: 2, stability },
    });
    const r = rewards(
      [
        at(log({ cardId: 1, at: '2026-03-01T10:00:00.000Z' }), 21),
        at(log({ cardId: 1, at: '2026-03-10T10:00:00.000Z', rating: 1 }), 3),
      ],
      CTX,
    );
    expect(badge(r, 'consolidated').count).toBe(1);
  });
});

describe('personal bests', () => {
  const best = (r: Rewards, id: string) => r.records.find((b) => b.id === id)!;
  const before = (l: ReviewLog, lastReview: string): ReviewLog => ({
    ...l,
    fsrsBefore: { ...l.fsrsBefore, lastReview },
  });

  it('finds the longest run, the best day and when they were reached first', () => {
    const r = rewards([...known(4, '2026-03-08'), ...known(4, '2026-03-09')], CTX);
    expect(best(r, 'run')).toMatchObject({ value: 4, day: '2026-03-08' });
    expect(best(r, 'day')).toMatchObject({ value: 4, day: '2026-03-08' });
  });

  it('counts misses in a row only once the card is known, each card for itself', () => {
    const miss = (cardId: number, minute: number) =>
      log({ cardId, at: `2026-03-10T10:0${minute}:00.000Z`, rating: 1 });
    const open = [miss(1, 0), miss(2, 1), miss(1, 2), miss(1, 3)];
    expect(best(rewards(open, CTX), 'nut')).toMatchObject({ value: 0, day: null });
    const solved = [...open, log({ cardId: 1, at: '2026-03-10T10:04:00.000Z' })];
    expect(best(rewards(solved, CTX), 'nut').value).toBe(3);
  });

  it('measures full days since the last review and only for known answers', () => {
    const r = rewards(
      [
        before(log({ at: '2026-03-09T10:00:00.000Z', rating: 1 }), '2025-03-09T10:00:00.000Z'),
        before(log({ cardId: 2, at: '2026-03-10T09:00:00.000Z' }), '2026-02-08T10:00:00.000Z'),
      ],
      CTX,
    );
    expect(best(r, 'memory').value).toBe(29);
  });

  it('starts again with practice that did not count for FSRS', () => {
    const last = '2026-01-01T10:00:00.000Z';
    const practice = log({ at: '2026-03-07T10:00:00.000Z', rating: 1, counted: false });
    const r = rewards(
      [before(practice, last), before(log({ at: '2026-03-10T10:00:00.000Z' }), last)],
      CTX,
    );
    expect(best(r, 'memory').value).toBe(3);
  });

  it('cheers beaten bests, but neither first values nor the best day', () => {
    const old = known(10, '2026-03-08');
    const more = [...old, ...known(12, '2026-03-10')];
    expect(rewardGain(rewards([], CTX), rewards(old, CTX)).records).toEqual([]);
    expect(rewardGain(rewards(old, CTX), rewards(more, CTX)).records.map((r) => r.id)).toEqual([
      'run',
    ]);
  });
});

describe('levels', () => {
  it('switches exactly at the step and ends on the last level', () => {
    expect(levelOf(0)).toEqual({ level: 1, from: 0, next: 25, progress: 0 });
    expect(levelOf(24).level).toBe(1);
    expect(levelOf(25)).toMatchObject({ level: 2, progress: 0 });
    expect(levelOf(35).progress).toBeCloseTo(0.4);
    expect(levelOf(LEVEL_STEPS.at(-1)! + 1)).toMatchObject({
      level: MAX_LEVEL,
      next: null,
      progress: 1,
    });
  });

  it('never takes a level away from somebody who had it with the first twelve steps', () => {
    const first = [0, 25, 75, 150, 300, 500, 800, 1200, 1800, 2600, 3600, 5000];
    first.forEach((bananas, i) => expect(levelOf(bananas).level).toBeGreaterThanOrEqual(i + 1));
  });
});

describe('gain of a session', () => {
  it('reports bananas, the new level and only badges with a new star', () => {
    const before = known(24, '2026-03-09');
    const gain = rewardGain(
      rewards(before, CTX),
      rewards([...before, log({ at: '2026-03-10T10:00:00.000Z' })], CTX),
    );
    expect(gain).toMatchObject({ bananas: 1, levelUp: true, badges: [] });
  });
});
