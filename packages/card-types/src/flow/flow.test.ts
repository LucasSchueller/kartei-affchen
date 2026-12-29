import { describe, expect, it } from 'vitest';
import {
  builtinCardTypes,
  createRegistry,
  flowLinks,
  flowLook,
  flowOutline,
  flowPaths,
  flowSheet,
  flowSheetLines,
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

describe('flow as in the original', () => {
  const SHEET = { w: 400, h: 500 };
  const put = (id: string, x: number, y: number, over: Partial<FlowBox> = {}): FlowBox => ({
    id,
    text: id,
    at: { x, y, w: 100, h: 40 },
    ...over,
  });
  const pathsOf = (boxes: FlowBox[]) => flowPaths(boxes, SHEET, (i) => flowLinks(boxes, i));

  it('takes the look from the block and lets the box change parts of it', () => {
    expect(flowLook(put('a', 0, 0, { kind: 'decision' }))).toMatchObject({
      shape: 'hexagon',
      color: '#FFFC79',
      align: 'center',
    });
    const own = put('a', 0, 0, {
      kind: 'info',
      shape: 'rounded',
      color: '#112233',
      align: 'center',
    });
    expect(flowLook(own)).toMatchObject({ shape: 'rounded', color: '#112233', align: 'center' });
    expect(flowLook(put('a', 0, 0, { kind: 'neu', shape: 'neu' }))).toMatchObject({
      shape: 'rect',
    });
    expect(flowLook(put('a', 0, 0))).not.toHaveProperty('color');
  });

  it('lets only plain colours through, as they end up in styles', () => {
    const evil = 'url(https://example.org/x)';
    const look = flowLook(
      put('a', 0, 0, { kind: 'action', color: evil, colorTo: evil, textColor: evil, border: evil }),
    );
    expect(JSON.stringify(look)).not.toContain('url');
    const original = { ...SHEET, background: evil, lines: [{ points: [], color: evil }] };
    expect(flowSheet({ prompt: 'P', boxes: [put('a', 0, 0)], original })?.background).toBe(
      '#FFFFFF',
    );
    expect(flowSheetLines(original)[0]!.color).toBe('#000000');
    expect(
      pathsOf([put('a', 0, 0, { next: [{ to: 'b', color: evil }] }), put('b', 0, 200)])[0]!.color,
    ).toBe('#000000');
  });

  it('needs a place for every box', () => {
    const fields = { prompt: 'P', boxes: [put('a', 0, 0), box('b')], original: SHEET };
    expect(flowSheet(fields)).toBeNull();
    expect(flowSheet({ prompt: 'P', boxes: [put('a', 0, 0)] })).toBeNull();
    expect(flowType.validate(fields)).toEqual([
      { path: 'boxes.1.at', messageKey: 'cardTypes.flow.validation.placeMissing' },
    ]);
  });

  it('draws straight, bent and joining lines between the outlines', () => {
    const boxes = [
      put('a', 100, 0, {
        kind: 'decision',
        next: [
          { to: 'b', label: 'ja' },
          { to: 'c', label: 'nein', via: [[350, 21]], labelAt: [260, 20] },
        ],
      }),
      put('b', 100, 200, { next: [{ to: 'c', end: [350, 220], arrow: false }] }),
      put('c', 300, 300, { next: [{ to: 'a', via: [] }] }),
    ];
    const [down, bent, joining, back] = pathsOf(boxes);
    expect(down).toMatchObject({
      points: [
        [150, 40],
        [150, 120],
        [150, 200],
      ],
      arrow: true,
    });
    // The bend was read a little too low; the line still leaves the tip of the hexagon.
    expect(bent!.points[1]).toEqual([350, 21]);
    expect(bent!.points.at(-1)).toEqual([350, 300]);
    expect(bent!.labelAt).toEqual([260, 20]);
    expect(joining).toMatchObject({
      points: [
        [200, 220],
        [350, 220],
      ],
      arrow: false,
    });
    expect(back!.points).toHaveLength(2);
  });

  it('draws a polygon with very many corners from a foreign package', () => {
    const points = Array.from({ length: 200_000 }, (_, i): [number, number] => [i % 2, 0.5]);
    const many = put('b', 0, 200, { next: [], shape: 'polygon', points });
    expect(pathsOf([put('a', 0, 0), many])).toHaveLength(1);
  });

  it('starts a line below the middle of a box above a wider one', () => {
    const wide = put('b', 0, 200, { next: [], at: { x: 0, y: 200, w: 300, h: 40 } });
    expect(pathsOf([put('a', 0, 0), wide])[0]!.points[0]).toEqual([50, 40]);
  });

  it('goes round when nobody has drawn the bends', () => {
    const [path] = pathsOf([put('a', 0, 0), put('b', 250, 200, { next: [] })]);
    expect(path!.points).toEqual([
      [50, 40],
      [50, 120],
      [300, 120],
      [300, 200],
    ]);
  });

  it('keeps every shape inside its box', () => {
    const rect = { x: 10, y: 20, w: 100, h: 40 };
    for (const shape of ['pill', 'rounded', 'ellipse', 'hexagon', 'diamond', 'striped'] as const) {
      const [xs, ys] = [0, 1].map((i) => flowOutline(shape, rect).map((p) => p[i]!));
      expect([Math.min(...xs!), Math.max(...xs!), Math.min(...ys!), Math.max(...ys!)]).toEqual(
        [10, 110, 20, 60].map((n) => expect.closeTo(n) as number),
      );
    }
    const corners = [
      [0, 0],
      [1, 0.5],
      [0, 1],
    ] as [number, number][];
    expect(flowOutline('polygon', rect, corners)).toEqual([
      [10, 20],
      [110, 40],
      [10, 60],
    ]);
  });

  it('keeps loose boxes out of the process', () => {
    const boxes = [
      put('a', 0, 0),
      put('note', 200, 0, { loose: true, given: true, text: '' }),
      put('b', 0, 100),
    ];
    const fields: FlowFields = { prompt: 'P', boxes, original: SHEET };
    expect(flowType.validate(fields)).toEqual([]);
    expect(layoutFlow(boxes).edges).toEqual([{ from: 'a', to: 'b', label: '' }]);
    expect(pathsOf(boxes)).toHaveLength(1);
    const wrong = [put('a', 0, 0, { next: [{ to: 'note' }], kind: 'neu' }), ...boxes.slice(1)];
    expect(
      flowType.validate({ ...fields, boxes: wrong, original: { w: 0, h: 1 } }).map((i) => i.path),
    ).toEqual(['original', 'boxes.0.next', 'boxes.0.kind']);
  });
});
