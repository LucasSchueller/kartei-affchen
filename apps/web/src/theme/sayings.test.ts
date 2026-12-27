import { beforeEach, describe, expect, it } from 'vitest';
import { currentGreeting, greetingPool } from '../decks/greeting';
import de from '../i18n/de.json';
import { donePool } from '../study/SessionDone';
import { nextSaying, resetSayings, SAYINGS_STORAGE_KEY } from './sayings';

beforeEach(() => {
  window.localStorage.clear();
  resetSayings();
});

describe('sayings', () => {
  it('brings every one of a pool before any repeats, and never the same twice in a row', () => {
    for (let round = 0; round < 20; round += 1) {
      const seen = Array.from({ length: 6 }, () => nextSaying('a', 6));
      expect([...seen].sort()).toEqual([0, 1, 2, 3, 4, 5]);
      const last = seen.at(-1);
      const next = nextSaying('a', 6);
      expect(next).not.toBe(last);
      for (let i = 0; i < 5; i += 1) nextSaying('a', 6);
    }
  });

  it('goes on where it stopped after the app was closed', () => {
    const first = [nextSaying('a', 4), nextSaying('a', 4)];
    resetSayings();
    const second = [nextSaying('a', 4), nextSaying('a', 4)];
    expect([...first, ...second].sort()).toEqual([0, 1, 2, 3]);
  });

  it('survives broken storage and a pool that got shorter', () => {
    window.localStorage.setItem(SAYINGS_STORAGE_KEY, '{"a":{"next":[9,"x",1],"last":0},"b":null}');
    expect(nextSaying('a', 3)).toBe(1);
    expect(nextSaying('b', 1)).toBe(0);
    window.localStorage.setItem(SAYINGS_STORAGE_KEY, 'nonsense');
    resetSayings();
    expect(nextSaying('a', 1)).toBe(0);
  });

  it('has no text twice in a pool', () => {
    for (const texts of Object.values(de.sayings)) expect(new Set(texts).size).toBe(texts.length);
  });
});

describe('fitting words', () => {
  it('greets by the time of day and keeps the greeting until it changes', () => {
    expect([3, 5, 11, 18, 23].map(greetingPool)).toEqual([
      'greetNight',
      'greetMorning',
      'greetDay',
      'greetEvening',
      'greetNight',
    ]);
    let n = 0;
    const say = () => `text ${++n}`;
    const morning = currentGreeting(8, say);
    expect(currentGreeting(9, say)).toBe(morning);
    expect(currentGreeting(12, say)).not.toBe(morning);
  });

  it('is kind after a hard session', () => {
    expect(donePool(0, 0)).toBe('empty');
    expect(donePool(3, 0)).toBe('doneShort');
    expect(donePool(3, 2)).toBe('doneTough');
    expect(donePool(20, 7)).toBe('doneTough');
    expect(donePool(20, 3)).toBe('doneMixed');
    expect(donePool(20, 0)).toBe('doneClean');
  });
});
