import {
  FLOW_KINDS,
  FLOW_SHAPES,
  type FlowBox,
  type FlowFields,
  type FlowKind,
  type FlowOriginal,
  type FlowPoint,
  type FlowShape,
} from './schema.js';

const LINE = '#000000';
const PAPER = '#FFFFFF';

/** Colours are user data and end up in styles, so only plain ones get through. */
export const FLOW_HEX = /^#[0-9a-f]{6}$/i;
const plain = (color: string | undefined): string | undefined =>
  color !== undefined && FLOW_HEX.test(color) ? color : undefined;

export interface FlowLook {
  shape: FlowShape;
  /** Missing: a plain box. */
  color?: string;
  colorTo?: string;
  textColor?: string;
  border: string;
  /** As a multiple of the usual line. */
  borderScale: number;
  dashed: boolean;
  align: 'left' | 'center';
  valign: 'top' | 'middle';
}

/** Blocks of common flow charts: start and end, decision, step, step with its own chart, ... */
const KINDS: Record<FlowKind, Partial<FlowLook>> = {
  terminal: { shape: 'pill', color: '#FFFC79' },
  decision: { shape: 'hexagon', color: '#FFFC79' },
  action: { color: '#76D6FF' },
  procedure: { shape: 'striped', color: '#76D6FF' },
  highlight: { color: '#FF9300', border: '#FFFB00', borderScale: 3.5 },
  parallel: { color: '#FFFB00', dashed: true, borderScale: 1.5 },
  info: { color: '#DDDDDD', align: 'left', valign: 'top' },
  reference: { shape: 'ellipse', color: '#FF9300' },
};

export const isFlowKind = (kind: string | undefined): kind is FlowKind =>
  (FLOW_KINDS as readonly (string | undefined)[]).includes(kind);
const isFlowShape = (shape: string | undefined): shape is FlowShape =>
  (FLOW_SHAPES as readonly (string | undefined)[]).includes(shape);

/** Look of a box: its block, changed by whatever the box says itself. */
export function flowLook(box: FlowBox): FlowLook {
  const kind = isFlowKind(box.kind) ? KINDS[box.kind] : {};
  const color = plain(box.color) ?? kind.color;
  const [colorTo, textColor] = [plain(box.colorTo), plain(box.textColor)];
  return {
    shape: isFlowShape(box.shape) ? box.shape : (kind.shape ?? 'rect'),
    ...(color === undefined ? {} : { color }),
    ...(colorTo === undefined ? {} : { colorTo }),
    ...(textColor === undefined ? {} : { textColor }),
    border: plain(box.border) ?? kind.border ?? LINE,
    borderScale: kind.borderScale ?? 1,
    dashed: box.dashed ?? kind.dashed ?? false,
    align: box.align ?? kind.align ?? 'center',
    valign: box.valign ?? kind.valign ?? 'middle',
  };
}

/** The sheet if the chart can be shown as in the original: every box has a place on it. */
export function flowSheet(fields: FlowFields): (FlowOriginal & { background: string }) | null {
  const { original, boxes } = fields;
  if (!original || !(original.w > 0 && original.h > 0)) return null;
  if (!boxes.every((b) => b.at && b.at.w > 0 && b.at.h > 0)) return null;
  return { ...original, background: plain(original.background) ?? PAPER };
}

export interface FlowRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Width of the points left and right of a hexagon. */
const hexagonDepth = ({ w, h }: FlowRect): number => Math.min(0.15 * w, 0.6 * h);
/** Width of the stripes of a `striped` box: the same on the whole sheet, however large the box. */
export const stripeWidth = ({ w }: FlowRect, sheetWidth: number): number =>
  Math.min(0.12 * w, 0.0156 * sheetWidth);

const ARC_STEPS = 12;
/** Quarter circles at the corners, clockwise from the top left. */
function roundCorners({ x, y, w, h }: FlowRect, rx: number, ry: number): FlowPoint[] {
  const corners: [cx: number, cy: number, from: number][] = [
    [x + rx, y + ry, Math.PI],
    [x + w - rx, y + ry, 1.5 * Math.PI],
    [x + w - rx, y + h - ry, 0],
    [x + rx, y + h - ry, 0.5 * Math.PI],
  ];
  return corners.flatMap(([cx, cy, from]) =>
    Array.from({ length: ARC_STEPS + 1 }, (_, i): FlowPoint => {
      const angle = from + (i / ARC_STEPS) * (Math.PI / 2);
      return [cx + rx * Math.cos(angle), cy + ry * Math.sin(angle)];
    }),
  );
}

/** Outline of a shape as corners, for drawing it and for ending lines exactly on it. */
export function flowOutline(
  shape: FlowShape,
  rect: FlowRect,
  corners?: readonly FlowPoint[],
): FlowPoint[] {
  const { x, y, w, h } = rect;
  switch (shape) {
    case 'pill': {
      const r = Math.min(w, h) / 2;
      return roundCorners(rect, r, r);
    }
    case 'rounded': {
      const r = Math.min(w, h) * 0.15;
      return roundCorners(rect, r, r);
    }
    case 'ellipse':
      return roundCorners(rect, w / 2, h / 2);
    case 'hexagon': {
      const d = hexagonDepth(rect);
      return [
        [x, y + h / 2],
        [x + d, y],
        [x + w - d, y],
        [x + w, y + h / 2],
        [x + w - d, y + h],
        [x + d, y + h],
      ];
    }
    case 'diamond':
      return [
        [x, y + h / 2],
        [x + w / 2, y],
        [x + w, y + h / 2],
        [x + w / 2, y + h],
      ];
    case 'polygon':
      if (corners && corners.length >= 3) {
        return corners.map(([px, py]): FlowPoint => [x + px * w, y + py * h]);
      }
      break;
    default:
  }
  return [
    [x, y],
    [x + w, y],
    [x + w, y + h],
    [x, y + h],
  ];
}

/** Where a straight line through `at`, across or down, meets the outline: first and last point. */
function crossings(
  outline: readonly FlowPoint[],
  axis: 0 | 1,
  at: number,
): [number, number] | null {
  const other = axis === 0 ? 1 : 0;
  const hits: number[] = [];
  outline.forEach((a, i) => {
    const b = outline[(i + 1) % outline.length]!;
    const [from, to] = [a[axis], b[axis]];
    if (at < Math.min(from, to) || at > Math.max(from, to)) return;
    if (from === to) hits.push(a[other], b[other]);
    else hits.push(a[other] + ((at - from) / (to - from)) * (b[other] - a[other]));
  });
  if (hits.length === 0) return null;
  // Not spread into Math.min: an imported polygon may have more corners than a call takes.
  return [hits.reduce((a, b) => Math.min(a, b)), hits.reduce((a, b) => Math.max(a, b))];
}

/** Tolerance for places measured by eye, as a share of the sheet. */
const SNAP = 0.012;

/**
 * Point on the edge of a box where a line from or to `toward` touches it. Lines run straight down
 * or across as long as `toward` lies above, below or beside the box, else to its middle.
 */
function touch(outline: readonly FlowPoint[], rect: FlowRect, toward: FlowPoint): FlowPoint {
  const [px, py] = toward;
  const insideX = px >= rect.x && px <= rect.x + rect.w;
  const insideY = py >= rect.y && py <= rect.y + rect.h;
  if (insideX && !insideY) {
    const hit = crossings(outline, 0, px);
    if (hit) return [px, py < rect.y ? hit[0] : hit[1]];
  }
  if (insideY && !insideX) {
    const hit = crossings(outline, 1, py);
    if (hit) return [px < rect.x ? hit[0] : hit[1], py];
  }
  const cx = rect.x + rect.w / 2;
  const cy = rect.y + rect.h / 2;
  if (Math.abs(px - cx) * rect.h > Math.abs(py - cy) * rect.w) {
    return [px < cx ? rect.x : rect.x + rect.w, cy];
  }
  return [cx, py < cy ? rect.y : rect.y + rect.h];
}

export interface FlowPath {
  key: string;
  points: FlowPoint[];
  color: string;
  /** Missing: the usual width. */
  width?: number;
  dashed: boolean;
  arrow: boolean;
  label: string;
  labelAt: FlowPoint;
}

/** Where a straight line can join two boxes: at the middle of one of them if possible. */
const overlap = (a: number, aw: number, b: number, bw: number): number | null => {
  const [from, to] = [Math.max(a, b), Math.min(a + aw, b + bw)];
  const middle = [a + aw / 2, b + bw / 2].find((m) => m > from && m < to);
  if (middle !== undefined) return middle;
  return to > from ? (from + to) / 2 : null;
};

/** Bends of a line nobody has drawn: straight if the boxes face each other, else one or two. */
function guessBends(a: FlowRect, b: FlowRect): FlowPoint[] {
  const [bx, by] = [b.x + b.w / 2, b.y + b.h / 2];
  const [ax, ay] = [a.x + a.w / 2, a.y + a.h / 2];
  const apart = b.y >= a.y + a.h || b.y + b.h <= a.y;
  if (apart) {
    const x = overlap(a.x, a.w, b.x, b.w);
    const y = b.y >= a.y + a.h ? (a.y + a.h + b.y) / 2 : (b.y + b.h + a.y) / 2;
    if (x !== null) return [[x, y]];
    return [
      [ax, y],
      [bx, y],
    ];
  }
  const y = overlap(a.y, a.h, b.y, b.h) ?? (ay + by) / 2;
  return [[bx > ax ? (a.x + a.w + b.x) / 2 : (b.x + b.w + a.x) / 2, y]];
}

const lengthOf = ([ax, ay]: FlowPoint, [bx, by]: FlowPoint) => Math.hypot(bx - ax, by - ay);

/** Middle of the first piece of the line that has room for a label. */
function labelPlace(points: readonly FlowPoint[], room: number): FlowPoint {
  const pieces = points.slice(1).map((p, i): [FlowPoint, FlowPoint] => [points[i]!, p]);
  const [a, b] =
    pieces.find(([p, q]) => lengthOf(p, q) >= room) ??
    pieces.reduce((best, p) => (lengthOf(...p) > lengthOf(...best) ? p : best));
  return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
}

/** Moves nearly straight pieces into line, so places read off a picture look exact. */
function straighten(points: readonly FlowPoint[], snap: number): FlowPoint[] {
  const out = points.map((p): FlowPoint => [...p]);
  for (let i = 1; i < out.length; i += 1) {
    const [a, b] = [out[i - 1]!, out[i]!];
    if (Math.abs(a[0] - b[0]) <= snap) b[0] = a[0];
    else if (Math.abs(a[1] - b[1]) <= snap) b[1] = a[1];
  }
  return out;
}

/** Lines of the original between the outlines of the boxes, loops included. */
export function flowPaths(
  boxes: readonly FlowBox[],
  sheet: FlowOriginal,
  linksOf: (index: number) => NonNullable<FlowBox['next']>,
): FlowPath[] {
  const byId = new Map(boxes.map((b) => [b.id, b]));
  const snap = Math.max(sheet.w, sheet.h) * SNAP;
  const outline = (box: FlowBox) => flowOutline(flowLook(box).shape, box.at!, box.points);
  return boxes.flatMap((box, i) =>
    linksOf(i).flatMap((link, n): FlowPath[] => {
      const target = byId.get(link.to);
      if (!box.at || !target?.at) return [];
      const via = link.via ?? (link.end ? [] : guessBends(box.at, target.at));
      const middle = straighten(link.end ? [...via, link.end] : via, snap);
      const first = middle[0] ?? [target.at.x + target.at.w / 2, target.at.y + target.at.h / 2];
      const last = middle.at(-1) ?? first;
      const points: FlowPoint[] = [
        touch(outline(box), box.at, first),
        ...middle,
        ...(link.end ? [] : [touch(outline(target), target.at, last)]),
      ];
      const label = link.label?.trim() ?? '';
      return [
        {
          key: `${box.id}>${String(n)}`,
          points,
          color: plain(link.color) ?? LINE,
          ...(link.width === undefined ? {} : { width: link.width }),
          dashed: link.dashed ?? false,
          arrow: link.arrow ?? true,
          label,
          labelAt: link.labelAt ?? labelPlace(points, snap * 3),
        },
      ];
    }),
  );
}

/** Lines of the sheet that belong to no way. */
export function flowSheetLines(sheet: FlowOriginal): Omit<FlowPath, 'label' | 'labelAt'>[] {
  return (sheet.lines ?? []).map((l, i) => ({
    key: `line-${String(i)}`,
    points: l.points,
    color: plain(l.color) ?? LINE,
    ...(l.width === undefined ? {} : { width: l.width }),
    dashed: l.dashed ?? false,
    arrow: l.arrow ?? false,
  }));
}
