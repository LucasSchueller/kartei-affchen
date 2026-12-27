import { describe, expect, it } from 'vitest';
import { boxAt, findBoxes, groundOf, readingOrder, splitLines, type Pixels } from './boxes.js';
import type { Box } from './schema.js';

type Color = readonly [number, number, number];
type Inside = (x: number, y: number) => boolean;

const W = 300;
const H = 400;
const YELLOW: Color = [250, 214, 90];
const BLUE: Color = [150, 200, 240];
const INK: Color = [20, 20, 20];

/** A small drawing board: paints shapes into pixels, like a page with a flow chart. */
function board(paper: Color = [255, 255, 255]) {
  const data = new Uint8ClampedArray(W * H * 4);
  const pixels: Pixels = { data, width: W, height: H };
  const paint = (color: Color, inside: Inside) => {
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        if (inside(x + 0.5, y + 0.5)) data.set([...color, 255], (y * W + x) * 4);
      }
    }
  };
  paint(paper, () => true);
  const rect = (x: number, y: number, w: number, h: number): Inside => {
    return (px, py) => px >= x && px < x + w && py >= y && py < y + h;
  };
  return {
    pixels,
    paint,
    rect: (color: Color, x: number, y: number, w: number, h: number) =>
      paint(color, rect(x, y, w, h)),
    /** Something like a line of writing: short strokes with gaps. */
    text: (x: number, y: number, w: number) =>
      paint(INK, (px, py) => rect(x, y, w, 7)(px, py) && Math.floor(px - x) % 6 < 3),
  };
}

const near = (box: Box | undefined, x: number, y: number, w: number, h: number) => {
  expect(box).toBeDefined();
  if (!box) return;
  expect(Math.abs(box.x * W - x)).toBeLessThan(3);
  expect(Math.abs(box.y * H - y)).toBeLessThan(3);
  expect(Math.abs(box.w * W - w)).toBeLessThan(5);
  expect(Math.abs(box.h * H - h)).toBeLessThan(5);
};

describe('findBoxes', () => {
  it('finds a rectangle, a hexagon and a circle with shape and colour, but no arrow', () => {
    const b = board();
    b.rect(YELLOW, 90, 40, 120, 36);
    b.text(110, 54, 80);
    // hexagon with pointed sides
    b.paint(BLUE, (x, y) => {
      const dy = Math.abs(y - 140) / 24;
      return dy <= 1 && Math.abs(x - 150) <= 70 - dy * 20;
    });
    b.text(120, 137, 60);
    b.paint(YELLOW, (x, y) => Math.hypot(x - 150, y - 250) < 30);
    b.text(135, 247, 30);
    // arrows between them
    b.rect(INK, 149, 78, 2, 36);
    b.rect(INK, 149, 166, 2, 52);

    const found = readingOrder(findBoxes(b.pixels));
    expect(found.map((f) => f.shape)).toEqual(['rect', 'polygon', 'ellipse']);
    near(found[0], 90, 40, 120, 36);
    near(found[1], 80, 116, 140, 48);
    near(found[2], 120, 220, 60, 60);
    const [r, , blue] = [1, 3, 5].map((i) => parseInt((found[0]?.color ?? '').slice(i, i + 2), 16));
    expect(Math.abs((r ?? 0) - 250)).toBeLessThan(6);
    expect(Math.abs((blue ?? 0) - 90)).toBeLessThan(6);
    // the outline of the hexagon has its six corners and little more
    expect(found[1]?.points?.length).toBeGreaterThanOrEqual(6);
  });

  it('copes with a photo: tinted paper, uneven light and a slant', () => {
    const b = board([214, 208, 196]);
    const slant: Inside = (x, y) => {
      const a = 0.03;
      const dx = (x - 150) * Math.cos(a) + (y - 120) * Math.sin(a);
      const dy = -(x - 150) * Math.sin(a) + (y - 120) * Math.cos(a);
      return Math.abs(dx) < 70 && Math.abs(dy) < 22;
    };
    b.paint([206, 178, 92], slant);
    b.text(120, 117, 60);
    const { data } = b.pixels;
    for (let i = 0; i < data.length; i += 4) {
      const shade = 1 - (Math.floor(i / 4 / W) / H) * 0.15;
      for (let k = 0; k < 3; k++) data[i + k] = (data[i + k] as number) * shade;
    }
    const found = findBoxes(b.pixels);
    expect(found).toHaveLength(1);
    expect(boxAt(found, 0.5, 0.3)).toBe(found[0]);
  });

  it('finds nothing on an empty page and in a tiny picture', () => {
    expect(findBoxes(board().pixels)).toEqual([]);
    expect(findBoxes({ data: new Uint8ClampedArray(16), width: 2, height: 2 })).toEqual([]);
  });
});

describe('readingOrder', () => {
  const at = (x: number, y: number): Box => ({ x: x - 0.1, y, w: 0.2, h: 0.05 });

  it('goes down, and at a branch first straight on', () => {
    const [start, left, straight, right, end] = [
      at(0.5, 0.1),
      at(0.2, 0.3),
      at(0.5, 0.31),
      at(0.9, 0.3),
      at(0.5, 0.5),
    ];
    expect(readingOrder([end, right, left, straight, start])).toEqual([
      start,
      straight,
      left,
      right,
      end,
    ]);
  });

  it('goes from left to right where no column leads on', () => {
    const [a, b] = [at(0.2, 0.3), at(0.7, 0.3)];
    expect(readingOrder([b, a])).toEqual([a, b]);
  });
});

describe('splitLines and groundOf', () => {
  it('makes one box per line below the heading and leaves the bullets visible', () => {
    const b = board();
    b.rect(YELLOW, 50, 100, 200, 90);
    b.text(60, 108, 120);
    for (const y of [130, 148, 166]) {
      b.rect(INK, 60, y + 2, 4, 4);
      b.text(74, y, 100);
    }
    const box = { x: 50 / W, y: 100 / H, w: 200 / W, h: 90 / H };
    const lines = splitLines(b.pixels, box);
    expect(lines).toHaveLength(3);
    lines.forEach((line, i) => {
      const y = [130, 148, 166][i] as number;
      expect(line.x * W).toBeGreaterThan(64);
      expect(line.x * W).toBeLessThanOrEqual(74);
      expect(line.y * H).toBeLessThanOrEqual(y);
      expect((line.y + line.h) * H).toBeGreaterThanOrEqual(y + 7);
    });
  });

  it('takes the first line, too, when it is part of the list', () => {
    const b = board();
    b.rect(YELLOW, 50, 100, 200, 90);
    for (const y of [112, 134, 156]) {
      b.rect(INK, 60, y + 2, 4, 4);
      b.text(74, y, 100);
    }
    const box = { x: 50 / W, y: 100 / H, w: 200 / W, h: 90 / H };
    const lines = splitLines(b.pixels, box);
    expect(lines).toHaveLength(3);
    expect((lines[0]?.y ?? 1) * H).toBeLessThanOrEqual(112);
  });

  it('does not split a box with one or two lines', () => {
    const b = board();
    b.rect(YELLOW, 50, 100, 200, 60);
    b.text(60, 110, 120);
    b.text(60, 130, 120);
    expect(splitLines(b.pixels, { x: 50 / W, y: 0.25, w: 200 / W, h: 60 / H })).toEqual([]);
  });

  it('tells a box with writing from an empty one', () => {
    const b = board();
    b.rect(BLUE, 50, 100, 100, 40);
    const box = { x: 50 / W, y: 0.25, w: 100 / W, h: 0.1 };
    expect(groundOf(b.pixels, box)?.writing).toBe(false);
    b.text(60, 115, 80);
    expect(groundOf(b.pixels, box)?.writing).toBe(true);
    // also with a dark outline right at the edge of the mask
    b.rect(INK, 50, 100, 100, 2);
    b.rect(INK, 50, 100, 2, 40);
    expect(groundOf(b.pixels, box)?.writing).toBe(true);
  });

  it('ignores what lies outside of a round box or a hexagon', () => {
    const points: Array<[number, number]> = [
      [50, 120],
      [70, 100],
      [130, 100],
      [150, 120],
      [130, 140],
      [70, 140],
    ];
    const box = { x: 50 / W, y: 0.25, w: 100 / W, h: 0.1 };
    const hexagon = {
      ...box,
      shape: 'polygon' as const,
      points: points.map(([x, y]): [number, number] => [x / W, y / H]),
    };
    const ellipse = { ...box, shape: 'ellipse' as const };
    const slope = (x: number, y: number) =>
      Math.abs(y - 120) < 20 && Math.abs(x - 100) < 50 - Math.abs(y - 120);
    const round = (x: number, y: number) => ((x - 100) / 50) ** 2 + ((y - 120) / 20) ** 2 < 1;
    for (const [area, inside] of [
      [hexagon, slope],
      [ellipse, round],
    ] as const) {
      const b = board([20, 20, 20]);
      b.paint(BLUE, inside);
      expect(groundOf(b.pixels, area)?.writing).toBe(false);
      b.text(75, 116, 50);
      expect(groundOf(b.pixels, area)?.writing).toBe(true);
    }
  });
});
