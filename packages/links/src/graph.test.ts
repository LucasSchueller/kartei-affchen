import { describe, expect, it } from 'vitest';
import { buildLinkGraph, type GraphInput } from './graph.js';

const link = (id: string, from: string, to: GraphInput['links'][number]['to']) => ({
  id,
  fromNoteId: from,
  to,
  kind: 'seeAlso',
});

const base: GraphInput = {
  notes: [
    { id: 'a', deckId: 'd1' },
    { id: 'b', deckId: 'd1' },
    { id: 'c', deckId: 'd2' },
    { id: 'd', deckId: 'd2' },
    { id: 'alone', deckId: 'd1' },
  ],
  deckIds: ['d1', 'd2'],
  links: [
    link('1', 'a', { noteId: 'b' }),
    link('2', 'b', { noteId: 'c' }),
    link('3', 'c', { noteId: 'd' }),
    link('4', 'd', { deckId: 'd1' }),
    link('5', 'd', { tag: 'Schock' }),
    link('6', 'a', { noteId: 'gone' }),
    link('7', 'gone', { noteId: 'a' }),
    link('8', 'a', { deckId: 'gone' }),
  ],
};

const keys = (input: GraphInput) =>
  buildLinkGraph(input)
    .nodes.map((n) => n.key)
    .sort();

describe('buildLinkGraph', () => {
  it('has linked notes, deck and tag targets, and drops dangling links', () => {
    expect(keys(base)).toEqual(['deck:d1', 'note:a', 'note:b', 'note:c', 'note:d', 'tag:schock']);
    expect(buildLinkGraph(base).edges.map((e) => e.id)).toEqual(['1', '2', '3', '4', '5']);
  });

  it('keeps links touching the filtered decks, with their neighbours', () => {
    expect(keys({ ...base, filterDeckIds: new Set(['d1']) })).toEqual([
      'deck:d1',
      'note:a',
      'note:b',
      'note:c',
      'note:d',
    ]);
  });

  it('shows the neighbourhood of a note up to depth two, even without links', () => {
    expect(keys({ ...base, focusNoteId: 'a' })).toEqual(['note:a', 'note:b', 'note:c']);
    expect(keys({ ...base, focusNoteId: 'alone' })).toEqual(['note:alone']);
    expect(keys({ ...base, focusNoteId: 'gone' })).toEqual([]);
  });

  it('limits the nodes to the closest or best connected ones', () => {
    const graph = buildLinkGraph({ ...base, maxNodes: 2 });
    expect(graph.hidden).toBe(4);
    expect(graph.nodes.map((n) => n.key)).toEqual(['note:d', 'note:b']);
    expect(graph.edges).toEqual([]);
    const focused = buildLinkGraph({ ...base, focusNoteId: 'a', maxNodes: 2 });
    expect(focused.nodes.map((n) => n.key)).toEqual(['note:a', 'note:b']);
  });
});
