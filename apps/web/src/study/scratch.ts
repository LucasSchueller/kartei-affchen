/** Pure drawing logic of the scratch pad. Strokes are never stored. */
import { logger } from '../errors/logger';

export interface ScratchPoint {
  x: number;
  y: number;
  /** 0 to 1. */
  pressure: number;
}

export interface Stroke {
  pointerType: string;
  points: ScratchPoint[];
}

const BASE_WIDTH = 2.5;

/** Pens report real pressure; mouse and finger draw with a steady line. */
export function lineWidth(pointerType: string, pressure: number): number {
  if (pointerType !== 'pen') return BASE_WIDTH;
  return 1 + Math.min(1, Math.max(0, pressure)) * 4;
}

// Once a pen was used, the hand resting on the screen must not draw, also on the next card.
let penSeen = false;

export function accepts(pointerType: string): boolean {
  return pointerType === 'pen' || !penSeen;
}

export function notePointer(pointerType: string): void {
  if (pointerType === 'pen') penSeen = true;
}

/** Tests only. */
export function resetPen(): void {
  penSeen = false;
}

export function drawStrokes(
  ctx: CanvasRenderingContext2D,
  strokes: readonly Stroke[],
  color: string,
): void {
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const stroke of strokes) {
    const [first, ...rest] = stroke.points;
    if (!first) continue;
    if (rest.length === 0) {
      ctx.beginPath();
      ctx.arc(first.x, first.y, lineWidth(stroke.pointerType, first.pressure) / 2, 0, 2 * Math.PI);
      ctx.fill();
      continue;
    }
    let from = first;
    for (const to of rest) {
      ctx.beginPath();
      ctx.lineWidth = lineWidth(stroke.pointerType, to.pressure);
      ctx.moveTo(from.x, from.y);
      ctx.lineTo(to.x, to.y);
      ctx.stroke();
      from = to;
    }
  }
}

const KEY = 'kartei.scratchPad';

export function readScratchOpen(): boolean {
  try {
    return window.localStorage.getItem(KEY) === '1';
  } catch (err) {
    // Storage blocked (private mode): the pad simply starts closed.
    logger.warn('scratch pad choice not readable', { err });
    return false;
  }
}

export function writeScratchOpen(open: boolean): void {
  try {
    window.localStorage.setItem(KEY, open ? '1' : '0');
  } catch (err) {
    // Not remembered then; nothing is lost.
    logger.warn('scratch pad choice not saved', { err });
  }
}
