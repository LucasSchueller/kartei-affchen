import { expect, test, type Page } from '@playwright/test';
import { collectErrors, createDeck, openNewNote } from './helpers.js';

async function addNote(page: Page, deckId: string, front: string, back: string) {
  await openNewNote(page, deckId, 'Basis');
  await page.getByRole('textbox', { name: 'Vorderseite' }).fill(front);
  await page.getByRole('textbox', { name: 'Rückseite' }).fill(back);
  await page.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByTestId('note-list')).toBeVisible();
}

// ADR 0031: looking at a card is not learning it, and works offline.
test('look at cards offline, study a single one, move it to another deck', async ({
  page,
  context,
}) => {
  const errors: string[] = [];
  collectErrors(page, errors);
  await createDeck(page, 'Tiere');
  const deckId = await createDeck(page, 'Pflanzen');
  await addNote(page, deckId, '**Kapitel**\n\nWas macht die Wurzel?', 'Sie nimmt Wasser auf.');
  await addNote(page, deckId, 'Was macht das Blatt?', 'Fotosynthese');

  await page.goto(`/decks/${deckId}`);
  await expect(page.getByTestId('deck-page-counts')).toContainText('2 Karten');
  await expect(page.getByTestId('deck-today')).toContainText('0 fällig · 2 neu');

  await context.setOffline(true);
  const list = page.getByTestId('note-list');
  // Listed by its question, not by the heading above it.
  await list.getByRole('link', { name: 'Was macht die Wurzel?', exact: true }).click();
  const view = page.getByTestId('card-view');
  await expect(view).toContainText('Was macht die Wurzel?');
  await expect(view).not.toContainText('Sie nimmt Wasser auf.');
  await page.keyboard.press('Space');
  await expect(view).toContainText('Sie nimmt Wasser auf.');
  await page.keyboard.press('ArrowRight');
  await expect(view).toContainText('Was macht das Blatt?');
  await context.setOffline(false);

  await page.goto(`/decks/${deckId}`);
  await expect(page.getByTestId('deck-today')).toContainText('0 fällig · 2 neu');

  await list.getByRole('link', { name: 'Was macht das Blatt? lernen' }).click();
  await expect(page.getByTestId('study-progress')).toHaveText('Karte 1 von 1');
  await page.keyboard.press('Space');
  await page.keyboard.press('2');
  await expect(page.getByText('1 Karte gelernt.')).toBeVisible();
  await page.getByRole('main').getByRole('link', { name: 'Zurück zum Stapel' }).last().click();
  await expect(page.getByTestId('deck-today')).toContainText('0 fällig · 1 neu');

  await page.getByRole('button', { name: 'Optionen für Was macht das Blatt?' }).click();
  await page.getByRole('button', { name: 'Anderer Stapel' }).click();
  const dialog = page.getByRole('dialog', { name: 'In anderen Stapel verschieben' });
  await dialog.getByLabel('Zielstapel').selectOption({ label: 'Tiere' });
  await dialog.getByRole('button', { name: 'Verschieben' }).click();
  await expect(list.getByRole('listitem')).toHaveCount(1);
  expect(errors).toEqual([]);
});
