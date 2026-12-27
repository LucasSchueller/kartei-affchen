import { describe, expect, it } from 'vitest';
import { layoutGraph } from './layout.js';

const keys = Array.from({ length: 12 }, (_, i) => `n${i}`);
const edges = keys.slice(1).map((to) => ({ from: 'n0', to }));

describe('layoutGraph', () => {
  it('is deterministic, whatever the order of the input', () => {
    const a = layoutGraph(keys, edges);
    const b = layoutGraph([...keys].reverse(), [...edges].reverse());
    for (const key of keys) {
      expect(b.positions.get(key)!.x).toBeCloseTo(a.positions.get(key)!.x, 6);
      expect(b.positions.get(key)!.y).toBeCloseTo(a.positions.get(key)!.y, 6);
    }
  });

  it('keeps nodes on the canvas and apart from each other', () => {
    const { positions, width, height } = layoutGraph(keys, edges);
    const points = [...positions.values()];
    for (const [i, p] of points.entries()) {
      expect(p.x).toBeGreaterThan(0);
      expect(p.x).toBeLessThan(width);
      expect(p.y).toBeGreaterThan(0);
      expect(p.y).toBeLessThan(height);
      for (const q of points.slice(i + 1)) {
        expect(Math.hypot(p.x - q.x, p.y - q.y)).toBeGreaterThan(40);
      }
    }
  });

  it('copes with an empty graph', () => {
    expect(layoutGraph([], []).positions.size).toBe(0);
  });
});
