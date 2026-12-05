import { expect, test, type Page } from '@playwright/test';
import {
  canvasBox,
  canvasPoint,
  collectErrors,
  createDeck,
  drag,
  interpolate,
  openNewNote,
  touchGesture,
  uploadImage,
} from './helpers';

// Fingers are always touches here, whatever project runs the file (Chromium without touch
// support would not turn the protocol events into pointer events).
test.use({ hasTouch: true });

/** Spreads two fingers around a centre point from a small to a wide distance. */
async function pinchOut(page: Page, centre: { x: number; y: number }): Promise<void> {
  await touchGesture(
    page,
    interpolate(
      [
        { x: centre.x - 30, y: centre.y },
        { x: centre.x + 30, y: centre.y },
      ],
      [
        { x: centre.x - 120, y: centre.y },
        { x: centre.x + 120, y: centre.y },
      ],
      10,
    ),
  );
}

test('editor: two fingers zoom into the picture, the reset button shows it whole again', async ({
  page,
}) => {
  const errors: string[] = [];
  collectErrors(page, errors);
  const deckId = await createDeck(page, 'Zoom');
  await openNewNote(page, deckId, 'Bildverdeckung');
  await uploadImage(page);
  const canvas = page.getByTestId('io-canvas');
  await expect(canvas).toHaveAttribute('data-zoom', '1.00');

  const box = await canvasBox(page);
  await pinchOut(page, { x: box.x + box.width / 2, y: box.y + box.height / 2 });
  await expect.poll(async () => Number(await canvas.getAttribute('data-zoom'))).toBeGreaterThan(1.5);
  // The pinch drew no field: nothing is selected, so there is no answer input.
  await expect(page.getByLabel('Antwort', { exact: true })).toHaveCount(0);

  await page.getByRole('button', { name: 'Ganzes Bild' }).click();
  await expect(canvas).toHaveAttribute('data-zoom', '1.00');
  expect(errors).toEqual([]);
});

test('learning on a tablet in portrait: fits the screen, two fingers zoom, one finger moves the picture', async ({
  page,
}) => {
  const errors: string[] = [];
  collectErrors(page, errors);
  await page.setViewportSize({ width: 820, height: 1180 });

  const deckId = await createDeck(page, 'Hochformat');
  await openNewNote(page, deckId, 'Bildverdeckung');
  await uploadImage(page);
  await expect(page.getByTestId('io-canvas')).toBeVisible();
  await page.getByRole('button', { name: 'Rechteck' }).click();
  await drag(page, true, await canvasPoint(page, 0.2, 0.4), await canvasPoint(page, 0.5, 0.8));
  await page.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByTestId('note-list')).toBeVisible();

  await page.goto(`/study/${deckId}?selection=all`);
  const frame = page.getByTestId('io-frame');
  await expect(frame).toBeVisible();
  const fits = await frame.boundingBox();
  expect(fits).not.toBeNull();
  expect(fits!.x).toBeGreaterThanOrEqual(0);
  expect(fits!.x + fits!.width).toBeLessThanOrEqual(820);

  const stage = page.getByTestId('io-stage');
  const scaleOf = async (): Promise<number> =>
    Number(/scale\(([\d.]+)\)/.exec((await stage.getAttribute('style')) ?? '')?.[1] ?? 1);
  const shiftOf = async (): Promise<number> =>
    Number(/translate\((-?[\d.]+)px/.exec((await stage.getAttribute('style')) ?? '')?.[1] ?? 0);
  expect(await scaleOf()).toBe(1);

  await pinchOut(page, { x: fits!.x + fits!.width / 2, y: fits!.y + fits!.height / 2 });
  await expect.poll(scaleOf).toBeGreaterThan(1.5);

  // One finger on the zoomed picture moves it; the picture stays inside its frame.
  const before = await shiftOf();
  const start = { x: fits!.x + fits!.width * 0.6, y: fits!.y + fits!.height * 0.1 };
  await touchGesture(
    page,
    interpolate([start], [{ x: start.x - 80, y: start.y }], 8),
  );
  await expect.poll(shiftOf).toBeLessThan(before);

  // The toolbar button shows the whole picture again.
  await page.getByRole('button', { name: 'Ganzes Bild' }).click();
  expect(await scaleOf()).toBe(1);
  expect(errors).toEqual([]);
});
