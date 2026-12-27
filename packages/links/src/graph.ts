/**
 * The link graph of the network view (concept 4.6). Pure and independent of the store: callers
 * pass the notes and decks that may appear, everything pointing elsewhere is dropped.
 */

export const MAX_GRAPH_NODES = 150;
export const FOCUS_DEPTH = 2;

export type GraphNodeType = 'note' | 'deck' | 'tag';

export interface GraphNode {
  key: string;
  type: GraphNodeType;
  /** Note or deck id, or the tag name. */
  ref: string;
}

export interface GraphEdge {
  id: string;
  from: string;
  to: string;
  kind: string;
}

export interface LinkGraph {
  nodes: GraphNode[];
  edges: GraphEdge[];
  /** Nodes left out because of the limit. */
  hidden: number;
}

export interface GraphInput {
  notes: readonly { id: string; deckId: string }[];
  deckIds: Iterable<string>;
  links: readonly {
    id: string;
    fromNoteId: string;
    to: { noteId?: string | undefined; deckId?: string | undefined; tag?: string | undefined };
    kind: string;
  }[];
  /** Only links touching these decks (a note in them, or one of them as target). */
  filterDeckIds?: ReadonlySet<string> | undefined;
  /** Only the neighbourhood of this note. */
  focusNoteId?: string | undefined;
  depth?: number;
  maxNodes?: number;
}

export const noteKey = (id: string): string => `note:${id}`;

/** Steps from `start` to every node within `depth`, ignoring the direction of the edges. */
export function distancesFrom(
  edges: readonly Pick<GraphEdge, 'from' | 'to'>[],
  start: string,
  depth: number,
): Map<string, number> {
  const next = new Map<string, string[]>();
  const connect = (a: string, b: string) => {
    const list = next.get(a);
    if (list) list.push(b);
    else next.set(a, [b]);
  };
  for (const e of edges) {
    connect(e.from, e.to);
    connect(e.to, e.from);
  }
  const distance = new Map([[start, 0]]);
  let frontier = [start];
  for (let d = 1; d <= depth && frontier.length > 0; d += 1) {
    const reached: string[] = [];
    for (const key of frontier) {
      for (const other of next.get(key) ?? []) {
        if (distance.has(other)) continue;
        distance.set(other, d);
        reached.push(other);
      }
    }
    frontier = reached;
  }
  return distance;
}

const byText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

export function buildLinkGraph(input: GraphInput): LinkGraph {
  const deckOfNote = new Map(input.notes.map((n) => [n.id, n.deckId]));
  const decks = new Set(input.deckIds);
  const nodes = new Map<string, GraphNode>();
  const note = (id: string): GraphNode => ({ key: noteKey(id), type: 'note', ref: id });
  const inFilter = (deckId: string | undefined): boolean =>
    deckId !== undefined && (input.filterDeckIds?.has(deckId) ?? true);

  let edges: GraphEdge[] = [];
  for (const link of [...input.links].sort((a, b) => byText(a.id, b.id))) {
    const fromDeck = deckOfNote.get(link.fromNoteId);
    if (fromDeck === undefined) continue;
    const { noteId, deckId, tag } = link.to;
    let target: GraphNode;
    let targetDeck: string | undefined;
    if (noteId !== undefined) {
      targetDeck = deckOfNote.get(noteId);
      if (targetDeck === undefined || noteId === link.fromNoteId) continue;
      target = note(noteId);
    } else if (deckId !== undefined) {
      if (!decks.has(deckId)) continue;
      targetDeck = deckId;
      target = { key: `deck:${deckId}`, type: 'deck', ref: deckId };
    } else if (tag !== undefined) {
      target = { key: `tag:${tag.toLowerCase()}`, type: 'tag', ref: tag };
    } else continue;
    if (!inFilter(fromDeck) && !(targetDeck !== undefined && inFilter(targetDeck))) continue;
    const source = note(link.fromNoteId);
    nodes.set(source.key, source);
    if (!nodes.has(target.key)) nodes.set(target.key, target);
    edges.push({ id: link.id, from: source.key, to: target.key, kind: link.kind });
  }

  // Which nodes come first when there are too many: the closest ones, else the best connected.
  const rank = new Map<string, number>();
  const focus = input.focusNoteId;
  let keys: string[];
  if (focus !== undefined) {
    const start = noteKey(focus);
    if (deckOfNote.has(focus) && !nodes.has(start)) nodes.set(start, note(focus));
    const distance = distancesFrom(edges, start, input.depth ?? FOCUS_DEPTH);
    keys = [...nodes.keys()].filter((k) => distance.has(k));
    for (const k of keys) rank.set(k, distance.get(k) ?? 0);
  } else {
    keys = [...nodes.keys()];
    for (const e of edges) {
      rank.set(e.from, (rank.get(e.from) ?? 0) - 1);
      rank.set(e.to, (rank.get(e.to) ?? 0) - 1);
    }
  }
  keys.sort((a, b) => (rank.get(a) ?? 0) - (rank.get(b) ?? 0) || byText(a, b));
  const max = input.maxNodes ?? MAX_GRAPH_NODES;
  const kept = new Set(keys.slice(0, max));
  edges = edges.filter((e) => kept.has(e.from) && kept.has(e.to));
  return {
    nodes: [...kept].flatMap((k) => nodes.get(k) ?? []),
    edges,
    hidden: keys.length - kept.size,
  };
}
