import { maskContains, type Box, type Mask } from './schema.js';

/** RGBA pixels of a picture, as `ImageData` has them. */
export interface Pixels {
  data: Uint8ClampedArray | Uint8Array;
  width: number;
  height: number;
}

/** A filled box of a flow chart; coordinates are relative (0..1) to the picture. */
export interface FoundBox extends Box {
  shape: 'rect' | 'ellipse' | 'polygon';
  points?: Array<[number, number]>;
  /** Fill colour as `#rrggbb`; missing for white boxes. */
  color?: string;
}

/**
 * Neighbouring pixels of one surface differ less than this. The first value suits most pictures;
 * the second, stricter one finds pale boxes with a soft edge that ran into the paper.
 */
const STEPS = [8, 4] as const;
/** A surface may drift this far from its first pixel (uneven light in photos). */
const DRIFT = 60;
const MIN_AREA = 0.0008;
const MAX_AREA = 0.25;
const MIN_SIDE = 0.012;
/** Share of the outline a box must fill; letters and gaps between arrows fill less. */
const MIN_SOLIDITY = 0.92;
/** At or above this in every channel a colour counts as white paper. */
const WHITE = 232;

type Point = [number, number];

interface Region {
  id: number;
  /** Own pixels, without the writing inside. */
  count: number;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  sum: [number, number, number];
}

/** Light 3 x 3 blur: takes the grain out of photos. */
function smooth({ data, width, height }: Pixels): Uint8Array {
  const rows = new Uint16Array(width * height * 3);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const l = (y * width + Math.max(0, x - 1)) * 4;
      const c = (y * width + x) * 4;
      const r = (y * width + Math.min(width - 1, x + 1)) * 4;
      const o = (y * width + x) * 3;
      for (let k = 0; k < 3; k++) {
        rows[o + k] = (data[l + k] as number) + (data[c + k] as number) + (data[r + k] as number);
      }
    }
  }
  const out = new Uint8Array(width * height * 3);
  for (let y = 0; y < height; y++) {
    const up = Math.max(0, y - 1) * width * 3;
    const mid = y * width * 3;
    const down = Math.min(height - 1, y + 1) * width * 3;
    for (let i = 0; i < width * 3; i++) {
      out[mid + i] =
        ((rows[up + i] as number) + (rows[mid + i] as number) + (rows[down + i] as number)) / 9;
    }
  }
  return out;
}

/** Splits the picture into surfaces of (slowly changing) equal colour. */
function surfaces(rgb: Uint8Array, width: number, height: number, step: number) {
  const labels = new Int32Array(width * height);
  const stack = new Int32Array(width * height);
  const regions: Region[] = [];
  const far = (a: number, b: number, limit: number): boolean =>
    Math.abs((rgb[a] as number) - (rgb[b] as number)) > limit ||
    Math.abs((rgb[a + 1] as number) - (rgb[b + 1] as number)) > limit ||
    Math.abs((rgb[a + 2] as number) - (rgb[b + 2] as number)) > limit;
  for (let start = 0; start < labels.length; start++) {
    if (labels[start] !== 0) continue;
    const id = regions.length + 1;
    const region: Region = {
      id,
      count: 0,
      x0: width,
      y0: height,
      x1: 0,
      y1: 0,
      sum: [0, 0, 0],
    };
    let top = 0;
    stack[top++] = start;
    labels[start] = id;
    while (top > 0) {
      const p = stack[--top] as number;
      const x = p % width;
      const y = (p - x) / width;
      const c = p * 3;
      region.count++;
      region.x0 = Math.min(region.x0, x);
      region.x1 = Math.max(region.x1, x);
      region.y0 = Math.min(region.y0, y);
      region.y1 = Math.max(region.y1, y);
      region.sum[0] += rgb[c] as number;
      region.sum[1] += rgb[c + 1] as number;
      region.sum[2] += rgb[c + 2] as number;
      const visit = (q: number): void => {
        if (labels[q] !== 0 || far(c, q * 3, step) || far(start * 3, q * 3, DRIFT)) return;
        labels[q] = id;
        stack[top++] = q;
      };
      if (x > 0) visit(p - 1);
      if (x < width - 1) visit(p + 1);
      if (y > 0) visit(p - width);
      if (y < height - 1) visit(p + width);
    }
    regions.push(region);
  }
  return { labels, regions };
}

function cross(o: Point, a: Point, b: Point): number {
  return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
}

/** First and last pixel of each row of a surface: enough for its convex outline. */
function rowEnds(labels: Int32Array, width: number, r: Region): Point[] {
  const points: Point[] = [];
  for (let y = r.y0; y <= r.y1; y++) {
    let first = -1;
    let last = -1;
    for (let x = r.x0; x <= r.x1; x++) {
      if (labels[y * width + x] !== r.id) continue;
      if (first < 0) first = x;
      last = x;
    }
    if (first < 0) continue;
    points.push([first, y], [last + 1, y], [first, y + 1], [last + 1, y + 1]);
  }
  return points;
}

function hullOf(cloud: readonly Point[]): Point[] {
  const points = [...cloud].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const half = (list: Point[]): Point[] => {
    const out: Point[] = [];
    for (const p of list) {
      while (
        out.length >= 2 &&
        cross(out[out.length - 2] as Point, out[out.length - 1] as Point, p) <= 0
      ) {
        out.pop();
      }
      out.push(p);
    }
    out.pop();
    return out;
  };
  return [...half(points), ...half([...points].reverse())];
}

function areaOf(points: readonly Point[]): number {
  let sum = 0;
  points.forEach(([x, y], i) => {
    const [nx, ny] = points[(i + 1) % points.length] as Point;
    sum += x * ny - nx * y;
  });
  return Math.abs(sum) / 2;
}

/** Drops corners that hardly change the outline until at most `max` are left. */
function simplify(points: Point[], tolerance: number, max: number): Point[] {
  const out = [...points];
  for (;;) {
    let best = -1;
    let least = Infinity;
    out.forEach((p, i) => {
      const before = out[(i + out.length - 1) % out.length] as Point;
      const after = out[(i + 1) % out.length] as Point;
      const loss = Math.abs(cross(before, p, after)) / 2;
      if (loss < least) {
        least = loss;
        best = i;
      }
    });
    if (out.length <= 4 || (least > tolerance && out.length <= max)) return out;
    out.splice(best, 1);
  }
}

function hex(color: readonly number[]): string {
  return `#${color.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;
}

interface Candidate {
  region: Region;
  hull: Point[];
  area: number;
  color: [number, number, number];
}

function toBox({ hull, area, color, region }: Candidate, width: number, height: number): FoundBox {
  // One pixel more on each side: reaches the outline of the box, so no writing shows at the edge.
  const x0 = Math.max(0, region.x0 - 1);
  const y0 = Math.max(0, region.y0 - 1);
  const x1 = Math.min(width, region.x1 + 2);
  const y1 = Math.min(height, region.y1 + 2);
  const box: Box = {
    x: x0 / width,
    y: y0 / height,
    w: (x1 - x0) / width,
    h: (y1 - y0) / height,
  };
  const fill = color.every((v) => v >= WHITE) ? {} : { color: hex(color) };
  const bw = region.x1 + 1 - region.x0;
  const bh = region.y1 + 1 - region.y0;
  const share = area / (bw * bh);
  const reach = Math.max(2.5, Math.min(bw, bh) * 0.07);
  const corners: Point[] = [
    [region.x0, region.y0],
    [region.x1 + 1, region.y0],
    [region.x0, region.y1 + 1],
    [region.x1 + 1, region.y1 + 1],
  ];
  const square = corners.every(([cx, cy]) =>
    hull.some(([x, y]) => Math.hypot(x - cx, y - cy) <= reach),
  );
  if (share >= 0.95 && square) return { shape: 'rect', ...box, ...fill };
  const cx = region.x0 + bw / 2;
  const cy = region.y0 + bh / 2;
  const onEllipse = hull.every(([x, y]) => {
    const d = Math.hypot((x - cx) / (bw / 2), (y - cy) / (bh / 2));
    return d > 0.93 && d < 1.07;
  });
  if (onEllipse) return { shape: 'ellipse', ...box, ...fill };
  const outline = simplify(hull, area * 0.0015, 20).map(([x, y]): Point => {
    const d = Math.hypot(x - cx, y - cy) || 1;
    const grow = (v: number, c: number, max: number): number =>
      Math.min(max, Math.max(0, v + (v - c) / d));
    return [grow(x, cx, width) / width, grow(y, cy, height) / height];
  });
  const xs = outline.map((p) => p[0]);
  const ys = outline.map((p) => p[1]);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return {
    shape: 'polygon',
    x,
    y,
    w: Math.max(...xs) - x,
    h: Math.max(...ys) - y,
    points: outline,
    ...fill,
  };
}

function boxesAt(rgb: Uint8Array, width: number, height: number, step: number): FoundBox[] {
  const total = width * height;
  const { labels, regions } = surfaces(rgb, width, height, step);
  const minSide = Math.max(6, MIN_SIDE * Math.min(width, height));
  let paper = regions[0] as Region;
  for (const r of regions) if (r.count > paper.count) paper = r;
  const mean = (r: Region): [number, number, number] => [
    r.sum[0] / r.count,
    r.sum[1] / r.count,
    r.sum[2] / r.count,
  ];
  // Light is uneven in photos, so a box is compared with the paper right around it.
  const paperAround = (r: Region): [number, number, number] => {
    const sum: [number, number, number] = [0, 0, 0];
    let n = 0;
    const gap = 6;
    const add = (x: number, y: number): void => {
      if (x < 0 || y < 0 || x >= width || y >= height) return;
      if (labels[y * width + x] !== paper.id) return;
      for (let k = 0; k < 3; k++)
        sum[k] = (sum[k] as number) + (rgb[(y * width + x) * 3 + k] as number);
      n++;
    };
    for (let x = r.x0; x <= r.x1; x++) {
      add(x, r.y0 - gap);
      add(x, r.y1 + gap);
    }
    for (let y = r.y0; y <= r.y1; y++) {
      add(r.x0 - gap, y);
      add(r.x1 + gap, y);
    }
    return n === 0 ? mean(paper) : [sum[0] / n, sum[1] / n, sum[2] / n];
  };

  const found: Candidate[] = [];
  let title = 0;
  for (const region of regions) {
    const bw = region.x1 + 1 - region.x0;
    const bh = region.y1 + 1 - region.y0;
    const boxShare = (bw * bh) / total;
    if (region === paper || boxShare < MIN_AREA || boxShare > MAX_AREA) continue;
    if (bw < minSide || bh < minSide || bh > bw * 5) continue;
    if (region.x0 === 0 || region.y0 === 0 || region.x1 === width - 1 || region.y1 === height - 1) {
      continue;
    }
    // Cheap test first: a frame or a letter covers little of its own box.
    if (region.count < bw * bh * 0.35) continue;
    const hull = hullOf(rowEnds(labels, width, region));
    const area = areaOf(hull);
    if (region.count < area * 0.45) continue;
    const color = mean(region);
    const around = paperAround(region);
    const isPaper = color.every((v, i) => Math.abs(v - (around[i] as number)) < 18);
    if (bw > width * 0.5 && region.y0 < height * 0.15 && isPaper) {
      title = Math.max(title, region.y1);
      continue;
    }
    if (outlineFill(labels, width, region, hull) < MIN_SOLIDITY) continue;
    // White fields between arrows look like boxes; real white boxes have writing inside.
    if (isPaper && (area / (bw * bh) < 0.9 || region.count > area * 0.985)) continue;
    found.push({ region, hull, area, color });
  }
  return found
    .filter((c) => (c.region.y0 + c.region.y1) / 2 > title)
    .filter(
      (c) =>
        !found.some(
          (o) =>
            o !== c &&
            o.area > c.area &&
            o.region.x0 <= c.region.x0 &&
            o.region.y0 <= c.region.y0 &&
            o.region.x1 >= c.region.x1 &&
            o.region.y1 >= c.region.y1,
        ),
    )
    .map((c) => toBox(c, width, height));
}

/**
 * Finds the filled boxes of a flow chart (rectangles, hexagons, pills, circles) without any
 * network or model. Works on screenshots and on photos with a colour cast or a slight slant.
 * The page title stays free: a very wide box at the top and what stands beside it.
 */
export function findBoxes(pixels: Pixels): FoundBox[] {
  const { width, height } = pixels;
  if (width < 8 || height < 8) return [];
  const rgb = smooth(pixels);
  const out: FoundBox[] = [];
  for (const step of STEPS) {
    for (const box of boxesAt(rgb, width, height, step)) {
      if (!out.some((o) => overlap(o, box) > 0)) out.push(box);
    }
  }
  return joinHalves(out);
}

/** A line of text from edge to edge cuts a round box in two: puts the halves together again. */
function joinHalves(boxes: readonly FoundBox[]): FoundBox[] {
  const out: FoundBox[] = [];
  for (const box of [...boxes].sort((a, b) => a.y - b.y)) {
    const at = out.findIndex(
      (o) =>
        o.points !== undefined &&
        box.points !== undefined &&
        o.color !== undefined &&
        box.color !== undefined &&
        sameColor(o.color, box.color) &&
        Math.abs(box.y - (o.y + o.h)) < 0.35 * Math.max(o.h, box.h) &&
        Math.abs(o.x - box.x) < 0.1 * box.w &&
        Math.abs(o.x + o.w - box.x - box.w) < 0.1 * box.w,
    );
    const half = out[at];
    if (!half) {
      out.push(box);
      continue;
    }
    const points = hullOf([...(half.points ?? []), ...(box.points ?? [])]);
    const x = Math.min(half.x, box.x);
    out[at] = {
      ...half,
      points,
      x,
      w: Math.max(half.x + half.w, box.x + box.w) - x,
      h: box.y + box.h - half.y,
    };
  }
  return out;
}

function sameColor(a: string, b: string): boolean {
  return [1, 3, 5].every(
    (i) => Math.abs(parseInt(a.slice(i, i + 2), 16) - parseInt(b.slice(i, i + 2), 16)) < 12,
  );
}

function overlap(a: Box, b: Box): number {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return w > 0.004 && h > 0.004 ? w * h : 0;
}

/** How closely the left and right edge of a surface follow its convex outline (1 = exactly). */
function outlineFill(labels: Int32Array, width: number, r: Region, hull: Point[]): number {
  let span = 0;
  for (let y = r.y0; y <= r.y1; y++) {
    let first = -1;
    let last = -1;
    for (let x = r.x0; x <= r.x1; x++) {
      if (labels[y * width + x] !== r.id) continue;
      if (first < 0) first = x;
      last = x;
    }
    if (first >= 0) span += last + 1 - first;
  }
  return span / Math.max(1, areaOf(hull));
}

/**
 * Reading order of a flow chart: from top to bottom. Among boxes at the same height the one that
 * continues the column right above comes first, then the branches by their distance from it.
 * Without such a column it goes from left to right.
 */
export function readingOrder<T extends Box>(boxes: readonly T[]): T[] {
  const middle = (b: Box): number => b.x + b.w / 2;
  const rows: T[][] = [];
  for (const box of [...boxes].sort((a, b) => a.y + a.h / 2 - (b.y + b.h / 2))) {
    const row = rows.at(-1);
    const first = row?.[0];
    const y = box.y + box.h / 2;
    if (row && first && y - (first.y + first.h / 2) < Math.min(first.h, box.h) / 2) row.push(box);
    else rows.push([box]);
  }
  const out: T[] = [];
  for (const row of rows) {
    const gapAbove = (box: T): number =>
      Math.min(
        1,
        ...out
          .filter((o) => Math.abs(middle(o) - middle(box)) < 0.05)
          .map((o) => box.y - (o.y + o.h)),
      );
    row.sort((a, b) => a.x - b.x);
    let start = row[0] as T;
    for (const box of row) if (gapAbove(box) < gapAbove(start) - 0.02) start = box;
    out.push(
      ...row.sort(
        (a, b) => Math.abs(middle(a) - middle(start)) - Math.abs(middle(b) - middle(start)),
      ),
    );
  }
  return out;
}

export interface Ground {
  color: [number, number, number];
  /** Share of the area in this colour. */
  share: number;
  /** Whether something written stands on the colour (and does not run over the edge). */
  writing: boolean;
}

/** A plain box counts as a rectangle. */
type Area = Box & Partial<Pick<Mask, 'shape' | 'points'>>;

/** The colour below a mask and whether writing stands on it; only the shape itself counts. */
export function groundOf({ data, width, height }: Pixels, box: Area): Ground | undefined {
  // A little inside: a mask often ends on the outline of its box, and that is no writing.
  const inset = Math.min(3, Math.floor(Math.min(box.w * width, box.h * height) / 6));
  const x0 = Math.max(0, Math.floor(box.x * width) + inset);
  const y0 = Math.max(0, Math.floor(box.y * height) + inset);
  const x1 = Math.min(width, Math.ceil((box.x + box.w) * width) - inset);
  const y1 = Math.min(height, Math.ceil((box.y + box.h) * height) - inset);
  if (x1 <= x0 || y1 <= y0) return undefined;
  const shape = box.shape ?? 'rect';
  // Corners outside of an ellipse or a polygon are paper. The shape is drawn in like the box.
  const shrinkX = 1 - (2 * (inset + 1)) / (box.w * width);
  const shrinkY = 1 - (2 * (inset + 1)) / (box.h * height);
  const mask = { ...box, id: '', shape };
  const middle = [box.x + box.w / 2, box.y + box.h / 2] as const;
  const counts = (x: number, y: number): boolean => {
    if (x < x0 || y < y0 || x >= x1 || y >= y1) return false;
    if (shape === 'rect') return true;
    if (shrinkX <= 0 || shrinkY <= 0) return false;
    return maskContains(
      mask,
      middle[0] + ((x + 0.5) / width - middle[0]) / shrinkX,
      middle[1] + ((y + 0.5) / height - middle[1]) / shrinkY,
    );
  };
  const columns = x1 - x0;
  const area = new Uint8Array(columns * (y1 - y0));
  let total = 0;
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      if (!counts(x, y)) continue;
      area[(y - y0) * columns + x - x0] = 1;
      total++;
    }
  }
  if (total === 0) return undefined;
  const inArea = (x: number, y: number) =>
    x >= x0 && x < x1 && y >= y0 && y < y1 && area[(y - y0) * columns + x - x0] === 1;
  const bins = new Map<number, [number, number, number, number]>();
  const at = (x: number, y: number, k: number) => data[(y * width + x) * 4 + k] as number;
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      if (!inArea(x, y)) continue;
      const r = at(x, y, 0);
      const g = at(x, y, 1);
      const b = at(x, y, 2);
      const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
      const bin = bins.get(key);
      if (bin) {
        bin[0]++;
        bin[1] += r;
        bin[2] += g;
        bin[3] += b;
      } else bins.set(key, [1, r, g, b]);
    }
  }
  let top: [number, number, number, number] = [0, 0, 0, 0];
  for (const bin of bins.values()) if (bin[0] > top[0]) top = bin;
  const color: [number, number, number] = [top[1] / top[0], top[2] / top[0], top[3] / top[0]];
  let same = 0;
  let ink = 0;
  let edge = 0;
  let edgeInk = 0;
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      if (!inArea(x, y)) continue;
      let d = 0;
      for (let k = 0; k < 3; k++) d = Math.max(d, Math.abs(at(x, y, k) - (color[k] as number)));
      const isInk = d > 70;
      if (d < 40) same++;
      if (isInk) ink++;
      if (!inArea(x - 1, y) || !inArea(x + 1, y) || !inArea(x, y - 1) || !inArea(x, y + 1)) {
        edge++;
        if (isInk) edgeInk++;
      }
    }
  }
  const share = same / total;
  return {
    color,
    share,
    writing: share > 0.5 && ink / total > 0.01 && edgeInk / Math.max(1, edge) < 0.12,
  };
}

/**
 * Splits a box with several lines into one box per line. The first line stays free as the heading,
 * unless it has a bullet point itself. Bullet points stay free, too. Fewer than three lines:
 * nothing to split.
 */
export function splitLines(pixels: Pixels, box: Box): Box[] {
  const ground = groundOf(pixels, box);
  if (!ground || ground.share < 0.5) return [];
  const { data, width, height } = pixels;
  const inset = 2;
  const x0 = Math.floor(box.x * width) + inset;
  const y0 = Math.floor(box.y * height) + inset;
  const x1 = Math.ceil((box.x + box.w) * width) - inset;
  const y1 = Math.ceil((box.y + box.h) * height) - inset;
  const ink = (x: number, y: number): boolean => {
    const i = (y * width + x) * 4;
    return ground.color.some((v, k) => Math.abs((data[i + k] as number) - v) > 60);
  };
  const lines: Array<{ top: number; bottom: number }> = [];
  for (let y = y0; y < y1; y++) {
    let any = false;
    for (let x = x0; x < x1 && !any; x++) any = ink(x, y);
    const last = lines.at(-1);
    if (!any) continue;
    if (last && y - last.bottom <= 1) last.bottom = y;
    else lines.push({ top: y, bottom: y });
  }
  // Dots on letters and underlines are too flat to be a line of their own: they join a neighbour.
  const tall = Math.max(0, ...lines.map((l) => l.bottom - l.top + 1));
  const real = lines.filter((l) => l.bottom - l.top + 1 >= tall * 0.45);
  if (real.length < 3) return [];
  const first = real[0] as { top: number; bottom: number };
  const skip = afterBullet(ink, x0, x1, first.top, first.bottom) > x0 ? 0 : 1;
  return real.slice(skip).map((line, i) => {
    const before = real[i + skip - 1];
    const after = real[i + skip + 1];
    const top = before ? Math.ceil((before.bottom + line.top) / 2) : Math.max(y0, line.top - 3);
    const bottom = after ? Math.ceil((line.bottom + after.top) / 2) : Math.min(y1, line.bottom + 3);
    const start = afterBullet(ink, x0, x1, line.top, line.bottom);
    return {
      x: start / width,
      y: top / height,
      w: (x1 - start) / width,
      h: (bottom - top) / height,
    };
  });
}

/** First column after a leading bullet point (a small blob followed by a clear gap). */
function afterBullet(
  ink: (x: number, y: number) => boolean,
  x0: number,
  x1: number,
  top: number,
  bottom: number,
): number {
  const column = (x: number): boolean => {
    for (let y = top; y <= bottom; y++) if (ink(x, y)) return true;
    return false;
  };
  const size = bottom - top + 1;
  let x = x0;
  while (x < x1 && !column(x)) x++;
  const blob = x;
  while (x < x1 && column(x)) x++;
  const end = x;
  while (x < x1 && !column(x)) x++;
  const isBullet = end - blob <= size * 0.7 && x - end >= size * 0.5 && x < x1;
  return isBullet ? Math.floor((end + x) / 2) : x0;
}

/** The smallest found box that contains a relative point. */
export function boxAt(boxes: readonly FoundBox[], x: number, y: number): FoundBox | undefined {
  return boxes
    .filter((b) => x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h)
    .sort((a, b) => a.w * a.h - b.w * b.h)[0];
}
