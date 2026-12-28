import { expect, test, type Page } from '@playwright/test';
import { collectErrors, createDeck } from './helpers.js';

/** Adds a basic card through the editor of the deck. */
async function addCard(page: Page, deckId: string, front: string): Promise<void> {
  await page.goto(`/decks/${deckId}`);
  await page.getByRole('link', { name: 'Neue Karte' }).click();
  await page.getByLabel('Vorderseite', { exact: true }).fill(front);
  await page.getByLabel('Rückseite', { exact: true }).fill('Antwort');
  await page.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByTestId('note-list')).toContainText(front);
}

test('create an exam in 7 days, see the readiness and start the exam session (no server)', async ({
  page,
}) => {
  const errors: string[] = [];
  collectErrors(page, errors);

  const deckId = await createDeck(page, 'Pharmakologie');
  await addCard(page, deckId, 'Wirkstoff A?');
  await addCard(page, deckId, 'Wirkstoff B?');
  await addCard(page, deckId, 'Wirkstoff C?');

  await page.goto('/pruefungen');
  await expect(page.getByText(/Noch keine Prüfung eingetragen/)).toBeVisible();
  await page.getByRole('button', { name: 'Neue Prüfung' }).click();
  const dialog = page.getByRole('dialog', { name: 'Neue Prüfung' });
  await dialog.getByLabel('Name', { exact: true }).fill('Klausur Pharma');
  await dialog.getByRole('button', { name: 'Prüfung in 7 Tagen' }).click();
  await dialog.getByText('Weitere Einstellungen').click();
  await expect(dialog.getByRole('checkbox', { name: /Kurzfrist-Modus/ })).toBeChecked();
  await dialog.getByRole('checkbox', { name: 'Pharmakologie' }).click();
  await dialog.getByRole('button', { name: 'Speichern' }).click();

  const card = page.getByTestId('exam-card');
  await expect(card).toContainText('Klausur Pharma');
  await expect(card).toContainText('in 7 Tagen');
  await expect(card.getByTestId('exam-readiness')).toHaveText('Bereitschaft: 0 %');
  await expect(card).toContainText('0 von 3 Karten schon einmal gelernt');
  // Nothing is limited, so all new cards fit; no alarm text.
  await expect(card.getByTestId('exam-feasible')).toContainText('Alle 3 neuen Karten');

  // The exam survives a reload (offline-first storage).
  await page.reload();
  await expect(page.getByTestId('exam-card')).toContainText('Klausur Pharma');

  // The deck page points to the exam.
  await page.goto(`/decks/${deckId}`);
  await expect(page.getByTestId('exam-hint')).toContainText('Klausur Pharma');

  // The exam session studies exactly the planned cards.
  await page.goto('/pruefungen');
  await page.getByRole('link', { name: '3 Karten lernen' }).click();
  await expect(page.getByTestId('study-progress')).toHaveText('Karte 1 von 3');
  await page.getByRole('button', { name: 'Aufdecken' }).click();
  await expect(page.getByTestId('study-back')).toBeVisible();

  expect(errors).toEqual([]);
});

test('set a day kind in the planning calendar and see today on the start page', async ({
  page,
}) => {
  const errors: string[] = [];
  collectErrors(page, errors);

  await page.goto('/planung?tab=kalender');
  // Any day of the shown month; the label carries the kind afterwards.
  const day = page.locator('button[data-date$="-15"]');
  await day.click();
  await page.getByRole('radio', { name: /Wenig Zeit/ }).click();
  await expect(day).toContainText('Wenig Zeit');
  await page.reload();
  await expect(page.locator('button[data-date$="-15"]')).toContainText('Wenig Zeit');

  // The study day changes at 4 o'clock.
  const today = await page.evaluate(() => {
    const d = new Date(Date.now() - 4 * 3600 * 1000);
    return [d.getFullYear(), d.getMonth() + 1, d.getDate()]
      .map((n) => String(n).padStart(2, '0'))
      .join('-');
  });
  await page.locator(`button[data-date="${today}"]`).click();
  await page.getByRole('radio', { name: /Wenig Zeit/ }).click();
  await expect(page.locator(`button[data-date="${today}"]`)).toContainText('Wenig Zeit');
  await page.goto('/decks');
  await expect(page.getByTestId('today-budget')).toContainText('Heute:');
  await expect(page.getByTestId('today-budget')).toContainText('Wenig Zeit');
  expect(errors).toEqual([]);
});

test('the study plan shows the days, whether it is enough and what a missing day changes', async ({
  page,
}) => {
  const errors: string[] = [];
  collectErrors(page, errors);

  const deckId = await createDeck(page, 'Anatomie');
  await addCard(page, deckId, 'Knochen A?');
  await addCard(page, deckId, 'Knochen B?');
  await page.goto('/pruefungen');
  await page.getByRole('button', { name: 'Neue Prüfung' }).click();
  const dialog = page.getByRole('dialog', { name: 'Neue Prüfung' });
  await dialog.getByLabel('Name', { exact: true }).fill('Klausur Anatomie');
  await dialog.getByRole('button', { name: 'Prüfung in 7 Tagen' }).click();
  await dialog.getByRole('checkbox', { name: 'Anatomie' }).click();
  await dialog.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByTestId('exam-card')).toBeVisible();

  await page.getByRole('link', { name: 'Zur Planung' }).click();
  await expect(page.getByTestId('plan-outlook')).toContainText('Das reicht.');
  const today = page.getByTestId('plan-day').first();
  await expect(today).toContainText('2 neu');
  await today.getByRole('button').click();
  await expect(today.getByTestId('plan-day-off')).toContainText('Es reicht trotzdem.');
  await today.getByRole('radio', { name: /Kein Lernen/ }).click();
  await expect(today.getByTestId('plan-day-off')).toHaveCount(0);
  await expect(page.getByTestId('plan-day').nth(1)).toContainText('2 neu');
  expect(errors).toEqual([]);
});
