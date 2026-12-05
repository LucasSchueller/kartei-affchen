import { expect, test } from '@playwright/test';
import { canvasPoint, createDeck, drag, openNewNote, uploadImage } from './helpers.js';

test('offline: the image occlusion editor opens from the cache, a card is drawn, saved and learned', async ({
  page,
  context,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));

  const deckId = await createDeck(page, 'Ohne Netz');

  // The service worker caches the app shell, including the lazy Konva chunk (own file).
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));
  await expect
    .poll(() =>
      page.evaluate(async () => {
        for (const name of await caches.keys()) {
          const requests = await (await caches.open(name)).keys();
          if (requests.some((r) => /\/assets\/IoEditor-[^/]+\.js$/.test(r.url))) return true;
        }
        return false;
      }),
    )
    .toBe(true);
  // A reload hands the page over to the worker.
  await page.reload();
  await expect
    .poll(() => page.evaluate(() => navigator.serviceWorker.controller !== null))
    .toBe(true);

  await context.setOffline(true);
  await openNewNote(page, deckId, 'Bildverdeckung');
  await uploadImage(page);
  await expect(page.getByTestId('io-canvas')).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);

  await page.getByRole('button', { name: 'Rechteck' }).click();
  await drag(page, false, await canvasPoint(page, 0.2, 0.4), await canvasPoint(page, 0.6, 0.8));
  const answer = page.getByLabel('Antwort', { exact: true });
  await expect(answer).toHaveValue('');
  await answer.fill('Offline gezeichnet');
  await page.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByTestId('note-list')).toContainText('Offline gezeichnet');

  await page.goto(`/study/${deckId}`);
  await page.getByRole('button', { name: 'Feld 1, verdeckt' }).click();
  await expect(page.getByRole('button', { name: 'Offline gezeichnet', exact: true })).toBeVisible();
  await page.keyboard.press('2');
  await page.getByRole('button', { name: 'Für heute fertig' }).click();
  await expect(page.getByText('Geschafft!')).toBeVisible();

  await context.setOffline(false);
  expect(errors).toEqual([]);
});
