import { polygonBounds, type Mask } from '@kartei/card-types';

/** A shape in source coordinates (pixels or fractions), before any transform. */
export type Primitive =
  | { kind: 'rect'; x: number; y: number; w: number; h: number }
  | { kind: 'ellipse'; cx: number; cy: number; rx: number; ry: number }
  | { kind: 'polygon'; points: [number, number][] };

/** Affine transform `[a, b, c, d, e, f]`: x' = a·x + c·y + e, y' = b·x + d·y + f (SVG order). */
export type Affine = readonly [number, number, number, number, number, number];

export const IDENTITY: Affine = [1, 0, 0, 1, 0, 0];

/** `m · n`: applies `n` first, then `m`. */
export function multiply(m: Affine, n: Affine): Affine {
  const [a, b, c, d, e, f] = m;
  const [a2, b2, c2, d2, e2, f2] = n;
  return [
    a * a2 + c * b2,
    b * a2 + d * b2,
    a * c2 + c * d2,
    b * c2 + d * d2,
    a * e2 + c * f2 + e,
    b * e2 + d * f2 + f,
  ];
}

export function rotation(deg: number, cx = 0, cy = 0): Affine {
  const r = (deg * Math.PI) / 180;
  const cos = Math.cos(r);
  const sin = Math.sin(r);
  return multiply(multiply([1, 0, 0, 1, cx, cy], [cos, sin, -sin, cos, 0, 0]), [
    1,
    0,
    0,
    1,
    -cx,
    -cy,
  ]);
}

const apply = (m: Affine, x: number, y: number): [number, number] => [
  m[0] * x + m[2] * y + m[4],
  m[1] * x + m[3] * y + m[5],
];

/** Points of a rotated ellipse (ADR 0010 section 4: 32 points). */
const ELLIPSE_POINTS = 32;
/** Masks smaller than this (as a fraction of the image side) are dropped as accidental. */
const MIN_SIZE = 1e-4;

export interface MaskGeometry {
  shape: Mask['shape'];
  x: number;
  y: number;
  w: number;
  h: number;
  points?: [number, number][];
}

export interface GeometryResult {
  geometry: MaskGeometry | null;
  /** The shape was rotated or skewed and became a polygon. */
  rotated: boolean;
  /** At least one coordinate lay outside the image and was clamped. */
  clamped: boolean;
}

const EPS = 1e-6;

/**
 * Turns a primitive into mask geometry relative to the image (0..1): transform `m`, then divide
 * by `width`/`height`. Axis-aligned transforms keep rectangles and ellipses; rotation or shear
 * turns them into polygons. Coordinates are clamped to the image; `null` if nothing is left.
 */
export function toMaskGeometry(
  p: Primitive,
  m: Affine,
  width: number,
  height: number,
): GeometryResult {
  let clamped = false;
  const clamp = (v: number): number => {
    if (v < -EPS || v > 1 + EPS) clamped = true;
    return Math.min(1, Math.max(0, v));
  };
  // Rounded to 1e-6 (Anki itself keeps four digits): no float noise in stored data.
  const round = (v: number) => Math.round(v * 1e6) / 1e6;
  const nx = (v: number) => round(clamp(v / width));
  const ny = (v: number) => round(clamp(v / height));
  const axisAligned = Math.abs(m[1]) < EPS && Math.abs(m[2]) < EPS;

  let geometry: MaskGeometry | null;
  let rotated = false;
  if (p.kind === 'polygon' || !axisAligned) {
    rotated = p.kind !== 'polygon';
    const source: [number, number][] =
      p.kind === 'polygon'
        ? p.points
        : p.kind === 'rect'
          ? [
              [p.x, p.y],
              [p.x + p.w, p.y],
              [p.x + p.w, p.y + p.h],
              [p.x, p.y + p.h],
            ]
          : Array.from({ length: ELLIPSE_POINTS }, (_, i) => {
              const t = (2 * Math.PI * i) / ELLIPSE_POINTS;
              return [p.cx + p.rx * Math.cos(t), p.cy + p.ry * Math.sin(t)] as [number, number];
            });
    const points = source.map(([x, y]) => {
      const [tx, ty] = apply(m, x, y);
      return [nx(tx), ny(ty)] as [number, number];
    });
    const box = polygonBounds(points);
    geometry = { shape: 'polygon', ...box, points };
    if (points.length < 3) geometry = null;
  } else {
    // Axis-aligned: the transformed box stays a box (negative scales flip it).
    const [x0, y0, x1, y1] =
      p.kind === 'rect'
        ? [p.x, p.y, p.x + p.w, p.y + p.h]
        : [p.cx - p.rx, p.cy - p.ry, p.cx + p.rx, p.cy + p.ry];
    const [ax, ay] = apply(m, x0, y0);
    const [bx, by] = apply(m, x1, y1);
    const left = nx(Math.min(ax, bx));
    const top = ny(Math.min(ay, by));
    const right = nx(Math.max(ax, bx));
    const bottom = ny(Math.max(ay, by));
    geometry = { shape: p.kind, x: left, y: top, w: right - left, h: bottom - top };
  }
  if (geometry && (geometry.w < MIN_SIZE || geometry.h < MIN_SIZE)) geometry = null;
  return { geometry, rotated, clamped };
}
