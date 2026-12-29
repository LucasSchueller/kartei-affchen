import type { FlowLayout } from '@kartei/card-types';

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Route {
  key: string;
  /** Corners of the line, from the lower edge of a box to the upper edge of another. */
  points: [number, number][];
  label: string;
  /** Middle of the label. */
  labelAt: [number, number];
}

/** Space between a box and the horizontal part of a line. */
const STUB = 14;

/**
 * Lines of a flow chart around its boxes. Lines to the next row bend in the space between the
 * rows; longer ones run down a free lane, or between two lanes, so they never cross a box.
 */
export function flowRoutes(
  layout: FlowLayout,
  rects: ReadonlyMap<string, Rect>,
  board: { width: number; laneGap: number; rowGap: number },
): Route[] {
  const cells = new Map(layout.cells.map((c) => [c.id, c]));
  const laneWidth = (board.width - (layout.lanes - 1) * board.laneGap) / layout.lanes;
  const laneMiddle = (lane: number) => lane * (laneWidth + board.laneGap) + laneWidth / 2;
  const ways = (id: string, end: 'from' | 'to') => layout.edges.filter((e) => e[end] === id).length;
  const isFree = (lane: number, above: number, below: number) =>
    !layout.cells.some((c) => c.lane === lane && c.row > above && c.row < below);

  return layout.edges.flatMap((edge) => {
    const [a, b] = [rects.get(edge.from), rects.get(edge.to)];
    const [from, to] = [cells.get(edge.from), cells.get(edge.to)];
    if (!a || !b || !from || !to) return [];
    const start: [number, number] = [a.x + a.w / 2, a.y + a.h];
    const end: [number, number] = [b.x + b.w / 2, b.y];
    const route = (via: [number, number][], labelAt: [number, number]): Route => ({
      key: `${edge.from}>${edge.to}`,
      points: [start, ...via, end],
      label: edge.label,
      labelAt,
    });
    if (to.row === from.row + 1) {
      // Ways that split bend early, ways that meet bend late: the label then stands on its own line.
      const meets = ways(edge.to, 'to') > 1 && ways(edge.from, 'from') === 1;
      const y = meets ? end[1] - STUB : start[1] + STUB;
      return route(
        [
          [start[0], y],
          [end[0], y],
        ],
        meets ? [start[0], (start[1] + y) / 2] : [end[0], (y + end[1]) / 2],
      );
    }
    const beside =
      from.lane > 0 || layout.lanes === 1
        ? from.lane * (laneWidth + board.laneGap) - board.laneGap / 2
        : laneWidth + board.laneGap / 2;
    const x = isFree(from.lane, from.row, to.row)
      ? laneMiddle(from.lane)
      : isFree(to.lane, from.row, to.row)
        ? laneMiddle(to.lane)
        : beside;
    const [top, bottom] = [start[1] + STUB, end[1] - STUB];
    return route(
      [
        [start[0], top],
        [x, top],
        [x, bottom],
        [end[0], bottom],
      ],
      [x, start[1] + (STUB + board.rowGap) / 2],
    );
  });
}
