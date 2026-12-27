import { expect, test } from '@playwright/test';
import { collectErrors, createDeck, openNewNote } from './helpers.js';

test('mark a card while studying, find it again and study only marked cards', async ({ page }) => {
  const errors: string[] = [];
  collectErrors(page, errors);
  const deckId = await createDeck(page, 'Merken');
  for (const front of ['Frage A', 'Frage B']) {
    await openNewNote(page, deckId, 'Basis');
    await page.getByRole('textbox', { name: 'Vorderseite' }).fill(front);
    await page.getByRole('textbox', { name: 'Rückseite' }).fill(`Antwort zu ${front}`);
    await page.getByRole('button', { name: 'Speichern' }).click();
    await expect(page.getByTestId('note-list')).toContainText(front);
  }

  await page.goto(`/study/${deckId}`);
  await expect(page.getByTestId('study-card')).toContainText('Frage A');
  const mark = page.getByRole('button', { name: 'Karte markieren' });
  await mark.click();
  await expect(mark).toHaveAttribute('aria-pressed', 'true');

  await page.goto('/karten?q=ist:markiert');
  await expect(page.getByTestId('browser-count')).toHaveText('1 Karte');
  await expect(page.getByTestId('browser-list')).toContainText('Frage A');

  await page.goto(`/decks/${deckId}`);
  await page.getByRole('link', { name: '1 markierte Karte lernen' }).click();
  await expect(page.getByTestId('study-card')).toContainText('Frage A');
  await expect(page.getByTestId('study-progress')).toContainText('Karte 1 von 1');

  expect(errors).toEqual([]);
});
