import { ANKI_IMPORT_DEVICE_ID, type ReviewLog } from '@kartei/core';
import { describe, expect, it } from 'vitest';
import { CTX, log } from './fixtures.js';
import { levelOf, rewardGain, rewards, type BadgeId, type Rewards } from './rewards.js';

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

describe('levels', () => {
  it('switches exactly at the step and ends on the last level', () => {
    expect(levelOf(0)).toEqual({ level: 1, from: 0, next: 25, progress: 0 });
    expect(levelOf(24).level).toBe(1);
    expect(levelOf(25)).toMatchObject({ level: 2, progress: 0 });
    expect(levelOf(50).progress).toBeCloseTo(0.5);
    expect(levelOf(9999)).toMatchObject({ level: 12, next: null, progress: 1 });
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
