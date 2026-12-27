import type { IoFields, Mask } from '@kartei/card-types';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { boxesOf, looksOf, SEARCH_LIMIT_MS, type Picture } from './looks';

const W = 200;
const H = 100;

/** White paper with a yellow box on the left; both halves carry the same bit of writing. */
function picture(): Picture {
  const data = new Uint8ClampedArray(W * H * 4).fill(255);
  const set = (x: number, y: number, color: readonly number[]) =>
    data.set([...color, 255], (y * W + x) * 4);
  for (let y = 20; y < 60; y++) for (let x = 10; x < 90; x++) set(x, y, [255, 220, 80]);
  for (const left of [40, 140]) {
    for (let y = 35; y < 45; y++) for (let x = left; x < left + 20; x += 2) set(x, y, [0, 0, 0]);
  }
  const box = { shape: 'rect', x: 0.05, y: 0.2, w: 0.4, h: 0.4, color: '#ffdc50' } as const;
  return { pixels: { data, width: W, height: H }, boxes: [box] };
}

function look(mask: Partial<Mask>, style?: IoFields['style']) {
  const fields: IoFields = {
    image: { mediaId: 'm', width: W, height: H },
    mode: 'explore',
    masks: [{ id: 'a', shape: 'rect', x: 0.05, y: 0.2, w: 0.4, h: 0.4, ...mask }],
    ...(style ? { style } : {}),
  };
  return looksOf(fields, picture()).get('a');
}

describe('looksOf', () => {
  it('takes the colour of the box, unless the field or the note has one', () => {
    expect(look({})?.color).toBe('#ffdc50');
    expect(look({ color: '#112233' })?.color).toBe('#112233');
    expect(look({}, { color: '#445566' })?.color).toBe('#445566');
    expect(look({ x: 0.55 })?.color).toBeUndefined();
  });

  it('trusts the writing in a box, but keeps the answer text elsewhere', () => {
    expect(look({ answer: 'Erde trocken?' })?.writing).toBe(true);
    // a number or a drawing on white paper is not the answer
    expect(look({ x: 0.55, answer: 'Blatt' })?.writing).toBe(false);
    // without an answer text the picture is all there is
    expect(look({ x: 0.55 })?.writing).toBe(true);
  });

  it('keeps the answer text on a numbered dot', () => {
    const fields: IoFields = {
      image: { mediaId: 'm', width: W, height: H },
      mode: 'explore',
      masks: [{ id: 'a', shape: 'ellipse', x: 0.15, y: 0.2, w: 0.2, h: 0.4, answer: 'Blatt' }],
    };
    const { pixels, boxes } = picture();
    const dot = { ...boxes[0]!, shape: 'ellipse', x: 0.15, w: 0.2 } as const;
    expect(looksOf(fields, { pixels, boxes: [dot] }).get('a')).toEqual({
      writing: false,
      color: '#ffdc50',
    });
  });

  it('knows no colour and no writing without a picture', () => {
    const fields: IoFields = {
      image: { mediaId: 'm', width: W, height: H },
      mode: 'explore',
      masks: [{ id: 'a', shape: 'rect', x: 0, y: 0, w: 1, h: 1 }],
    };
    expect(looksOf(fields, null).get('a')).toEqual({ writing: false });
  });
});

describe('boxesOf', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('gives up on a worker that never answers', async () => {
    vi.useFakeTimers();
    const terminate = vi.fn();
    vi.stubGlobal(
      'Worker',
      class {
        postMessage = vi.fn();
        terminate = terminate;
      },
    );
    const found = boxesOf(picture().pixels);
    await vi.advanceTimersByTimeAsync(SEARCH_LIMIT_MS);
    await expect(found).resolves.toEqual([]);
    expect(terminate).toHaveBeenCalledOnce();
  });
});
