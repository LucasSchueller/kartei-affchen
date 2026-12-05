import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { v5 as uuidv5 } from 'uuid';
import { resolveAllSettings, resolveSettings } from './presets.js';
import { DEFAULT_SETTINGS, PresetSettingsSchema } from './schema/settings.js';
import type { PartialPresetSettings } from './schema/settings.js';
import type { Deck, Preset } from './schema/entities.js';

const NS = '6ba7b810-9dad-11d1-80b4-00c04fd430c8';
const id = (n: string): string => uuidv5(n, NS);
const T = '2026-01-01T00:00:00.000Z';

function deck(
  name: string,
  parent: string | null,
  extra: { preset?: string | null; overrides?: PartialPresetSettings } = {},
): Deck {
  return {
    id: id(name),
    parentId: parent === null ? null : id(parent),
    archived: false,
    name,
    position: 'a0',
    presetId: extra.preset === undefined || extra.preset === null ? null : id(extra.preset),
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

describe('resolveSettings', () => {
  it('falls back to the defaults', () => {
    const decks = decksMap(deck('a', null));
    expect(resolveSettings(id('a'), decks, new Map(), null)).toEqual(DEFAULT_SETTINGS);
  });

  it('does not hand out the shared default arrays', () => {
    const result = resolveSettings(id('a'), decksMap(deck('a', null)), new Map(), null);
    result.showTier.push('kern');
    expect(DEFAULT_SETTINGS.showTier).toEqual(['kern', 'vertiefung']);
  });

  it('applies the default preset to decks without preset', () => {
    const presets = presetsMap(preset('std', { newPerDay: 7 }));
    const s = resolveSettings(id('a'), decksMap(deck('a', null)), presets, id('std'));
    expect(s.newPerDay).toBe(7);
    expect(s.reviewLimitPerDay).toBe(DEFAULT_SETTINGS.reviewLimitPerDay);
  });

  it('inherits the parent preset', () => {
    const decks = decksMap(deck('p', null, { preset: 'x' }), deck('c', 'p'), deck('g', 'c'));
    const presets = presetsMap(preset('x', { newPerDay: 3 }), preset('std', { newPerDay: 7 }));
    expect(resolveSettings(id('g'), decks, presets, id('std')).newPerDay).toBe(3);
  });

  it('own preset replaces the parent preset and its overrides', () => {
    const decks = decksMap(
      deck('p', null, { preset: 'x', overrides: { reviewLimitPerDay: 5, newPerDay: 1 } }),
      deck('c', 'p', { preset: 'y' }),
    );
    const presets = presetsMap(
      preset('x', { newPerDay: 3, desiredRetention: 0.8 }),
      preset('y', { desiredRetention: 0.95 }),
    );
    const s = resolveSettings(id('c'), decks, presets, null);
    expect(s.desiredRetention).toBe(0.95);
    expect(s.newPerDay).toBe(DEFAULT_SETTINGS.newPerDay);
    expect(s.reviewLimitPerDay).toBe(DEFAULT_SETTINGS.reviewLimitPerDay);
  });

  it('applies overrides per key and inherits them down', () => {
    const decks = decksMap(
      deck('p', null, { preset: 'x', overrides: { newPerDay: 1 } }),
      deck('c', 'p', { overrides: { reviewLimitPerDay: 9 } }),
    );
    const presets = presetsMap(preset('x', { newPerDay: 3, desiredRetention: 0.8 }));
    const s = resolveSettings(id('c'), decks, presets, null);
    expect(s.newPerDay).toBe(1);
    expect(s.reviewLimitPerDay).toBe(9);
    expect(s.desiredRetention).toBe(0.8);
  });

  it('replaces arrays and timer as a whole', () => {
    const decks = decksMap(
      deck('p', null, { overrides: { showTier: ['kern'] } }),
      deck('c', 'p', { overrides: { timer: { pomodoroWork: 25, pomodoroBreak: 5 } } }),
    );
    const s = resolveSettings(id('c'), decks, new Map(), null);
    expect(s.showTier).toEqual(['kern']);
    expect(s.timer).toEqual({ pomodoroWork: 25, pomodoroBreak: 5 });
  });

  it('ignores missing and soft-deleted presets and falls back to the parent', () => {
    const decks = decksMap(
      deck('p', null, { preset: 'x' }),
      deck('c', 'p', { preset: 'gone' }),
      deck('d', 'p', { preset: 'dead' }),
    );
    const presets = presetsMap(
      preset('x', { newPerDay: 3 }),
      preset('dead', { newPerDay: 99 }, true),
    );
    expect(resolveSettings(id('c'), decks, presets, null).newPerDay).toBe(3);
    expect(resolveSettings(id('d'), decks, presets, null).newPerDay).toBe(3);
    expect(resolveSettings(id('c'), decks, presets, id('missingDefault')).newPerDay).toBe(3);
  });

  it('returns defaults for unknown decks', () => {
    expect(resolveSettings(id('nope'), new Map(), new Map(), null)).toEqual(DEFAULT_SETTINGS);
  });

  it('terminates on cycles, treating members as roots', () => {
    const decks = decksMap(
      deck('a', 'b', { overrides: { newPerDay: 1 } }),
      deck('b', 'a', { overrides: { newPerDay: 2 } }),
      deck('c', 'a'),
    );
    expect(resolveSettings(id('a'), decks, new Map(), null).newPerDay).toBe(1);
    expect(resolveSettings(id('b'), decks, new Map(), null).newPerDay).toBe(2);
    expect(resolveSettings(id('c'), decks, new Map(), null).newPerDay).toBe(1);
  });
});

describe('resolveAllSettings', () => {
  it('equals resolveSettings for every deck', () => {
    const decks = decksMap(
      deck('p', null, { preset: 'x', overrides: { newPerDay: 1 } }),
      deck('c', 'p', { overrides: { reviewLimitPerDay: 9 } }),
      deck('g', 'c', { preset: 'y' }),
      deck('o', 'missing'),
      deck('a', 'b'),
      deck('b', 'a'),
    );
    const presets = presetsMap(
      preset('x', { newPerDay: 3 }),
      preset('y', { desiredRetention: 0.95 }),
      preset('std', { buryRelated: true }),
    );
    const all = resolveAllSettings(decks, presets, id('std'));
    expect(all.size).toBe(decks.size);
    for (const d of decks.keys()) {
      expect(all.get(d)).toEqual(resolveSettings(d, decks, presets, id('std')));
    }
  });
});

describe('properties', () => {
  const partialArb: fc.Arbitrary<PartialPresetSettings> = fc.record(
    {
      selection: fc.constantFrom('due', 'all', 'mistakes', 'filter'),
      order: fc.constantFrom('fixed', 'random', 'interleaved', 'due'),
      desiredRetention: fc.double({ min: 0.7, max: 0.97, noNaN: true }),
      newPerDay: fc.nat(1000),
      reviewLimitPerDay: fc.nat(1000),
      showTier: fc.subarray(['kern', 'vertiefung'] as const),
      timer: fc.option(
        fc.record({
          pomodoroWork: fc.integer({ min: 1, max: 90 }),
          pomodoroBreak: fc.integer({ min: 1, max: 30 }),
        }),
        { nil: null },
      ),
      learningSteps: fc.array(fc.constantFrom('1m', '10m', '1h')),
    },
    { requiredKeys: [] },
  );

  it('always yields complete, valid PresetSettings', () => {
    const names = ['d0', 'd1', 'd2', 'd3', 'd4', 'd5'];
    const presetNames = ['p0', 'p1', 'p2'];
    fc.assert(
      fc.property(
        fc.array(
          fc.record({
            parent: fc.option(fc.constantFrom(...names, 'missing'), { nil: null }),
            preset: fc.option(fc.constantFrom(...presetNames, 'missing'), { nil: null }),
            overrides: fc.option(partialArb, { nil: undefined }),
          }),
          { minLength: 6, maxLength: 6 },
        ),
        fc.array(partialArb, { minLength: 3, maxLength: 3 }),
        fc.option(fc.constantFrom(...presetNames), { nil: null }),
        (deckSpecs, presetSpecs, def) => {
          const decks = decksMap(
            ...deckSpecs.map((s, i) =>
              deck(names[i]!, s.parent, {
                preset: s.preset,
                ...(s.overrides ? { overrides: s.overrides } : {}),
              }),
            ),
          );
          const presets = presetsMap(...presetSpecs.map((s, i) => preset(presetNames[i]!, s)));
          const all = resolveAllSettings(decks, presets, def === null ? null : id(def));
          for (const d of decks.keys()) {
            const s = resolveSettings(d, decks, presets, def === null ? null : id(def));
            expect(PresetSettingsSchema.safeParse(s).success).toBe(true);
            expect(all.get(d)).toEqual(s);
          }
        },
      ),
      { numRuns: 200 },
    );
  });
});
