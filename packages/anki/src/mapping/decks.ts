import { positionBetween, type Deck, type Id, type IsoDateTime } from '@kartei/core';
import { htmlToMarkdown } from '@kartei/content';
import type { AnkiDeck } from '../types.js';
import { ANKI_DEFAULT_DECK_ID, deckIdFor, deckIdForName, rootDeckIdFor } from './ids.js';

export interface DeckMapping {
  /** Parents before children. */
  decks: Deck[];
  /** Local deck id for an Anki deck id (only normal decks). */
  idOf(ankiDeckId: number): Id | undefined;
  /** Full `::` name of a deck for `{{Deck}}`. */
  nameOf(ankiDeckId: number): string;
  /** Filtered decks that were not created. */
  filteredSkipped: number;
  /** Parents that did not exist in the collection and were created by name. */
  parentsCreated: number;
}

interface Pending {
  id: Id;
  full: string;
  name: string;
  parentFull: string | null;
  description?: string;
}

/**
 * Builds the deck tree from Anki's `::` paths (ADR 0015 section 8). Filtered decks are not
 * created; the default deck only if it holds cards (`used`). Missing parents are created by
 * name, siblings are ordered alphabetically like in Anki. With `root`, all root decks go below
 * one common parent.
 */
export function mapDecks(
  ankiDecks: readonly AnkiDeck[],
  used: ReadonlySet<number>,
  at: IsoDateTime,
  root?: { name: string },
): DeckMapping {
  const byFull = new Map<string, Pending>();
  const idByAnki = new Map<number, Id>();
  const nameByAnki = new Map<number, string>();
  let filteredSkipped = 0;
  let parentsCreated = 0;

  const usedNames = new Set<string>();
  for (const d of ankiDecks) {
    nameByAnki.set(d.id, d.path.join('::'));
    if (used.has(d.id)) {
      // A used deck keeps all its ancestors alive (also the default deck as a parent).
      for (let i = 1; i <= d.path.length; i++) usedNames.add(d.path.slice(0, i).join('::'));
    }
  }

  for (const d of ankiDecks) {
    if (d.isFiltered) {
      filteredSkipped++;
      continue;
    }
    const full = d.path.join('::');
    if (d.id === ANKI_DEFAULT_DECK_ID && !usedNames.has(full)) continue;
    const id = d.id === ANKI_DEFAULT_DECK_ID ? deckIdForName(full) : deckIdFor(d.id);
    idByAnki.set(d.id, id);
    const description = d.description.trim()
      ? htmlToMarkdown(d.description, { resolveMedia: () => null }).markdown
      : '';
    byFull.set(full, {
      id,
      full,
      name: d.path[d.path.length - 1] ?? full,
      parentFull: d.path.length > 1 ? d.path.slice(0, -1).join('::') : null,
      ...(description !== '' ? { description } : {}),
    });
  }
  // Missing parents (e.g. "A::B" exists, "A" does not) are created by name.
  for (const p of [...byFull.values()]) {
    let parent = p.parentFull;
    while (parent !== null && !byFull.has(parent)) {
      const path = parent.split('::');
      byFull.set(parent, {
        id: deckIdForName(parent),
        full: parent,
        name: path[path.length - 1] ?? parent,
        parentFull: path.length > 1 ? path.slice(0, -1).join('::') : null,
      });
      parentsCreated++;
      parent = path.length > 1 ? path.slice(0, -1).join('::') : null;
    }
  }

  const rootId = root ? rootDeckIdFor(root.name) : null;
  const children = new Map<string | null, Pending[]>();
  for (const p of byFull.values()) {
    children.set(p.parentFull, [...(children.get(p.parentFull) ?? []), p]);
  }
  const out: Deck[] = [];
  const base = { archived: false, presetId: null, createdAt: at, updatedAt: at, deletedAt: null };
  if (root && rootId) {
    out.push({
      id: rootId,
      parentId: null,
      name: root.name,
      position: positionBetween(null, null),
      ...base,
    });
  }
  const collator = new Intl.Collator('de', { sensitivity: 'base', numeric: true });
  const visit = (parentFull: string | null, parentId: Id | null): void => {
    const kids = [...(children.get(parentFull) ?? [])].sort((a, b) =>
      collator.compare(a.name, b.name),
    );
    let pos: string | null = null;
    for (const k of kids) {
      pos = positionBetween(pos, null);
      out.push({
        id: k.id,
        parentId,
        name: k.name,
        position: pos,
        ...(k.description !== undefined ? { description: k.description } : {}),
        ...base,
      });
      visit(k.full, k.id);
    }
  };
  visit(null, rootId);

  return {
    decks: out,
    idOf: (a) => idByAnki.get(a),
    nameOf: (a) => nameByAnki.get(a) ?? '',
    filteredSkipped,
    parentsCreated,
  };
}
