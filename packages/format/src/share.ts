/**
 * What a shared part of the collection needs from outside of it (ADR 0016 section 6, ADR 0019
 * section 9): settings the topmost decks inherit, and the glossary entries their cards show.
 */
import {
  effectiveParentId,
  resolveAllSettings,
  type Deck,
  type GlossaryEntry,
  type Id,
  type Note,
  type Preset,
} from '@kartei/core';
import { buildMatcher, findMatches, resolveRef, type GlossaryMatcher } from '@kartei/glossary';

/**
 * Decks whose parent is not exported get what they inherit written onto themselves: the preset
 * that applies to them (nearest ancestor's, else the user's default preset) and the ancestors'
 * overrides below that preset. The preset stays a preset, so the recipient sees its name and can
 * edit it. Decks inside the export are returned unchanged, they still inherit in the package.
 * `presets` holds live presets only.
 */
export function withInheritedSettings(
  exported: readonly Deck[],
  liveDecks: ReadonlyMap<Id, Deck>,
  presets: ReadonlyMap<Id, Preset>,
  defaultPresetId: Id | null,
): Deck[] {
  const inside = new Set(exported.map((d) => d.id));
  const live = (id: Id | null): id is Id => id !== null && presets.has(id);
  return exported.map((deck) => {
    let parentId = effectiveParentId(deck, liveDecks);
    if (parentId !== null && inside.has(parentId)) return deck;
    let presetId = live(deck.presetId) ? deck.presetId : null;
    let overrides = deck.overrides;
    while (presetId === null && parentId !== null) {
      const parent = liveDecks.get(parentId) as Deck;
      if (parent.overrides !== undefined) {
        const own = Object.entries(overrides ?? {}).filter(([, v]) => v !== undefined);
        overrides = { ...parent.overrides, ...Object.fromEntries(own) };
      }
      if (live(parent.presetId)) presetId = parent.presetId;
      parentId = effectiveParentId(parent, liveDecks);
    }
    if (presetId === null && live(defaultPresetId)) presetId = defaultPresetId;
    return { ...deck, presetId, ...(overrides !== undefined ? { overrides } : {}) };
  });
}

const GLOSSARY_REF = /\[\[g:([^\][|]{1,200})(?:\||\]\])/g;
/** Backslash escapes of Markdown; the reader sees the bare character. */
const ESCAPED = /\\([!-/:-@[-`{-~])/g;

function strings(value: unknown, out: string[]): void {
  if (typeof value === 'string') out.push(value.replace(ESCAPED, '$1'));
  else if (Array.isArray(value)) for (const v of value) strings(v, out);
  else if (value !== null && typeof value === 'object')
    for (const v of Object.values(value)) strings(v, out);
}

interface Scope {
  entries: readonly GlossaryEntry[];
  order: readonly Id[];
  /** Built on first use; decks without auto-linking never need it. */
  matcher?: GlossaryMatcher;
  /** Resolved references, `undefined` for unknown ones. */
  refs: Map<string, Id | undefined>;
}

/**
 * Collects the glossary entries the cards of the exported notes show, by the rules of the study
 * view: `[[g:…]]` references, and terms found in the text if the deck links them automatically,
 * both within the glossaries of the deck's settings. It reads the stored Markdown, so a term that
 * the study view skips (code, headings, clozes) may add an entry, but none is missed.
 */
export function glossaryCollector(o: {
  entries: readonly GlossaryEntry[];
  /** Glossaries that exist; the settings may name deleted ones. */
  glossaryIds: ReadonlySet<Id>;
  decks: ReadonlyMap<Id, Deck>;
  presets: ReadonlyMap<Id, Preset>;
  defaultPresetId: Id | null;
}): { add(note: Note): void; ids: ReadonlySet<Id> } {
  const settings = resolveAllSettings(o.decks, o.presets, o.defaultPresetId);
  const scopes = new Map<string, Scope>();
  const ids = new Set<Id>();

  const scopeFor = (order: readonly Id[]): Scope => {
    const key = order.join(',');
    let scope = scopes.get(key);
    if (!scope) {
      const active = new Set(order.length > 0 ? order : o.glossaryIds);
      const entries = o.entries.filter(
        (e) => o.glossaryIds.has(e.glossaryId) && active.has(e.glossaryId),
      );
      scopes.set(key, (scope = { entries, order, refs: new Map() }));
    }
    return scope;
  };

  return {
    ids,
    add(note) {
      const s = settings.get(note.deckId);
      if (!s) return;
      const scope = scopeFor(s.glossaryIds);
      if (scope.entries.length === 0) return;
      const texts: string[] = [];
      strings([note.fields, note.extra, note.annotation], texts);
      for (const text of texts) {
        for (const m of text.matchAll(GLOSSARY_REF)) {
          const ref = m[1] as string;
          if (!scope.refs.has(ref))
            scope.refs.set(ref, resolveRef(ref, scope.entries, scope.order)?.id);
          const id = scope.refs.get(ref);
          if (id !== undefined) ids.add(id);
        }
        if (s.autoLinkGlossary === 'off') continue;
        scope.matcher ??= buildMatcher(scope.entries, scope.order);
        for (const hit of findMatches(text, scope.matcher, 'all')) ids.add(hit.entryId);
      }
    },
  };
}
