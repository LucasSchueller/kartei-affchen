import { describe, expect, it } from 'vitest';
import { clampTransform, MAX_SCALE, zoomAt, type FrameSize, type PanZoom } from './panZoom';

/** Small deterministic generator, so a failure can be reproduced. */
function random(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
}

/** The image covers [x, x + w * scale] in frame coordinates; it must contain the frame. */
function coversFrame(t: PanZoom, f: FrameSize): boolean {
  const eps = 1e-9;
  return (
    t.x <= eps &&
    t.y <= eps &&
    t.x + f.width * t.scale >= f.width - eps &&
    t.y + f.height * t.scale >= f.height - eps
  );
}

describe('pan and zoom math', () => {
  it('clampTransform never lets the image leave the frame and keeps 1x to 6x', () => {
    const next = random(1);
    for (let i = 0; i < 500; i++) {
      const frame = { width: 50 + next() * 900, height: 50 + next() * 900 };
      const t = clampTransform(
        { scale: next() * 12 - 2, x: next() * 4000 - 2000, y: next() * 4000 - 2000 },
        frame,
      );
      expect(t.scale).toBeGreaterThanOrEqual(1);
      expect(t.scale).toBeLessThanOrEqual(MAX_SCALE);
      expect(coversFrame(t, frame)).toBe(true);
    }
  });

  it('zoomAt keeps the zoom centre fixed and stays inside the limits', () => {
    const next = random(7);
    for (let i = 0; i < 500; i++) {
      const frame = { width: 100 + next() * 800, height: 100 + next() * 800 };
      const start = clampTransform(
        { scale: 1 + next() * 5, x: -next() * 3000, y: -next() * 3000 },
        frame,
      );
      const cx = next() * frame.width;
      const cy = next() * frame.height;
      const factor = 0.3 + next() * 3;
      const after = zoomAt(start, factor, cx, cy, frame);
      expect(coversFrame(after, frame)).toBe(true);
      // The image point under the centre stays there, unless the limit stopped the zoom
      // (zooming out clamps at the border, 6x clamps the factor).
      if (after.scale >= start.scale) {
        const before = { u: (cx - start.x) / start.scale, v: (cy - start.y) / start.scale };
        expect(after.x + before.u * after.scale).toBeCloseTo(cx, 6);
        expect(after.y + before.v * after.scale).toBeCloseTo(cy, 6);
      }
    }
  });
});
