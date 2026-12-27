import { stripHighlights } from '@kartei/content';
import type { MatchAssignment, MatchPair } from '@kartei/card-types';

export interface Point {
  x: number;
  y: number;
}

export function without(assigned: MatchAssignment, leftId: string): MatchAssignment {
  return Object.fromEntries(Object.entries(assigned).filter(([l]) => l !== leftId));
}

/** Joins two sides. An answer belongs to one term at a time, so it leaves the one it had. */
export function withPair(
  assigned: MatchAssignment,
  leftId: string,
  rightId: string,
): MatchAssignment {
  const rest = Object.entries(assigned).filter(([l, r]) => l !== leftId && r !== rightId);
  return Object.fromEntries([...rest, [leftId, rightId]]);
}

/** The next term without an answer after `from`, starting over at the top. */
export function nextOpen(
  pairs: readonly MatchPair[],
  assigned: MatchAssignment,
  from?: string,
): string | undefined {
  const at = pairs.findIndex((p) => p.id === from);
  return [...pairs.slice(at + 1), ...pairs.slice(0, at + 1)].find(
    (p) => assigned[p.id] === undefined,
  )?.id;
}

/** Line between two plugs; leaves and arrives sideways, so crossing lines stay apart. */
export function curve(from: Point, to: Point): string {
  const bend = Math.max(12, (to.x - from.x) / 2);
  return `M ${from.x} ${from.y} C ${from.x + bend} ${from.y} ${to.x - bend} ${to.y} ${to.x} ${to.y}`;
}

/**
 * Share of the width for the terms. The side with the longer texts gets more room, so the rows
 * stay low on a phone.
 */
export function columnShare(pairs: readonly MatchPair[]): number {
  const longest = (side: 'left' | 'right') => Math.max(1, ...pairs.map((p) => p[side].length));
  const left = Math.sqrt(longest('left'));
  const share = left / (left + Math.sqrt(longest('right')));
  return Math.round(Math.min(0.6, Math.max(0.4, share)) * 100) / 100;
}

/** Markdown as plain words for a screen reader: no emphasis marks, links and pictures by name. */
export function spokenText(markdown: string): string {
  return stripHighlights(markdown)
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[*_`]/g, '')
    .trim();
}
