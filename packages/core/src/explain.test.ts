import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { v5 as uuidv5 } from 'uuid';
import { explainSettings, resolveSettings } from './presets.js';
import type { PartialPresetSettings } from './schema/settings.js';
import type { Deck, Preset } from './schema/entities.js';

const NS = '6ba7b810-9dad-11d1-80b4-00c04fd430c8';
const id = (n: string): string => uuidv5(n, NS);
const T = '2026-01-01T00:00:00.000Z';

function deck(
  name: string,
  parent: string | null,
  extra: { preset?: string; overrides?: PartialPresetSettings } = {},
): Deck {
  return {
    id: id(name),
    parentId: parent === null ? null : id(parent),
    archived: false,
    name,
    position: 'a0',
    presetId: extra.preset === undefined ? null : id(extra.preset),
    ...(extra.overrides ? { overrides: extra.overrides } : {}),
    createdAt: T,
    updatedAt: T,
    deletedAt: null,
  };
}

function preset(name: string, settings: PartialPresetSettings, deleted = false): Preset {
  return {
    id: id(name),
    name,
    settings,
    createdAt: T,
    updatedAt: T,
    deletedAt: deleted ? T : null,
  };
}

const decksMap = (...d: Deck[]) => new Map(d.map((x) => [x.id, x]));
const presetsMap = (...p: Preset[]) => new Map(p.map((x) => [x.id, x]));

describe('explainSettings', () => {
  it('reports defaults', () => {
    const e = explainSettings(id('a'), decksMap(deck('a', null)), new Map(), null);
    expect(e.newPerDay.source).toEqual({ kind: 'default' });
  });

  it('reports the default preset', () => {
    const presets = presetsMap(preset('std', { newPerDay: 7 }));
    const e = explainSettings(id('a'), decksMap(deck('a', null)), presets, id('std'));
    expect(e.newPerDay).toEqual({
      value: 7,
      source: { kind: 'preset', presetId: id('std'), viaDeckId: null },
    });
    expect(e.reviewLimitPerDay.source).toEqual({ kind: 'default' });
  });

  it('reports an inherited preset with the deck it came through', () => {
    const presets = presetsMap(preset('p', { newPerDay: 3 }));
    const decks = decksMap(deck('a', null, { preset: 'p' }), deck('b', 'a'));
    const e = explainSettings(id('b'), decks, presets, null);
    expect(e.newPerDay.source).toEqual({ kind: 'preset', presetId: id('p'), viaDeckId: id('a') });
  });

  it('reports the own preset without via deck', () => {
    const presets = presetsMap(preset('p', { newPerDay: 3 }));
    const e = explainSettings(id('a'), decksMap(deck('a', null, { preset: 'p' })), presets, null);
    expect(e.newPerDay.source).toEqual({ kind: 'preset', presetId: id('p'), viaDeckId: null });
  });

  it('reports overrides on the parent and on the deck itself', () => {
    const decks = decksMap(
      deck('a', null, { overrides: { newPerDay: 1, reviewLimitPerDay: 9 } }),
      deck('b', 'a', { overrides: { newPerDay: 2 } }),
    );
    const e = explainSettings(id('b'), decks, new Map(), null);
    expect(e.newPerDay).toEqual({ value: 2, source: { kind: 'override', deckId: id('b') } });
    expect(e.reviewLimitPerDay).toEqual({
      value: 9,
      source: { kind: 'override', deckId: id('a') },
    });
  });

  it('a child preset replaces inherited overrides', () => {
    const presets = presetsMap(preset('p', {}));
    const decks = decksMap(
      deck('a', null, { overrides: { newPerDay: 1 } }),
      deck('b', 'a', { preset: 'p' }),
    );
    const e = explainSettings(id('b'), decks, presets, null);
    expect(e.newPerDay.source).toEqual({ kind: 'default' });
  });

  it('ignores a deleted preset', () => {
    const presets = presetsMap(preset('p', { newPerDay: 3 }, true));
    const e = explainSettings(id('a'), decksMap(deck('a', null, { preset: 'p' })), presets, null);
    expect(e.newPerDay.source).toEqual({ kind: 'default' });
  });

  it('values always equal resolveSettings', () => {
    const arbSettings = fc.record(
      {
        newPerDay: fc.integer({ min: 0, max: 50 }),
        reviewLimitPerDay: fc.integer({ min: 0, max: 50 }),
      },
      { requiredKeys: [] },
    );
    fc.assert(
      fc.property(
        arbSettings,
        arbSettings,
        arbSettings,
        fc.boolean(),
        fc.boolean(),
        fc.boolean(),
        (pa, ob, dflt, usePa, useDefault, delPa) => {
          const presets = presetsMap(preset('pa', pa, delPa), preset('std', dflt));
          const decks = decksMap(
            deck('a', null, usePa ? { preset: 'pa' } : {}),
            deck('b', 'a', { overrides: ob }),
          );
          const dp = useDefault ? id('std') : null;
          const e = explainSettings(id('b'), decks, presets, dp);
          const r = resolveSettings(id('b'), decks, presets, dp) as Record<string, unknown>;
          for (const k of Object.keys(r)) {
            expect((e as Record<string, { value: unknown }>)[k]!.value).toEqual(r[k]);
          }
          expect(Object.keys(e).sort()).toEqual(Object.keys(r).sort());
        },
      ),
    );
  });
});
