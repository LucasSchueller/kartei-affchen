import { describe, expect, it } from 'vitest';
import {
  builtinCardTypes,
  createRegistry,
  flowType,
  layoutFlow,
  type FlowBox,
  type FlowFields,
} from '../index.js';

const box = (id: string, next?: [string, string?][], over: Partial<FlowBox> = {}): FlowBox => ({
  id,
  text: `Text ${id}`,
  ...(next ? { next: next.map(([to, label]) => ({ to, ...(label ? { label } : {}) })) } : {}),
  ...over,
});
/** start → question → (yes: water, wait) / (no: light) → end */
const BRANCHED = [
  box('start', undefined, { given: true }),
  box('question', [
    ['water', 'ja'],
    ['light', 'nein'],
  ]),
  box('water'),
  box('wait', [['end']]),
  box('light', [['end']]),
  box('end'),
];
const make = (boxes: FlowBox[] = BRANCHED): FlowFields => ({ prompt: 'Pflanze', boxes });
const at = (boxes: FlowBox[]) =>
  Object.fromEntries(layoutFlow(boxes).cells.map((c) => [c.id, [c.row, c.lane, c.wide]]));

describe('flow layout', () => {
  it('puts boxes without ways one below the other', () => {
    expect(at([box('a'), box('b'), box('c')])).toEqual({
      a: [0, 0, true],
      b: [1, 0, true],
      c: [2, 0, true],
    });
  });

  it('puts branches side by side and lets them meet below the longer one', () => {
    expect(at(BRANCHED)).toEqual({
      start: [0, 0, true],
      question: [1, 0, true],
      water: [2, 0, false],
      light: [2, 1, false],
      // Alone in its row, but the way from "light" passes it.
      wait: [3, 0, false],
      end: [4, 0, true],
    });
  });

  it('gives every box its own place when many ways cross', () => {
    const many = [
      box('q', [['a'], ['b'], ['c']]),
      box('a', [['d'], ['e']]),
      box('b', [['e'], ['f']]),
      box('c', [['f']]),
      box('d', []),
      box('e', []),
      box('f', []),
    ];
    const places = layoutFlow(many).cells.map((c) => `${c.row}:${c.lane}`);
    expect(new Set(places).size).toBe(many.length);
  });

  it('tells loops apart and leaves out ways to unknown boxes', () => {
    const { edges, back, rows } = layoutFlow([
      box('a'),
      box('b', [['a', 'nochmal'], ['c'], ['weg']]),
      box('c'),
    ]);
    expect(back).toEqual([{ from: 'b', to: 'a', label: 'nochmal' }]);
    expect(edges.map((e) => `${e.from}>${e.to}`)).toEqual(['a>b', 'b>c']);
    expect(rows).toBe(3);
  });

  it('makes one arrow of two ways to the same box', () => {
    const { edges } = layoutFlow([
      box('a', [
        ['b', 'ja'],
        ['b', 'nein'],
      ]),
      box('b'),
    ]);
    expect(edges).toEqual([{ from: 'a', to: 'b', label: 'ja / nein' }]);
  });

  it('copes with an empty list', () => {
    expect(layoutFlow([])).toEqual({ cells: [], edges: [], back: [], rows: 0, lanes: 0 });
  });
});

describe('flow type', () => {
  const REF = { key: 'all', ordinal: 1 };

  it('is one card and asks every box that is not given', () => {
    expect(createRegistry(builtinCardTypes()).get('flow')).toBe(flowType);
    expect(flowType.generateCards(make())).toEqual([{ ordinal: 1, key: 'all' }]);
    expect(flowType.subItems!(make(), REF).map((s) => s.id)).not.toContain('start');
    expect(flowType.subItems!(make(), REF)).toHaveLength(5);
  });

  it('hides the texts in front and tells the ways behind', () => {
    const { front, back } = flowType.faces(make(), REF);
    expect(front).toContain('1. Text start\n2. ?');
    expect(front).not.toContain('Text water');
    expect(back).toContain(
      '2. Text question (ja → 3, nein → 5)\n3. Text water\n4. Text wait (→ 6)',
    );
  });

  it('finds what cannot be learned', () => {
    expect(flowType.validate(make())).toEqual([]);
    const paths = (fields: FlowFields) => flowType.validate(fields).map((i) => i.path);
    expect(paths({ prompt: ' ', boxes: [box('a')] })).toEqual(['prompt', 'boxes']);
    expect(paths(make([box('a'), box('a')]))).toEqual(['boxes']);
    expect(
      paths(make([box('a', undefined, { given: true }), box('b', [], { given: true })])),
    ).toEqual(['boxes']);
    expect(
      paths(make([box('a', [['weg']], { text: '' }), box('b', [['b']], { color: 'rot' })])),
    ).toEqual(['boxes.0.text', 'boxes.0.next', 'boxes.1.color', 'boxes.1.next']);
  });
});
