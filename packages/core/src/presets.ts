import { effectiveParentId, effectiveParents } from './tree.js';
import type { Id } from './schema/common.js';
import type { Deck, Preset } from './schema/entities.js';
import {
  DEFAULT_SETTINGS,
  type PartialPresetSettings,
  type PresetSettings,
} from './schema/settings.js';

function defined(partial: PartialPresetSettings | undefined): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (!partial) return out;
  for (const [k, v] of Object.entries(partial)) if (v !== undefined) out[k] = v;
  return out;
}

function livePreset(
  presets: ReadonlyMap<Id, Preset>,
  id: Id | null | undefined,
): Preset | undefined {
  if (id === null || id === undefined) return undefined;
  const p = presets.get(id);
  return p && p.deletedAt === null ? p : undefined;
}

function baseSettings(preset: Preset | undefined): Record<string, unknown> {
  return { ...DEFAULT_SETTINGS, ...defined(preset?.settings) };
}

/** Applies one deck's preset (replaces the base) and overrides (per key) on top of `base`. */
function applyDeck(
  base: Record<string, unknown>,
  deck: Deck,
  presets: ReadonlyMap<Id, Preset>,
): Record<string, unknown> {
  const preset = livePreset(presets, deck.presetId);
  const start = preset ? baseSettings(preset) : base;
  return { ...start, ...defined(deck.overrides) };
}

/** Deep copy of plain data (settings are JSON-like), so results never share arrays with defaults. */
function deepCopy<T>(value: T): T {
  if (Array.isArray(value)) return value.map((v: unknown) => deepCopy(v)) as T;
  if (value !== null && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) out[k] = deepCopy(v);
    return out as T;
  }
  return value;
}

function finish(s: Record<string, unknown>): PresetSettings {
  return deepCopy(s) as PresetSettings;
}

/**
 * Effective settings of a deck (ADR 0005): defaults + default preset, then root to target:
 * a deck's own preset replaces what was inherited, its overrides apply per key.
 * Missing or soft-deleted decks/presets are ignored, never an error.
 */
export function resolveSettings(
  deckId: Id,
  decks: ReadonlyMap<Id, Deck>,
  presets: ReadonlyMap<Id, Preset>,
  defaultPresetId: Id | null,
): PresetSettings {
  const chain: Deck[] = [];
  let cur = decks.get(deckId);
  while (cur) {
    chain.push(cur);
    const parentId = effectiveParentId(cur, decks);
    cur = parentId === null ? undefined : decks.get(parentId);
  }
  let settings = baseSettings(livePreset(presets, defaultPresetId));
  for (const deck of chain.reverse()) settings = applyDeck(settings, deck, presets);
  return finish(settings);
}

/** Settings for every deck in one pass. */
export function resolveAllSettings(
  decks: ReadonlyMap<Id, Deck>,
  presets: ReadonlyMap<Id, Preset>,
  defaultPresetId: Id | null,
): Map<Id, PresetSettings> {
  const parents = effectiveParents(decks);
  const memo = new Map<Id, Record<string, unknown>>();
  const root = baseSettings(livePreset(presets, defaultPresetId));
  const resolve = (id: Id): Record<string, unknown> => {
    const hit = memo.get(id);
    if (hit) return hit;
    const deck = decks.get(id)!;
    const parentId = parents.get(id) ?? null;
    const value = applyDeck(parentId === null ? root : resolve(parentId), deck, presets);
    memo.set(id, value);
    return value;
  };
  const result = new Map<Id, PresetSettings>();
  for (const id of decks.keys()) result.set(id, finish(resolve(id)));
  return result;
}
