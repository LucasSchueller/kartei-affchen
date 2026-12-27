import { expect, test } from '@playwright/test';
import { collectErrors, createDeck, openNewNote } from './helpers.js';

test('highlight: mark text in the editor and see the colour while learning', async ({ page }) => {
  const errors: string[] = [];
  collectErrors(page, errors);
  const deckId = await createDeck(page, 'Farben');
  await openNewNote(page, deckId, 'Basis');
  const front = page.getByRole('textbox', { name: 'Vorderseite' });
  await front.fill('Kalium');
  await front.selectText();
  await page.getByRole('button', { name: 'Farbig markieren' }).first().click();
  await page.getByRole('button', { name: 'Rot', exact: true }).click();
  await expect(front).toHaveValue(':rot[Kalium]');
  await page.getByRole('textbox', { name: 'Rückseite' }).fill('3,5 bis 5');
  await page.getByRole('button', { name: 'Speichern' }).click();
  // Lists show the text without the syntax.
  await expect(page.getByTestId('note-list')).toContainText('Kalium');
  await expect(page.getByTestId('note-list')).not.toContainText(':rot');

  await page.goto(`/decks/${deckId}`);
  await page.getByRole('link', { name: 'Lernen' }).first().click();
  const mark = page.locator('mark.ka-mark-rot');
  await expect(mark).toHaveText('Kalium');
  expect(await mark.evaluate((e) => getComputedStyle(e).backgroundColor)).not.toBe(
    'rgba(0, 0, 0, 0)',
  );
  expect(errors).toEqual([]);
});
