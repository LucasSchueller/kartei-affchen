/**
 * Small deterministic force layout (Fruchterman and Reingold): nodes repel each other, edges pull
 * them together, a weak pull to the middle keeps separate groups on the canvas. No randomness, so
 * the same graph always looks the same.
 */

export interface Position {
  x: number;
  y: number;
}

export interface Layout {
  positions: Map<string, Position>;
  width: number;
  height: number;
}

/** Ideal edge length in layout units. */
const SPACING = 110;
const MARGIN = 70;
const MIN_SIDE = 360;
const ITERATIONS = 250;
const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));

export function layoutGraph(
  keys: readonly string[],
  edges: readonly { from: string; to: string }[],
): Layout {
  const sorted = [...keys].sort();
  const index = new Map(sorted.map((k, i) => [k, i]));
  const n = sorted.length;
  // Start on a spiral: spread out, and no two nodes on the same spot.
  const x = sorted.map((_, i) => SPACING * 0.6 * Math.sqrt(i + 0.5) * Math.cos(i * GOLDEN_ANGLE));
  const y = sorted.map((_, i) => SPACING * 0.6 * Math.sqrt(i + 0.5) * Math.sin(i * GOLDEN_ANGLE));
  const pairs = edges.flatMap((e) => {
    const a = index.get(e.from);
    const b = index.get(e.to);
    return a === undefined || b === undefined || a === b ? [] : [[a, b] as const];
  });
  // Floating point sums depend on the order; a fixed one keeps the picture stable.
  pairs.sort((p, q) => p[0] - q[0] || p[1] - q[1]);

  for (let step = 0; step < ITERATIONS; step += 1) {
    const dx = new Array<number>(n).fill(0);
    const dy = new Array<number>(n).fill(0);
    const move = (i: number, mx: number, my: number) => {
      dx[i] = dx[i]! + mx;
      dy[i] = dy[i]! + my;
    };
    for (let i = 0; i < n; i += 1) {
      for (let j = i + 1; j < n; j += 1) {
        const vx = x[i]! - x[j]!;
        const vy = y[i]! - y[j]!;
        const d2 = Math.max(1, vx * vx + vy * vy);
        const f = (SPACING * SPACING) / d2;
        move(i, vx * f, vy * f);
        move(j, -vx * f, -vy * f);
      }
      move(i, -x[i]! * 0.05, -y[i]! * 0.05);
    }
    for (const [a, b] of pairs) {
      const vx = x[a]! - x[b]!;
      const vy = y[a]! - y[b]!;
      const f = Math.hypot(vx, vy) / SPACING;
      move(a, -vx * f, -vy * f);
      move(b, vx * f, vy * f);
    }
    // Cooling: large moves first, small ones at the end.
    const limit = SPACING * (1 - step / ITERATIONS) + 1;
    for (let i = 0; i < n; i += 1) {
      const length = Math.hypot(dx[i]!, dy[i]!);
      const scale = length > limit ? limit / length : 1;
      x[i] = x[i]! + dx[i]! * scale;
      y[i] = y[i]! + dy[i]! * scale;
    }
  }

  const minX = Math.min(0, ...x);
  const maxX = Math.max(0, ...x);
  const minY = Math.min(0, ...y);
  const maxY = Math.max(0, ...y);
  const width = Math.max(MIN_SIDE, maxX - minX + 2 * MARGIN);
  const height = Math.max(MIN_SIDE, maxY - minY + 2 * MARGIN);
  const offsetX = (width - (maxX + minX)) / 2;
  const offsetY = (height - (maxY + minY)) / 2;
  return {
    positions: new Map(sorted.map((k, i) => [k, { x: x[i]! + offsetX, y: y[i]! + offsetY }])),
    width,
    height,
  };
}
