import { describe, expect, it } from 'vitest';
import { imageOcclusionType, initialEditorState, ioEditorReducer } from '@kartei/card-types';
import { IDENTITY, panBy, zoomAt } from '../../shared/panZoom';
import { nudgeBox, polygonTap, toRelative } from './geometry';

const size = { width: 800, height: 600 };
let n = 0;
const newId = (): string => `id${++n}`;

describe('polygon drawing from taps', () => {
  it('draws a polygon by tapping and closes it with a tap on the first point', () => {
    let s = ioEditorReducer(
      initialEditorState(imageOcclusionType.emptyFields()),
      { type: 'setTool', tool: 'polygon' },
      newId,
    );
    const taps = [
      { x: 0.1, y: 0.1 },
      { x: 0.5, y: 0.1 },
      { x: 0.5, y: 0.5 },
      { x: 0.1, y: 0.5 },
      { x: 0.1, y: 0.11 }, // within a few px of the first point
    ];
    for (const tap of taps) {
      const outcome = polygonTap(s.draft?.points ?? [], tap, IDENTITY, size);
      if (outcome === 'add') {
        s = ioEditorReducer(s, { type: 'polygonPoint', point: [tap.x, tap.y] }, newId);
      }
      if (outcome === 'close') s = ioEditorReducer(s, { type: 'polygonClose' }, newId);
    }
    expect(s.draft).toBeNull();
    expect(s.fields.masks).toHaveLength(1);
    expect(s.fields.masks[0]).toMatchObject({ shape: 'polygon', x: 0.1, y: 0.1 });
    expect(s.fields.masks[0]?.points).toHaveLength(4);
  });

  it('closes on a double tap at the last point, ignores it before three points', () => {
    const three: Array<[number, number]> = [
      [0.1, 0.1],
      [0.5, 0.1],
      [0.5, 0.5],
    ];
    expect(polygonTap(three, { x: 0.5, y: 0.5 }, IDENTITY, size)).toBe('close');
    expect(polygonTap(three.slice(0, 2), { x: 0.5, y: 0.1 }, IDENTITY, size)).toBe('ignore');
    expect(polygonTap(three, { x: 0.8, y: 0.8 }, IDENTITY, size)).toBe('add');
  });
});

describe('zoom and pan', () => {
  it('only change the view: drawing while zoomed stores image coordinates', () => {
    expect(toRelative({ x: 400, y: 300 }, IDENTITY, size)).toEqual({ x: 0.5, y: 0.5 });

    const zoomed = zoomAt(IDENTITY, 3, 400, 300, size);
    expect(toRelative({ x: 400, y: 300 }, zoomed, size).x).toBeCloseTo(0.5);

    // After panning, the image centre sits at a moved screen position but maps back to 0.5.
    const panned = panBy(zoomed, 100, 50, size);
    const screen = {
      x: panned.x + 0.5 * size.width * panned.scale,
      y: panned.y + 0.5 * size.height * panned.scale,
    };
    const back = toRelative(screen, panned, size);
    expect(back.x).toBeCloseTo(0.5);
    expect(back.y).toBeCloseTo(0.5);

    const s = ioEditorReducer(
      initialEditorState(imageOcclusionType.emptyFields()),
      { type: 'addShape', shape: 'rect', box: { x: back.x, y: back.y, w: 0.1, h: 0.1 } },
      newId,
    );
    expect(s.fields.masks[0]).toMatchObject({ x: 0.5, y: 0.5 });
  });
});

describe('arrow keys on a field', () => {
  const box = { x: 0.4, y: 0.45, w: 0.2, h: 0.1 };
  const move = { resize: false, fine: false };

  it('moves and resizes, in small steps on request', () => {
    expect(nudgeBox(box, 'ArrowLeft', move)?.x).toBeCloseTo(0.38);
    expect(nudgeBox(box, 'ArrowDown', { ...move, fine: true })?.y).toBeCloseTo(0.455);
    expect(nudgeBox(box, 'ArrowRight', { ...move, resize: true })).toMatchObject({ x: 0.4 });
    expect(nudgeBox(box, 'ArrowRight', { ...move, resize: true })?.w).toBeCloseTo(0.22);
    expect(nudgeBox(box, 'a', move)).toBeUndefined();
  });

  it('keeps the field inside the picture and visible', () => {
    expect(nudgeBox({ ...box, x: 0.79 }, 'ArrowRight', move)?.x).toBeCloseTo(0.8);
    expect(nudgeBox({ ...box, w: 0.6 }, 'ArrowRight', { ...move, resize: true })?.w).toBeCloseTo(
      0.6,
    );
    expect(nudgeBox({ ...box, h: 0.02 }, 'ArrowUp', { ...move, resize: true })?.h).toBeCloseTo(
      0.01,
    );
  });
});
