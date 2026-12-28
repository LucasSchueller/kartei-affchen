import type { TFunction } from 'i18next';
import { tagText } from '../notes/tags';
import {
  archivedDeckIds,
  buildDeckTree,
  descendantIds,
  type Deck,
  type Id,
  type KarteiStore,
  type Link,
  type LinkKindDef,
  type Note,
} from '@kartei/core';
import {
  buildLinkGraph,
  layoutGraph,
  type GraphEdge,
  type GraphNode,
  type Layout,
  type LinkGraph,
} from '@kartei/links';
import { kindLabel } from './kinds';
import { noteTitle } from './summary';

export interface GraphData {
  decks: Deck[];
  notes: Note[];
  links: Link[];
  custom: readonly LinkKindDef[] | undefined;
}

/** Everything the network view reads; notes of archived decks are left out. */
export async function loadGraphData(store: KarteiStore): Promise<GraphData> {
  const all = await store.decks.list();
  const archived = archivedDeckIds(all);
  const decks = all.filter((d) => !archived.has(d.id));
  const [notes, links, user] = await Promise.all([
    store.notes.listByDecks(decks.map((d) => d.id)),
    store.links.list(),
    store.settings.getUser(),
  ]);
  return { decks, notes, links, custom: user.linkKinds };
}

export interface ViewNode extends GraphNode {
  label: string;
}

export interface GraphView extends Omit<LinkGraph, 'nodes'> {
  nodes: ViewNode[];
  layout: Layout;
}

export function graphView(
  data: GraphData,
  t: TFunction,
  filter: { deckId?: Id | undefined; focusNoteId?: Id | undefined },
): GraphView {
  const filterDeckIds = filter.deckId
    ? new Set(descendantIds(buildDeckTree(data.decks), filter.deckId))
    : undefined;
  const graph = buildLinkGraph({
    notes: data.notes,
    deckIds: data.decks.map((d) => d.id),
    links: data.links,
    filterDeckIds,
    focusNoteId: filter.focusNoteId,
  });
  const notes = new Map(data.notes.map((n) => [n.id, n]));
  const decks = new Map(data.decks.map((d) => [d.id, d.name]));
  const label = (node: GraphNode): string => {
    if (node.type === 'deck') return t('links.targetDeck', { name: decks.get(node.ref) ?? '' });
    if (node.type === 'tag') return t('links.targetTag', { tag: tagText(node.ref) });
    const note = notes.get(node.ref);
    return (note && noteTitle(note)) ?? t('note.noSummary');
  };
  return {
    ...graph,
    nodes: graph.nodes.map((n) => ({ ...n, label: label(n) })),
    layout: layoutGraph(
      graph.nodes.map((n) => n.key),
      graph.edges,
    ),
  };
}

export interface ConnectionRow {
  edge: GraphEdge;
  from: ViewNode;
  to: ViewNode;
  kind: string;
}

/** The edges as sentences for the list beside the picture. */
export function connectionRows(view: GraphView, data: GraphData, t: TFunction): ConnectionRow[] {
  const nodes = new Map(view.nodes.map((n) => [n.key, n]));
  return view.edges
    .flatMap((edge) => {
      const from = nodes.get(edge.from);
      const to = nodes.get(edge.to);
      return from && to
        ? [{ edge, from, to, kind: kindLabel(t, edge.kind, data.custom, false) }]
        : [];
    })
    .sort(
      (a, b) => a.from.label.localeCompare(b.from.label) || a.to.label.localeCompare(b.to.label),
    );
}

export const shortLabel = (label: string): string => {
  const chars = [...label];
  return chars.length > 22 ? `${chars.slice(0, 21).join('')}…` : label;
};
