import { expect, test } from '@playwright/test';
import { collectErrors, readLogs } from './helpers.js';

test('explains the card types and lets the image example be tried out without a deck', async ({
  page,
}) => {
  const errors: string[] = [];
  collectErrors(page, errors);
  await page.goto('/einstellungen');
  await page.getByRole('link', { name: /Kartentypen mit Beispielen/ }).click();
  await page.getByRole('link', { name: /Bildverdeckung/ }).click();

  const picture = page.getByAltText('Bild mit verdeckten Feldern');
  await expect(picture).toBeVisible();
  expect(await picture.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);

  await page.getByRole('button', { name: 'Feld 1, verdeckt' }).click();
  await expect(page.getByRole('button', { name: 'Blüte' })).toBeVisible();
  await page.getByRole('button', { name: 'Alle aufdecken' }).click();
  await expect(page.getByTestId('demo-after')).toContainText('bewertest du jetzt selbst');

  // The next type starts at the top of the page.
  await page.getByRole('link', { name: 'Lückentext' }).click();
  await expect(page.getByRole('heading', { name: 'Lückentext' })).toBeInViewport();
  expect(await readLogs(page)).toEqual([]);
  expect(errors).toEqual([]);
});
