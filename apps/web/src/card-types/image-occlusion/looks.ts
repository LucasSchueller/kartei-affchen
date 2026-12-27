import { useEffect, useMemo, useState } from 'react';
import {
  boxAt,
  findBoxes,
  groundOf,
  type FoundBox,
  type IoFields,
  type Pixels,
} from '@kartei/card-types';
import { logger } from '../../errors/logger';

/** Long side of the copy the picture is examined in: enough for letters, quick on a phone. */
const EXAMINE_MAX = 1200;
const KEEP = 6;
/** After this long the picture is shown without its boxes rather than kept waiting. */
export const SEARCH_LIMIT_MS = 5000;
/** A box narrower than this (width by height) may be a numbered dot instead of a line of text. */
const LINE_RATIO = 1.3;

export interface Picture {
  pixels: Pixels;
  boxes: FoundBox[];
}

const cache = new Map<string, Promise<Picture | null>>();

async function examine(url: string): Promise<Picture | null> {
  const image = new Image();
  image.src = url;
  await image.decode();
  const scale = Math.min(1, EXAMINE_MAX / Math.max(image.naturalWidth, image.naturalHeight));
  const width = Math.max(1, Math.round(image.naturalWidth * scale));
  const height = Math.max(1, Math.round(image.naturalHeight * scale));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) return null;
  // Transparent pictures are shown on a light card, so they are examined on white.
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, width, height);
  context.drawImage(image, 0, 0, width, height);
  const { data } = context.getImageData(0, 0, width, height);
  const pixels: Pixels = { data, width, height };
  return { pixels, boxes: await boxesOf(pixels) };
}

/** Looks for the boxes in a worker, so the app stays smooth on a slow phone. */
export function boxesOf(pixels: Pixels): Promise<FoundBox[]> {
  if (typeof Worker === 'undefined') return Promise.resolve(findBoxes(pixels));
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./boxes.worker.ts', import.meta.url), { type: 'module' });
    const limit = setTimeout(() => {
      logger.warn('search for boxes took too long');
      finish([]);
    }, SEARCH_LIMIT_MS);
    const finish = (boxes: FoundBox[]) => {
      clearTimeout(limit);
      worker.terminate();
      resolve(boxes);
    };
    worker.onmessage = (e: MessageEvent<FoundBox[]>) => finish(e.data);
    // Without a worker (old browser, chunk not in the cache) it is done here.
    worker.onerror = () => {
      try {
        finish(findBoxes(pixels));
      } catch (error) {
        clearTimeout(limit);
        worker.terminate();
        reject(error instanceof Error ? error : new Error('findBoxes failed'));
      }
    };
    worker.postMessage(pixels);
  });
}

/** Pixels and flow chart boxes of a picture; worked out on the device, once per picture. */
export function examinePicture(url: string): Promise<Picture | null> {
  let known = cache.get(url);
  if (!known) {
    known = examine(url).catch((error: unknown) => {
      logger.warn('picture could not be examined', {
        reason: error instanceof Error ? error.name : 'unknown',
      });
      return null;
    });
    cache.set(url, known);
    for (const old of cache.keys()) {
      if (cache.size <= KEEP) break;
      cache.delete(old);
    }
  }
  return known;
}

/** `undefined` while the picture is being examined, `null` when that is not possible. */
export function usePicture(url: string | undefined): Picture | null | undefined {
  const [state, setState] = useState<{ url: string; picture: Picture | null }>();
  useEffect(() => {
    if (url === undefined) return;
    let live = true;
    void examinePicture(url).then((picture) => {
      if (live) setState({ url, picture });
    });
    return () => {
      live = false;
    };
  }, [url]);
  return state !== undefined && state.url === url ? state.picture : undefined;
}

export interface Look {
  /** Colour of the sticker; missing = the sticker colour of the app. */
  color?: string;
  /**
   * The picture itself shows the answer once the sticker is off. With an answer text that is only
   * sure on a box of a flow chart; elsewhere the writing may be a number next to a drawing.
   */
  writing: boolean;
}

/** How each sticker looks: its own colour, else the colour of the box it lies on. */
export function looksOf(fields: IoFields, picture: Picture | null): Map<string, Look> {
  return new Map(
    fields.masks.map((mask) => {
      const box = picture && boxAt(picture.boxes, mask.x + mask.w / 2, mask.y + mask.h / 2);
      // A mask much larger than the box hides more than the box.
      const onBox = box && mask.w * mask.h <= box.w * box.h * 1.4 ? box : undefined;
      const color = mask.color ?? fields.style?.color ?? onBox?.color;
      const line =
        picture !== null &&
        onBox !== undefined &&
        onBox.w * picture.pixels.width >= onBox.h * picture.pixels.height * LINE_RATIO;
      const sure = line || (mask.answer ?? '').trim() === '';
      const writing = picture && sure ? (groundOf(picture.pixels, mask)?.writing ?? false) : false;
      return [mask.id, { writing, ...(color === undefined ? {} : { color }) }];
    }),
  );
}

export function useLooks(
  fields: IoFields,
  url: string | undefined,
): { ready: boolean; looks: Map<string, Look> } {
  const picture = usePicture(url);
  const looks = useMemo(() => looksOf(fields, picture ?? null), [fields, picture]);
  return { ready: picture !== undefined, looks };
}
