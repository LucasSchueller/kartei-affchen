import { expect, test } from '@playwright/test';
import { collectErrors, createDeck, openNewNote } from './helpers.js';

test('search cards, act on the hits and keep the result after a reload', async ({ page }) => {
  const errors: string[] = [];
  collectErrors(page, errors);
  const deckId = await createDeck(page, 'Anatomie');
  for (const [front, back] of [
    ['Herzkranzgefäße', 'Koronarien'],
    ['Lungenflügel', 'zwei'],
  ] as const) {
    await openNewNote(page, deckId, 'Basis');
    await page.getByRole('textbox', { name: 'Vorderseite' }).fill(front);
    await page.getByRole('textbox', { name: 'Rückseite' }).fill(back);
    await page.getByRole('button', { name: 'Speichern' }).click();
    await expect(page.getByTestId('note-list')).toContainText(front);
  }

  await page.goto('/decks');
  await page.getByRole('link', { name: 'Alle Karten' }).click();
  await expect(page.getByTestId('browser-count')).toContainText('2 Karten');

  await page.getByLabel('Suchen').fill('koronarien');
  await expect(page).toHaveURL(/q=koronarien/);
  await expect(page.getByTestId('browser-count')).toContainText('1 Karte');
  await page.getByRole('button', { name: 'Den Treffer auswählen' }).click();
  await page.getByLabel('Tags (mit Komma trennen)').fill('Kardio::KHK');
  await page.getByRole('button', { name: 'Tag hinzufügen' }).click();
  await expect(page.getByText('1 Notiz geändert.')).toBeVisible();
  await page.getByRole('button', { name: 'Aussetzen' }).click();
  await expect(page.getByText('1 Karte geändert.')).toBeVisible();

  await page.goto('/karten?q=tag:Kardio%20ist:ausgesetzt');
  await expect(page.getByTestId('browser-count')).toContainText('1 Karte');
  await expect(page.getByTestId('browser-list')).toContainText('Herzkranzgefäße');

  expect(errors).toEqual([]);
});
