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

  await list.getByRole('button', { name: 'Optionen für Was macht das Blatt?' }).click();
  await list.getByRole('link', { name: 'Was macht das Blatt? lernen' }).click();
  await expect(page.getByTestId('study-progress')).toHaveText('Karte 1 von 1');
  // Tapping the card itself turns it over.
  await page.getByTestId('study-card').click();
  await expect(page.getByTestId('study-back')).toContainText('Fotosynthese');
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

test('the editor asks before unsaved text is lost, also for the back button', async ({ page }) => {
  const errors: string[] = [];
  collectErrors(page, errors);
  const deckId = await createDeck(page, 'Pflanzen');
  await openNewNote(page, deckId, 'Basis');
  const front = page.getByLabel('Vorderseite', { exact: true });
  await front.fill('Fast verloren');
  await page.goBack();
  const question = page.getByRole('alertdialog', { name: 'Änderungen verwerfen?' });
  await question.getByRole('button', { name: 'Weiter bearbeiten' }).click();
  await expect(front).toHaveValue('Fast verloren');
  await page.goBack();
  await question.getByRole('button', { name: 'Verwerfen' }).click();
  await expect(page).toHaveURL(new RegExp(`/decks/${deckId}$`));
  await expect(page.getByText('In diesem Stapel gibt es noch keine Karten.')).toBeVisible();
  expect(errors).toEqual([]);
});

test('an edit sheet asks as well before the back button drops its input', async ({ page }) => {
  const errors: string[] = [];
  collectErrors(page, errors);
  await page.goto('/decks');
  await page.getByRole('link', { name: 'Quellen' }).first().click();
  await page.getByRole('button', { name: 'Neue Quelle' }).click();
  const sheet = page.getByRole('dialog');
  // Nothing typed yet: going back just works.
  await page.goBack();
  await expect(page).toHaveURL(/\/decks$/);
  await expect(sheet).toHaveCount(0);
  await page.goForward();
  await page.getByRole('button', { name: 'Neue Quelle' }).click();
  const field = sheet.getByRole('textbox').first();
  await field.fill('Fast verloren');
  await page.goBack();
  const question = page.getByRole('alertdialog', { name: 'Änderungen verwerfen?' });
  await question.getByRole('button', { name: 'Weiter bearbeiten' }).click();
  await expect(page).toHaveURL(/\/quellen$/);
  await expect(field).toHaveValue('Fast verloren');
  await page.goBack();
  await question.getByRole('button', { name: 'Verwerfen' }).click();
  await expect(page).toHaveURL(/\/decks$/);
  await expect(sheet).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('the text field and the text drawn below it break their lines alike', async ({ page }) => {
  const deckId = await createDeck(page, 'Pflanzen');
  await openNewNote(page, deckId, 'Basis');
  const long =
    'Die **Fotosynthese** läuft in den *Chloroplasten* ab, dort wird aus Licht, Wasser und ' +
    ':gelb[Kohlendioxid] Zucker.\n\n- Donaudampfschifffahrtsgesellschaftskapitänsmütze\n- zwei';
  for (const label of ['Vorderseite', 'Rückseite']) {
    const field = page.getByLabel(label, { exact: true });
    await field.fill(long);
    const size = await field.evaluate((el: HTMLTextAreaElement) => {
      const box = el.clientHeight;
      el.style.height = '0';
      const needed = el.scrollHeight;
      el.style.height = '';
      return { box, needed };
    });
    expect(Math.abs(size.box - size.needed)).toBeLessThan(3);
  }
});
