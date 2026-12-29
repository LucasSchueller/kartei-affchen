import { describe, expect, it } from 'vitest';
import { fitFont, nearestMask, overlaps } from './layout';
import { IDENTITY } from '../shared/panZoom';

describe('fitFont', () => {
  it('shrinks with the box and never gets huge', () => {
    expect(fitFont('Erde', 400, 100)).toBe(18);
    const small = fitFont('Erde trocken?', 60, 12) ?? 0;
    expect(small).toBeGreaterThan(4);
    expect(small).toBeLessThan(11);
  });

  it('wraps a long text in a high box', () => {
    const text = 'Wurzeln prüfen und in frische Erde setzen';
    expect(fitFont(text, 100, 80)).toBeGreaterThan(fitFont(text, 100, 14) ?? 0);
  });

  it('has nothing to say about an empty text or box', () => {
    expect(fitFont('', 100, 100)).toBeUndefined();
    expect(fitFont('x', 0, 100)).toBeUndefined();
  });
});

describe('nearestMask', () => {
  const masks = [
    { id: 'a', box: { x: 0.1, y: 0.1, w: 0.1, h: 0.05 } },
    { id: 'b', box: { x: 0.3, y: 0.1, w: 0.1, h: 0.05 } },
  ];
  const size = { width: 200, height: 200 };

  it('takes the closest field within reach', () => {
    expect(nearestMask(masks, { x: 45, y: 25 }, IDENTITY, size, 12)).toBe('a');
    expect(nearestMask(masks, { x: 53, y: 25 }, IDENTITY, size, 12)).toBe('b');
    expect(nearestMask(masks, { x: 100, y: 25 }, IDENTITY, size, 12)).toBeUndefined();
  });

  it('counts the distance on screen, also when zoomed', () => {
    const zoomed = { scale: 4, x: 0, y: 0 };
    expect(nearestMask(masks, { x: 170, y: 100 }, zoomed, size, 12)).toBe('a');
    expect(nearestMask(masks, { x: 200, y: 100 }, zoomed, size, 12)).toBeUndefined();
  });
});

describe('overlaps', () => {
  const box = { x: 0.2, y: 0.2, w: 0.2, h: 0.2 };

  it('is true for shared area only', () => {
    expect(overlaps(box, { x: 0.35, y: 0.35, w: 0.2, h: 0.2 })).toBe(true);
    expect(overlaps(box, { x: 0.25, y: 0.25, w: 0.02, h: 0.02 })).toBe(true);
    expect(overlaps({ x: 0, y: 0, w: 0.5, h: 0.5 }, { x: 0.5, y: 0, w: 0.5, h: 0.5 })).toBe(false);
    expect(overlaps(box, { x: 0.25, y: 0.6, w: 0.2, h: 0.2 })).toBe(false);
  });
});
