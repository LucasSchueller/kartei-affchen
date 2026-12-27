import { expect, test } from '@playwright/test';
import { collectErrors, createDeck } from './helpers.js';

test('suspend, bury, undo and archive', async ({ page }) => {
  const errors: string[] = [];
  collectErrors(page, errors);
  const deckId = await createDeck(page, 'Zustand');
  await page.goto(`/decks/${deckId}`);
  for (const front of ['Frage A', 'Frage B', 'Frage C']) {
    await page.getByRole('link', { name: 'Neue Karte' }).click();
    await page.getByLabel('Vorderseite', { exact: true }).fill(front);
    await page.getByLabel('Rückseite', { exact: true }).fill(`Antwort zu ${front}`);
    await page.getByRole('button', { name: 'Speichern' }).click();
    await expect(page.getByTestId('note-list')).toContainText(front);
  }

  await page.goto(`/study/${deckId}`);
  const card = page.getByTestId('study-card');
  await expect(card).toContainText('Frage A');
  await page.getByRole('button', { name: 'Karte', exact: true }).click();
  await page.getByRole('button', { name: 'Aussetzen' }).click();
  await expect(card).toContainText('Frage B');
  await page.keyboard.press('b');
  await expect(card).toContainText('Frage C');
  await page.keyboard.press('z');
  await expect(card).toContainText('Frage B');
  await page.keyboard.press('b');
  await expect(card).toContainText('Frage C');

  // Both stay away after a reload: one is suspended, one buried until tomorrow.
  await page.reload();
  await expect(card).toContainText('Frage C');
  await page.goto('/decks');
  await expect(page.getByTestId('deck-counts')).toContainText('1 neu');

  await page.getByRole('button', { name: 'Bearbeiten', exact: true }).click();
  await page.getByRole('button', { name: 'Optionen für Zustand' }).click();
  await page.getByRole('button', { name: 'Stapel archivieren' }).click();
  await expect(page.getByRole('link', { name: 'Zustand', exact: true })).toBeHidden();
  await page.getByText('Archiviert (1)').click();
  await page.getByRole('button', { name: 'Zustand hervorholen' }).click();
  await expect(page.getByRole('link', { name: 'Zustand', exact: true })).toBeVisible();

  expect(errors).toEqual([]);
});
