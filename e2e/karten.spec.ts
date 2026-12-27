import { expect, test } from '@playwright/test';
import { editFromList, openMore, closeMore } from './helpers.js';

test('create a card, edit it and see it in the list (offline-first, survives reload)', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });

  await page.goto('/decks');
  await page.getByRole('button', { name: 'Neuer Stapel' }).click();
  await page.getByRole('dialog').getByLabel('Name').fill('Anatomie');
  await page.getByRole('dialog').getByRole('button', { name: 'Speichern' }).click();
  await page.getByRole('link', { name: 'Anatomie', exact: true }).click();

  await page.getByRole('link', { name: 'Neue Karte' }).click();
  await page.getByLabel('Vorderseite', { exact: true }).fill('Wo liegt der Sinusknoten?');
  await page.getByLabel('Rückseite', { exact: true }).fill('Im **rechten Vorhof**');
  await openMore(page);
  await expect(page.getByTestId('preview-back').locator('strong')).toHaveText('rechten Vorhof');
  await page.getByLabel(/Umkehrkarte/).check();
  await closeMore(page);
  await page.getByRole('button', { name: 'Speichern' }).click();

  const list = page.getByTestId('note-list');
  await expect(list.getByRole('listitem')).toHaveCount(1);
  await expect(list).toContainText('Wo liegt der Sinusknoten?');
  await expect(list).toContainText('2 Karten');

  await editFromList(page, 'Wo liegt der Sinusknoten?');
  await page.getByLabel('Vorderseite', { exact: true }).fill('Wo sitzt der Sinusknoten?');
  await openMore(page);
  await page.getByLabel(/Umkehrkarte/).uncheck();
  await closeMore(page);
  await page.getByRole('button', { name: 'Speichern' }).click();

  // Back where the editor was opened: at the card, and from there at the list.
  await expect(page.getByTestId('card-view')).toContainText('Wo sitzt der Sinusknoten?');
  await page.getByRole('link', { name: 'Zurück zum Stapel' }).click();
  await expect(list).toContainText('Wo sitzt der Sinusknoten?');
  await expect(list).not.toContainText('2 Karten');

  // A second card, then reorder it above the first by keyboard; the order survives a reload.
  await page.getByRole('link', { name: 'Neue Karte' }).click();
  await page.getByLabel('Vorderseite', { exact: true }).fill('Zweite Karte');
  await page.getByRole('button', { name: 'Speichern' }).click();
  const rows = page.getByTestId('note-list').getByRole('listitem');
  await expect(rows.nth(1)).toContainText('Zweite Karte');
  await page.getByRole('button', { name: 'Sortieren' }).click();
  await page.getByRole('button', { name: 'Zweite Karte nach oben' }).click();
  await expect(rows.nth(0)).toContainText('Zweite Karte');

  await page.reload();
  await expect(rows.nth(0)).toContainText('Zweite Karte');
  await expect(page.getByTestId('note-list')).toContainText('Wo sitzt der Sinusknoten?');
  expect(errors).toEqual([]);
});
