import { layoutFlow, type FlowBox } from '@kartei/card-types';
import { expect, it } from 'vitest';
import { flowRoutes, type Rect } from './routes';

const GAP = { width: 320, laneGap: 20, rowGap: 40 };

/** Boxes of 60 px height on the grid the layout asks for. */
function draw(boxes: FlowBox[]) {
  const layout = layoutFlow(boxes);
  const lane = (GAP.width - (layout.lanes - 1) * GAP.laneGap) / layout.lanes;
  const rects = new Map<string, Rect>(
    layout.cells.map((c) => [
      c.id,
      c.wide
        ? { x: 0, y: c.row * 100, w: GAP.width, h: 60 }
        : { x: c.lane * (lane + GAP.laneGap), y: c.row * 100, w: lane, h: 60 },
    ]),
  );
  return { rects, routes: flowRoutes(layout, rects, GAP) };
}
const box = (id: string, ...next: string[]): FlowBox => ({
  id,
  text: id,
  next: next.map((to) => ({ to, label: `${id}${to}` })),
});

it.each([
  [
    'a short and a long branch',
    [box('q', 'a', 'z'), box('a', 'b'), box('b', 'e'), box('z', 'e'), box('e')],
  ],
  ['a box that is skipped', [box('a', 'b', 'c'), box('b', 'c'), box('c')]],
  [
    'a skipped box beside another lane',
    [box('q', 'a', 'x'), box('a', 'b', 'c'), box('x', 'y'), box('b', 'c'), box('y', 'c'), box('c')],
  ],
  [
    'three branches',
    [box('q', 'a', 'b', 'c'), box('a', 'e'), box('b', 'd'), box('c', 'e'), box('d', 'e'), box('e')],
  ],
])('%s: no line runs through a box and every label has its own place', (_name, boxes) => {
  const { rects, routes } = draw(boxes);
  expect(routes).toHaveLength(boxes.flatMap((b) => b.next ?? []).length);
  for (const { points, key } of routes)
    for (let i = 1; i < points.length; i += 1) {
      const [[x0, y0], [x1, y1]] = [points[i - 1]!, points[i]!];
      for (const [id, r] of rects) {
        const inside =
          Math.max(x0, x1) > r.x &&
          Math.min(x0, x1) < r.x + r.w &&
          Math.max(y0, y1) > r.y &&
          Math.min(y0, y1) < r.y + r.h;
        expect(inside, `${key} through ${id}`).toBe(false);
      }
    }
  expect(new Set(routes.map((r) => r.labelAt.join())).size).toBe(routes.length);
});
