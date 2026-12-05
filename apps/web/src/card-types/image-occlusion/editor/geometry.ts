import type { PanZoom } from '../panZoom';

export interface Size {
  width: number;
  height: number;
}

/** Radius in screen px within which a tap counts as hitting an existing polygon point. */
export const SNAP_RADIUS = 18;

/**
 * Relative image coordinates (0..1) of a pointer position inside the stage. The view
 * (zoom, pan) only changes how the image is shown, never what is stored.
 */
export function toRelative(
  pos: { x: number; y: number },
  view: PanZoom,
  size: Size,
): { x: number; y: number } {
  const clamp = (n: number): number => Math.min(1, Math.max(0, n));
  return {
    x: clamp((pos.x - view.x) / view.scale / size.width),
    y: clamp((pos.y - view.y) / view.scale / size.height),
  };
}

export type PolygonTap = 'add' | 'close' | 'ignore';

/**
 * What a tap at `point` does to a polygon being drawn: a tap on the first point closes it
 * (from three points on), a second tap on the last point (double tap) closes too, everything
 * else adds a point. Distances are measured in screen px.
 */
export function polygonTap(
  points: readonly (readonly [number, number])[],
  point: { x: number; y: number },
  view: PanZoom,
  size: Size,
): PolygonTap {
  const near = (p: readonly [number, number] | undefined): boolean =>
    p !== undefined &&
    Math.hypot(
      (p[0] - point.x) * size.width * view.scale,
      (p[1] - point.y) * size.height * view.scale,
    ) <= SNAP_RADIUS;
  if (points.length >= 3 && near(points[0])) return 'close';
  if (points.length >= 1 && near(points[points.length - 1])) {
    return points.length >= 3 ? 'close' : 'ignore';
  }
  return 'add';
}

/** Outline colour of a group: stable per group id, from a fixed palette. */
const GROUP_COLORS = ['#2563eb', '#16a34a', '#9333ea', '#dc2626', '#0891b2', '#ca8a04'] as const;

export function groupColor(groupId: string): string {
  let hash = 0;
  for (const ch of groupId) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  return GROUP_COLORS[hash % GROUP_COLORS.length] as string;
}
