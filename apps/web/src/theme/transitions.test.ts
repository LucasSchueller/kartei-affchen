import { afterEach, describe, expect, it } from 'vitest';
import { areaName, pageTransition, viewTransitionTypes } from './transitions';

describe('page transitions', () => {
  it.each([
    ['/decks', '/planung', 'ka-forward'],
    ['/einstellungen', '/statistik', 'ka-back'],
    ['/pruefungen', '/daten', 'ka-forward'],
    ['/decks', '/decks/1', 'ka-forward'],
    ['/decks/1/notes/new', '/decks/1', 'ka-back'],
    ['/sammlung', '/decks', 'ka-back'],
    ['/einstellungen/aussehen', '/einstellungen', 'ka-back'],
    ['/decks', '/study/1', 'ka-enter'],
    ['/study/1', '/decks', 'ka-leave'],
  ])('%s to %s is %s', (from, to, expected) => {
    expect(pageTransition(from, to)).toBe(expected);
  });
});

describe('area of a page', () => {
  it.each([
    ['/decks/1', 'decks'],
    ['/vorschlaege', 'decks'],
    ['/study/1', 'decks'],
    ['/', 'decks'],
    ['/pruefungen', 'planning'],
    ['/probeklausur/1', 'planning'],
    ['/statistik', 'stats'],
    ['/daten', 'settings'],
    ['/presets/1', 'settings'],
  ])('%s belongs to %s', (path, area) => {
    expect(areaName(path)).toBe(area);
  });
});

describe('when nothing should move', () => {
  afterEach(() => document.documentElement.removeAttribute('data-motion'));
  const change = {
    fromLocation: { pathname: '/decks' },
    toLocation: { pathname: '/planung' },
    pathChanged: true,
  };

  it('skips the first page, changed search values and switched off animations', () => {
    expect(viewTransitionTypes(change)).toEqual(['ka-forward']);
    expect(viewTransitionTypes({ ...change, pathChanged: false })).toBe(false);
    expect(viewTransitionTypes({ toLocation: change.toLocation, pathChanged: true })).toBe(false);
    document.documentElement.setAttribute('data-motion', 'off');
    expect(viewTransitionTypes(change)).toBe(false);
  });
});
