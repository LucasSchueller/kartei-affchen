import { expect, test, type Page } from '@playwright/test';
import { collectErrors, createDeck, openNewNote } from './helpers.js';

async function saveNote(page: Page, front: string, back: string) {
  await page.getByRole('textbox', { name: 'Vorderseite' }).fill(front);
  await page.getByRole('textbox', { name: 'Rückseite' }).fill(back);
  await page.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByTestId('note-list')).toContainText(front.slice(0, 12));
}

test('glossary: create an entry, learn a card, tap the term, popup and more, session goes on', async ({
  page,
}) => {
  const errors: string[] = [];
  collectErrors(page, errors);

  // Glossary with one entry, made offline in the UI.
  await page.goto('/glossar');
  await page.getByRole('button', { name: 'Neues Glossar' }).click();
  await page.getByLabel('Name').fill('Klinik');
  await page.getByRole('button', { name: 'Speichern' }).click();
  await page.getByRole('link', { name: /Klinik/ }).click();
  await page.getByRole('button', { name: 'Neuer Eintrag' }).click();
  await page.getByLabel('Begriff', { exact: true }).fill('Herzinfarkt');
  await page.locator('summary').filter({ hasText: 'Latein und Synonyme' }).click();
  await page.getByLabel('Lateinische Form').fill('Infarctus myocardii');
  await page.getByLabel('Kurzerklärung').fill('Absterben von Herzmuskelgewebe.');
  await page
    .getByLabel('Ausführliche Erklärung')
    .fill('Ausführlich: Verschluss eines Herzkranzgefäßes.');
  await page.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByRole('list', { name: 'Einträge' })).toContainText('Herzinfarkt');

  // Deck whose preset links the first occurrence of a term.
  const deckId = await createDeck(page, 'Notfall');
  await page.goto(`/decks/${deckId}`);
  await page.getByRole('link', { name: 'Lerneinstellungen' }).click();
  await page.getByTestId('settings-glossary').locator('summary').click();
  await page.getByLabel('Begriffe automatisch markieren', { exact: true }).selectOption({
    label: 'Nur beim ersten Mal',
  });
  await expect(page.getByLabel('Begriffe automatisch markieren', { exact: true })).toHaveValue(
    'first',
  );
  await page.getByTestId('settings-expert').locator('summary').click();
  await page
    .getByLabel('Reihenfolge beim Üben ganzer Stapel', { exact: true })
    .selectOption({ label: 'Wie im Stapel sortiert' });
  await expect(page.getByLabel('Reihenfolge beim Üben ganzer Stapel', { exact: true })).toHaveValue(
    'fixed',
  );

  await openNewNote(page, deckId, 'Basis');
  await saveNote(
    page,
    'Wie erkennt man einen Herzinfarkt? Ein Herzinfarkt zeigt sich früh.',
    'Brustschmerz',
  );
  await openNewNote(page, deckId, 'Basis');
  await saveNote(page, 'Zweite Frage', 'Zweite Antwort');

  await page.goto(`/decks/${deckId}`);
  await expect(page.getByTestId('note-list').getByRole('listitem')).toHaveCount(2);

  await page.goto(`/study/${deckId}?selection=all`);
  const term = page.getByRole('button', { name: 'Herzinfarkt' });
  // First occurrence only: one linked term although the word appears twice.
  await expect(term).toHaveCount(1);
  await term.click();
  const popup = page.getByRole('dialog', { name: 'Herzinfarkt' });
  await expect(popup).toContainText('Infarctus myocardii');
  await expect(popup).toContainText('Absterben von Herzmuskelgewebe.');

  await popup.getByRole('button', { name: 'Mehr' }).click();
  const overlay = page.getByRole('dialog', { name: 'Herzinfarkt' });
  await expect(overlay).toContainText('Verschluss eines Herzkranzgefäßes');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(term).toBeFocused();

  // Enter opens it again, Escape closes it.
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog', { name: 'Herzinfarkt' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);

  // The session was never touched: the same card is there, reveal and rating still work.
  await expect(page.getByTestId('study-card')).toContainText('Wie erkennt man einen');
  await page.getByRole('button', { name: 'Aufdecken' }).click();
  await expect(page.getByTestId('study-back')).toContainText('Brustschmerz');
  await page.getByRole('button', { name: /^Gewusst/ }).click();
  await expect(page.getByTestId('study-card')).toContainText('Zweite Frage');

  expect(errors).toEqual([]);
});

test('glossary: learn entries as cards, a second run adds nothing', async ({ page }) => {
  await page.goto('/glossar');
  await page.getByRole('button', { name: 'Neues Glossar' }).click();
  await page.getByLabel('Name').fill('Wörter');
  await page.getByRole('button', { name: 'Speichern' }).click();
  await page.getByRole('link', { name: /Wörter/ }).click();
  for (const term of ['Puls', 'Atmung']) {
    await page.getByRole('button', { name: 'Neuer Eintrag' }).click();
    await page.getByLabel('Begriff', { exact: true }).fill(term);
    await page.getByLabel('Kurzerklärung').fill(`${term} messen.`);
    await page.getByRole('button', { name: 'Speichern' }).click();
    await expect(page.getByRole('list', { name: 'Einträge' })).toContainText(term);
  }
  const deckId = await createDeck(page, 'Basiswissen');
  await page.goto('/glossar');
  await page.getByRole('link', { name: /Wörter/ }).click();
  await page.getByRole('button', { name: 'Als Karten lernen' }).click();
  await page.getByRole('combobox', { name: 'Stapel' }).selectOption({ label: 'Basiswissen' });
  await page.getByRole('button', { name: 'Karten anlegen' }).click();
  await expect(page.getByRole('status')).toContainText('2 neu angelegt, 0 gab es schon.');
  await page.getByRole('button', { name: 'Karten anlegen' }).click();
  await expect(page.getByRole('status')).toContainText('0 neu angelegt, 2 gab es schon.');
  await page.goto(`/decks/${deckId}`);
  const notes = page.getByTestId('note-list');
  await expect(notes.getByRole('listitem')).toHaveCount(2);
});
