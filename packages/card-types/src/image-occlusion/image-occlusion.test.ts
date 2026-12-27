import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  builtinCardTypes,
  cardRefFor,
  collectMediaIds,
  generateCardsChecked,
  imageOcclusionType as def,
  parseFields,
} from '../index.js';
import { exploreReducer, initialExplore, type ExploreState } from './explore.js';
import {
  initialEditorState,
  ioEditorReducer,
  type IoEditorAction,
  type IoEditorState,
} from './editor.js';
import {
  hitTest,
  ioFieldsSchema,
  polygonBounds,
  subItemsOf,
  type IoFields,
  type Mask,
} from './schema.js';

const MEDIA = '0190a1b2-c3d4-4e5f-8a6b-7c8d9e0f1a2b';

function rect(id: string, x: number, extra: Partial<Mask> = {}): Mask {
  return { id, shape: 'rect', x, y: 0.1, w: 0.1, h: 0.1, answer: `A${id}`, ...extra };
}

function fieldsOf(masks: Mask[], mode: IoFields['mode'] = 'explore'): IoFields {
  return { image: { mediaId: MEDIA, width: 400, height: 300 }, mode, masks };
}

const six = (): Mask[] => ['1', '2', '3', '4', '5', '6'].map((id, i) => rect(id, i * 0.15));

const ids = (n: number): string[] => Array.from({ length: n }, (_, i) => String(i + 1));

describe('image occlusion explore (scenario 6, package part)', () => {
  const all = ids(6);
  const run = (s: ExploreState, ...events: Parameters<typeof exploreReducer>[1][]): ExploreState =>
    events.reduce((acc, e) => exploreReducer(acc, e, all), s);

  it('taps 4, 1, 6, tap 1 again marks it, revealAll completes with failed = [1]', () => {
    const start = initialExplore(all);
    expect(start).toEqual({ revealed: [], failed: [], complete: false });
    const mid = run(
      start,
      { type: 'tap', subItemId: '4' },
      { type: 'tap', subItemId: '1' },
      { type: 'tap', subItemId: '6' },
      { type: 'tap', subItemId: '1' },
    );
    expect(mid.revealed).toEqual(['4', '1', '6']);
    expect(mid.failed).toEqual(['1']);
    expect(mid.complete).toBe(false);
    const end = run(mid, { type: 'revealAll' });
    expect([...end.revealed].sort()).toEqual(all);
    expect(end.failed).toEqual(['1']);
    expect(end.complete).toBe(true);
  });

  it('tapping a marked field again clears the mark', () => {
    const s = run(
      initialExplore(all),
      { type: 'tap', subItemId: '2' },
      { type: 'tap', subItemId: '2' },
      { type: 'tap', subItemId: '2' },
    );
    expect(s.failed).toEqual([]);
  });

  it('completes when the last hidden field is tapped; unknown ids are ignored', () => {
    let s = initialExplore(['a', 'b']);
    s = exploreReducer(s, { type: 'tap', subItemId: 'zzz' }, ['a', 'b']);
    s = exploreReducer(s, { type: 'tap', subItemId: 'a' }, ['a', 'b']);
    expect(s.complete).toBe(false);
    s = exploreReducer(s, { type: 'tap', subItemId: 'b' }, ['a', 'b']);
    expect(s.complete).toBe(true);
  });

  it('a group is revealed and marked together (one sub-item)', () => {
    const fields = fieldsOf([
      rect('m1', 0, { group: 'g' }),
      rect('m2', 0.3, { group: 'g' }),
      rect('m3', 0.6),
    ]);
    const subs = subItemsOf(fields).map((i) => i.id);
    expect(subs).toEqual(['g', 'm3']);
    const hit = hitTest(fields, 0.35, 0.15) as string;
    let s = initialExplore(subs);
    s = exploreReducer(s, { type: 'tap', subItemId: hit }, subs);
    expect(s.revealed).toEqual(['g']);
    s = exploreReducer(s, { type: 'tap', subItemId: hitTest(fields, 0.05, 0.15) as string }, subs);
    expect(s.failed).toEqual(['g']);
  });

  it('starts with every field hidden, also in a retry round', () => {
    const start = initialExplore(all);
    expect(start.revealed).toEqual([]);
    expect(start.failed).toEqual([]);
    expect(start.complete).toBe(false);
    expect(initialExplore([]).complete).toBe(true);
  });
});

describe('image occlusion keys', () => {
  it('explore yields the single key all', () => {
    expect(generateCardsChecked(def, fieldsOf(six()))).toEqual([{ ordinal: 1, key: 'all' }]);
  });

  it('guess modes yield s:<subItemId> per field with index + 1', () => {
    const f = fieldsOf(
      [rect('m1', 0, { group: 'g' }), rect('m2', 0.3, { group: 'g' }), rect('m3', 0.6)],
      'guessOneHideAll',
    );
    expect(def.generateCards(f)).toEqual([
      { ordinal: 1, key: 's:g' },
      { ordinal: 2, key: 's:m3' },
    ]);
    expect(cardRefFor(def, f, 2)).toEqual({ key: 's:m3', ordinal: 2 });
    expect(cardRefFor(def, f, 3)).toBeUndefined();
  });

  it('moving, resizing, answer, colour and mask order do not change keys', () => {
    const base = fieldsOf(six(), 'guessOneShowRest');
    const keys = (f: IoFields): string[] =>
      def
        .generateCards(f)
        .map((c) => c.key)
        .sort();
    const before = keys(base);
    const changed = fieldsOf(
      six()
        .map((m) => ({
          ...m,
          x: 0.5,
          y: 0.5,
          w: 0.2,
          h: 0.3,
          answer: 'other',
          color: '#f00',
          opacity: 0.5,
        }))
        .reverse(),
      'guessOneShowRest',
    );
    expect(keys(changed)).toEqual(before);
  });

  it('grouping changes exactly the affected keys', () => {
    const base = fieldsOf(six(), 'guessOneHideAll');
    const grouped = fieldsOf(
      six().map((m) => (m.id === '2' || m.id === '3' ? { ...m, group: 'g' } : m)),
      'guessOneHideAll',
    );
    const a = new Set(def.generateCards(base).map((c) => c.key));
    const b = new Set(def.generateCards(grouped).map((c) => c.key));
    expect([...a].filter((k) => !b.has(k)).sort()).toEqual(['s:2', 's:3']);
    expect([...b].filter((k) => !a.has(k))).toEqual(['s:g']);
  });
});

describe('image occlusion definition', () => {
  it('is registered, has a convertible schema and media ids', () => {
    expect(builtinCardTypes().map((d) => d.id)).toContain('image-occlusion');
    expect(() => z.toJSONSchema(def.fieldsSchema)).not.toThrow();
    expect(def.icon).toBe('image');
    expect(collectMediaIds(def, fieldsOf(six()))).toEqual([MEDIA]);
    expect(collectMediaIds(def, def.emptyFields())).toEqual([]);
  });

  it('schema defaults the mode, keeps unknown fields and rejects bad geometry', () => {
    const parsed = parseFields(
      def,
      { image: { mediaId: MEDIA, width: 1, height: 1 }, masks: [], extra: 1 },
      1,
    ) as IoFields & { extra: number };
    expect(parsed.mode).toBe('explore');
    expect(parsed.extra).toBe(1);
    expect(() => parseFields(def, fieldsOf([rect('a', 1.5)]), 1)).toThrow();
    expect(() =>
      parseFields(
        def,
        fieldsOf([
          {
            id: 'p',
            shape: 'polygon',
            x: 0,
            y: 0,
            w: 1,
            h: 1,
            points: [
              [0, 0],
              [1, 1],
            ],
          },
        ]),
        1,
      ),
    ).toThrow();
  });

  it('subItems: explore lists all fields, labels fall back to the position', () => {
    const f = fieldsOf([rect('m1', 0, { answer: 'Heart' }), rect('m2', 0.3, { answer: '' })]);
    expect(def.subItems?.(f, { key: 'all', ordinal: 1 })).toEqual([
      { id: 'm1', label: 'Heart' },
      { id: 'm2', label: '2' },
    ]);
    expect(def.subItems?.({ ...f, mode: 'guessOneHideAll' }, { key: 's:m1', ordinal: 1 })).toEqual(
      [],
    );
  });

  it('summary lists answers, truncated; faces give image and answer list', () => {
    expect(def.summary(fieldsOf([rect('1', 0), rect('2', 0.2)]))).toBe('A1, A2');
    const long = fieldsOf([rect('1', 0, { answer: 'x'.repeat(200) })]);
    expect(def.summary(long).length).toBeLessThanOrEqual(80);
    const faces = def.faces(fieldsOf([rect('1', 0), rect('2', 0.2)]), { key: 'all', ordinal: 1 });
    expect(faces.front).toBe(`![](media:${MEDIA})`);
    expect(faces.back).toBe(`![](media:${MEDIA})\n\n- A1\n- A2`);
    const one = def.faces(fieldsOf([rect('1', 0), rect('2', 0.2)], 'guessOneHideAll'), {
      key: 's:2',
      ordinal: 2,
    });
    expect(one.back).toContain('- A2');
    expect(one.back).not.toContain('- A1');
  });

  it('is named after its heading, unless many pictures share it', () => {
    const fields = {
      ...fieldsOf([rect('1', 0), rect('2', 0.2)]),
      header: '**Welke Blätter**\n\nTippe die Felder an.',
    };
    expect(def.summary(fields)).toBe('Welke Blätter');
    expect(def.summary(fields, new Set(['Welke Blätter']))).toBe('A1, A2');
  });

  it('lets the search see heading, answers and hints, but no ids or settings', () => {
    const fields = {
      ...fieldsOf([{ ...rect('1', 0), hint: 'Tipp', color: '#ffcc00' }]),
      header: 'Welke Blätter',
    };
    expect(def.searchTexts?.(fields)).toEqual(['Welke Blätter', 'A1', 'Tipp']);
  });

  it('keeps the optional header from Anki: shown above the image, its media counted', () => {
    const header = 'Zelle ![](media:0190a1b2-c3d4-4e5f-8a6b-7c8d9e0f1a2c)';
    const fields = parseFields(def, { ...fieldsOf([rect('1', 0)]), header }, 1);
    expect(fields.header).toBe(header);
    expect(def.faces(fields, { key: 'all', ordinal: 1 }).front).toBe(
      `${header}\n\n![](media:${MEDIA})`,
    );
    expect(collectMediaIds(def, fields)).toEqual([MEDIA, '0190a1b2-c3d4-4e5f-8a6b-7c8d9e0f1a2c']);
  });

  it('validate: image, at least one mask, range, polygon', () => {
    expect(def.validate(fieldsOf(six()))).toEqual([]);
    const keys = (f: IoFields): string[] => def.validate(f).map((i) => i.messageKey);
    expect(keys(def.emptyFields())).toEqual([
      'note.validation.imageMissing',
      'note.validation.masksMissing',
    ]);
    expect(keys(fieldsOf([rect('a', 0.95)]))).toEqual(['note.validation.maskOutOfRange']);
    expect(
      keys(
        fieldsOf([
          {
            id: 'p',
            shape: 'polygon',
            x: 0,
            y: 0,
            w: 1,
            h: 1,
            points: [
              [0, 0],
              [1, 1],
            ],
          },
        ]),
      ),
    ).toEqual(['note.validation.polygonPoints']);
  });
});

describe('geometry', () => {
  const tri: Mask = {
    id: 'p',
    shape: 'polygon',
    x: 0.2,
    y: 0.2,
    w: 0.4,
    h: 0.4,
    points: [
      [0.2, 0.2],
      [0.6, 0.2],
      [0.2, 0.6],
    ],
  };

  it('polygonBounds', () => {
    const b = polygonBounds([
      [0.2, 0.3],
      [0.6, 0.1],
      [0.4, 0.9],
    ]);
    expect(b).toMatchObject({ x: 0.2, y: 0.1 });
    expect(b.w).toBeCloseTo(0.4);
    expect(b.h).toBeCloseTo(0.8);
    expect(polygonBounds([])).toEqual({ x: 0, y: 0, w: 0, h: 0 });
  });

  it('hitTest for rect, ellipse and polygon', () => {
    const f = fieldsOf([
      { id: 'r', shape: 'rect', x: 0, y: 0, w: 0.1, h: 0.1 },
      { id: 'e', shape: 'ellipse', x: 0.5, y: 0.5, w: 0.4, h: 0.2 },
      tri,
    ]);
    expect(hitTest(f, 0.05, 0.05)).toBe('r');
    expect(hitTest(f, 0.7, 0.6)).toBe('e');
    expect(hitTest(f, 0.51, 0.51)).toBeUndefined(); // bounding-box corner outside the ellipse
    expect(hitTest(f, 0.3, 0.3)).toBe('p');
    expect(hitTest(f, 0.5, 0.5)).toBeUndefined(); // inside the polygon's box, outside the triangle
    expect(hitTest(f, 0.99, 0.99)).toBeUndefined();
  });

  it('hitTest: topmost of overlapping fields wins and returns the group id', () => {
    const f = fieldsOf([
      { id: 'a', shape: 'rect', x: 0, y: 0, w: 0.5, h: 0.5, group: 'g' },
      { id: 'b', shape: 'rect', x: 0.25, y: 0.25, w: 0.5, h: 0.5 },
    ]);
    expect(hitTest(f, 0.3, 0.3)).toBe('b');
    expect(hitTest(f, 0.1, 0.1)).toBe('g');
  });
});

describe('ioEditorReducer', () => {
  let n = 0;
  const newId = (): string => `id${++n}`;
  const start = (masks: Mask[] = []): IoEditorState => initialEditorState(fieldsOf(masks));
  const apply = (s: IoEditorState, ...a: IoEditorAction[]): IoEditorState =>
    a.reduce((acc, x) => ioEditorReducer(acc, x, newId), s);

  it('setTool switches tools and drops a polygon draft when leaving polygon', () => {
    let s = apply(
      start(),
      { type: 'setTool', tool: 'polygon' },
      { type: 'polygonPoint', point: [0.1, 0.1] },
    );
    expect(s.tool).toBe('polygon');
    expect(s.draft?.points).toHaveLength(1);
    s = apply(s, { type: 'setTool', tool: 'rect' });
    expect(s.draft).toBeNull();
  });

  it('addShape creates a selected mask with a new id and clamps to 0..1 with a minimum size', () => {
    const s = apply(start(), {
      type: 'addShape',
      shape: 'rect',
      box: { x: 0.9, y: -0.2, w: 0.5, h: 0 },
    });
    const m = s.fields.masks[0] as Mask;
    expect(m.id).toMatch(/^id\d+$/);
    expect(s.selected).toEqual([m.id]);
    expect(m.x + m.w).toBeLessThanOrEqual(1);
    expect(m.y).toBeGreaterThanOrEqual(0);
    expect(m.h).toBeGreaterThan(0);
    expect(m.x).toBeCloseTo(0.5);
  });

  it('addShape normalises drags with negative size', () => {
    const s = apply(start(), {
      type: 'addShape',
      shape: 'ellipse',
      box: { x: 0.5, y: 0.5, w: -0.2, h: -0.1 },
    });
    const m = s.fields.masks[0] as Mask;
    expect(m).toMatchObject({ shape: 'ellipse', x: 0.3, y: 0.4 });
    expect(m.w).toBeCloseTo(0.2);
  });

  it('polygon: three points close into a mask, two points are discarded, cancel clears', () => {
    const pts: IoEditorAction[] = [
      { type: 'polygonPoint', point: [0.1, 0.1] },
      { type: 'polygonPoint', point: [1.4, 0.1] },
      { type: 'polygonPoint', point: [0.1, 0.5] },
    ];
    const ok = apply(start(), ...pts, { type: 'polygonClose' });
    const m = ok.fields.masks[0] as Mask;
    expect(m.shape).toBe('polygon');
    expect(m.points).toEqual([
      [0.1, 0.1],
      [1, 0.1],
      [0.1, 0.5],
    ]);
    expect(m).toMatchObject({ x: 0.1, y: 0.1, w: 0.9 });
    expect(ok.draft).toBeNull();
    const two = apply(start(), ...pts.slice(0, 2), { type: 'polygonClose' });
    expect(two.fields.masks).toHaveLength(0);
    expect(two.draft).toBeNull();
    expect(apply(start(), ...pts, { type: 'polygonCancel' }).draft).toBeNull();
    expect(apply(start(), { type: 'polygonClose' }).fields.masks).toHaveLength(0);
  });

  it('select replaces, adds additively (toggle) and ignores unknown ids', () => {
    const base = start([rect('a', 0), rect('b', 0.2), rect('c', 0.4)]);
    let s = apply(base, { type: 'select', ids: ['a', 'nope'] });
    expect(s.selected).toEqual(['a']);
    s = apply(s, { type: 'select', ids: ['b'], additive: true });
    expect(s.selected).toEqual(['a', 'b']);
    s = apply(s, { type: 'select', ids: ['a'], additive: true });
    expect(s.selected).toEqual(['b']);
  });

  it('transform moves a rect within bounds, keeps its id', () => {
    const s = apply(start([rect('a', 0)]), {
      type: 'transform',
      id: 'a',
      box: { x: 0.95, y: 0.2, w: 0.3, h: 0.3 },
    });
    expect(s.fields.masks[0]).toMatchObject({ id: 'a', x: 0.7, y: 0.2, w: 0.3, h: 0.3 });
  });

  it('transform of a polygon uses points (clamped) or scales the outline into the box', () => {
    const poly: Mask = {
      id: 'p',
      shape: 'polygon',
      x: 0,
      y: 0,
      w: 0.2,
      h: 0.2,
      points: [
        [0, 0],
        [0.2, 0],
        [0, 0.2],
      ],
    };
    const viaPoints = apply(start([poly]), {
      type: 'transform',
      id: 'p',
      box: { x: 0, y: 0, w: 1, h: 1 },
      points: [
        [0.5, 0.5],
        [1.5, 0.5],
        [0.5, 0.9],
      ],
    });
    expect(viaPoints.fields.masks[0]).toMatchObject({
      points: [
        [0.5, 0.5],
        [1, 0.5],
        [0.5, 0.9],
      ],
      x: 0.5,
      w: 0.5,
    });
    const scaled = apply(start([poly]), {
      type: 'transform',
      id: 'p',
      box: { x: 0.4, y: 0.4, w: 0.4, h: 0.4 },
    });
    const m = scaled.fields.masks[0] as Mask;
    expect(m.points?.[1]?.[0]).toBeCloseTo(0.8);
    expect(m.points?.[2]?.[1]).toBeCloseTo(0.8);
    expect(m.x).toBeCloseTo(0.4);
  });

  it('delete removes selected masks and clears the selection; empty groups vanish', () => {
    const base = start([
      rect('a', 0, { group: 'g' }),
      rect('b', 0.2, { group: 'g' }),
      rect('c', 0.4),
    ]);
    const s = apply(base, { type: 'select', ids: ['a', 'b'] }, { type: 'delete' });
    expect(s.fields.masks.map((m) => m.id)).toEqual(['c']);
    expect(s.selected).toEqual([]);
    expect(subItemsOf(s.fields).map((i) => i.id)).toEqual(['c']);
  });

  it('group assigns a new group id (also merging whole old groups); ungroup removes it', () => {
    const base = start([
      rect('a', 0, { group: 'old' }),
      rect('b', 0.2, { group: 'old' }),
      rect('c', 0.4),
      rect('d', 0.6),
    ]);
    const grouped = apply(base, { type: 'select', ids: ['b', 'c'] }, { type: 'group' });
    const gid = (grouped.fields.masks[0] as Mask).group as string;
    expect(gid).toMatch(/^id\d+$/);
    expect(gid).not.toBe('old');
    expect(grouped.fields.masks.map((m) => m.group)).toEqual([gid, gid, gid, undefined]);
    const ungrouped = apply(grouped, { type: 'ungroup' });
    expect(ungrouped.fields.masks.every((m) => !('group' in m))).toBe(true);
    // a single selected mask cannot be grouped
    expect(
      apply(start([rect('a', 0)]), { type: 'select', ids: ['a'] }, { type: 'group' }).fields
        .masks[0]?.group,
    ).toBeUndefined();
  });

  it('grouping and ungrouping change exactly the affected keys in guess mode', () => {
    const base = initialEditorState(fieldsOf(six(), 'guessOneHideAll'));
    const keys = (s: IoEditorState): string[] => def.generateCards(s.fields).map((c) => c.key);
    const grouped = apply(base, { type: 'select', ids: ['2', '3'] }, { type: 'group' });
    expect(
      keys(base)
        .filter((k) => !keys(grouped).includes(k))
        .sort(),
    ).toEqual(['s:2', 's:3']);
    expect(keys(apply(grouped, { type: 'ungroup' }))).toEqual(keys(base));
  });

  it('setProps updates answer, hint, colour and clamps opacity', () => {
    const s = apply(start([rect('a', 0)]), {
      type: 'setProps',
      id: 'a',
      props: { answer: 'Liver', hint: 'h', color: '#00f', opacity: 3 },
    });
    expect(s.fields.masks[0]).toMatchObject({
      answer: 'Liver',
      hint: 'h',
      color: '#00f',
      opacity: 1,
    });
    const other = apply(start([rect('a', 0)]), {
      type: 'setProps',
      id: 'zzz',
      props: { answer: 'x' },
    });
    expect(other.fields.masks[0]?.answer).toBe('Aa');
  });

  it('setProps with undefined resets a field to the note default; setStyle sets and clears it', () => {
    const coloured = apply(start([rect('a', 0)]), {
      type: 'setProps',
      id: 'a',
      props: { color: '#00f', opacity: 0.3 },
    });
    const reset = apply(coloured, {
      type: 'setProps',
      id: 'a',
      props: { color: undefined, opacity: undefined },
    });
    expect(reset.fields.masks[0]).not.toHaveProperty('color');
    expect(reset.fields.masks[0]).not.toHaveProperty('opacity');

    const styled = apply(reset, { type: 'setStyle', style: { color: '#0f0', opacity: 2 } });
    expect(styled.fields.style).toEqual({ color: '#0f0', opacity: 1 });
    const cleared = apply(styled, { type: 'setStyle', style: { color: undefined } });
    expect(cleared.fields.style).toEqual({ opacity: 1 });
    expect(ioFieldsSchema.safeParse(cleared.fields).success).toBe(true);
  });

  it('setMode and setImage replace their fields only', () => {
    const s = apply(
      start([rect('a', 0)]),
      { type: 'setMode', mode: 'guessOneShowRest' },
      {
        type: 'setImage',
        image: { mediaId: MEDIA, width: 10, height: 20 },
      },
    );
    expect(s.fields.mode).toBe('guessOneShowRest');
    expect(s.fields.image).toEqual({ mediaId: MEDIA, width: 10, height: 20 });
    expect(s.fields.masks).toHaveLength(1);
  });

  it('adds found fields in the given order with their shape', () => {
    const points: Array<[number, number]> = [
      [0.1, 0.1],
      [0.3, 0.1],
      [0.2, 0.2],
    ];
    const s = apply(start([rect('a', 0)]), {
      type: 'addFields',
      fields: [
        { shape: 'polygon', x: 0, y: 0, w: 1, h: 1, points },
        { shape: 'ellipse', x: 0.4, y: 0.4, w: 0.1, h: 0.1 },
      ],
    });
    expect(s.fields.masks.map((m) => m.shape)).toEqual(['rect', 'polygon', 'ellipse']);
    expect(s.fields.masks[1]).toMatchObject({ x: 0.1, y: 0.1, points });
    expect(s.selected).toEqual([]);
    expect(ioFieldsSchema.safeParse(s.fields).success).toBe(true);

    const one = apply(s, {
      type: 'addFields',
      fields: [{ shape: 'rect', x: 0.7, y: 0.7, w: 0.1, h: 0.1 }],
    });
    expect(one.selected).toEqual([one.fields.masks.at(-1)?.id]);
    expect(apply(s, { type: 'addFields', fields: [] })).toBe(s);
  });

  it('splits a field into lines, with one answer each if they fit', () => {
    const boxes = [0.1, 0.2, 0.3].map((y) => ({ x: 0.1, y, w: 0.3, h: 0.08 }));
    const split = (answer: string) =>
      apply(start([{ ...rect('a', 0), answer, group: 'g' }, rect('b', 0.5)]), {
        type: 'split',
        id: 'a',
        boxes,
      }).fields.masks;
    const masks = split('Topf\n- Loch\n- Erde\n- Stand');
    expect(masks.map((m) => m.answer)).toEqual(['Loch', 'Erde', 'Stand', 'Ab']);
    expect(masks[0]?.id).toBe('a');
    expect(masks[3]?.id).toBe('b');
    expect(new Set(masks.map((m) => m.id)).size).toBe(4);
    // each line opens on its own, and the card of the former field stays
    expect(subItemsOf(fieldsOf(masks)).map((i) => i.id)).toEqual([
      'g',
      masks[1]?.id,
      masks[2]?.id,
      'b',
    ]);
    const shared = apply(
      start([
        { ...rect('a', 0), group: 'g' },
        { ...rect('b', 0.5), group: 'g' },
      ]),
      { type: 'split', id: 'a', boxes },
    ).fields.masks;
    expect(shared.map((m) => m.group)).toEqual([undefined, undefined, undefined, 'g']);
    expect(split('Loch und Erde').map((m) => m.answer)).toEqual([
      'Loch und Erde',
      undefined,
      undefined,
      'Ab',
    ]);
  });

  it('orders by tapping one field after the other; a group moves as a whole', () => {
    const s = apply(
      start([
        rect('a', 0),
        { ...rect('b', 0.1), group: 'g' },
        rect('c', 0.2),
        { ...rect('d', 0.3), group: 'g' },
      ]),
      { type: 'setTool', tool: 'order' },
      { type: 'placeNext', id: 'c' },
      { type: 'placeNext', id: 'g' },
      { type: 'placeNext', id: 'c' },
      { type: 'placeNext', id: 'unknown' },
    );
    expect(s.fields.masks.map((m) => m.id)).toEqual(['c', 'b', 'd', 'a']);
    expect(s.placed).toEqual(['c', 'g']);
    expect(apply(s, { type: 'setTool', tool: 'select' }).placed).toEqual([]);
  });

  it('does not mutate its input state', () => {
    const base = start([rect('a', 0)]);
    const frozen = JSON.stringify(base);
    apply(base, { type: 'select', ids: ['a'] }, { type: 'delete' });
    expect(JSON.stringify(base)).toBe(frozen);
  });
});
