import { expect, test, type Page } from '@playwright/test';
import { collectErrors, createDeck, openNewNote, openDetails, closeMore } from './helpers.js';

/** Creates a basic note through the editor, optionally with a source and a link. */
async function addNote(
  page: Page,
  deckId: string,
  front: string,
  options: { cite?: boolean; link?: string } = {},
) {
  await openNewNote(page, deckId, 'Basis');
  await page.getByRole('textbox', { name: 'Vorderseite' }).fill(front);
  await page.getByRole('textbox', { name: 'Rückseite' }).fill('Antwort');
  if (options.cite) {
    await openDetails(page, 'Belege');
    await page.getByLabel('Seite', { exact: true }).fill('12');
    await page.getByRole('button', { name: 'Beleg hinzufügen' }).click();
    await closeMore(page);
  }
  if (options.link) {
    await openDetails(page, 'Verknüpfungen');
    const editor = page.getByTestId('links-editor');
    await editor.getByText('Neue Verknüpfung').click();
    await editor.getByLabel('Notiz suchen').fill(options.link);
    await editor.getByRole('button', { name: `${options.link} auswählen` }).click();
    await editor.getByRole('button', { name: 'Verknüpfung hinzufügen' }).click();
    await closeMore(page);
  }
  await page.getByRole('button', { name: 'Speichern' }).click();
  await expect(page).toHaveURL(new RegExp(`/decks/${deckId}$`));
}

const fontSize = (page: Page) =>
  page
    .getByTestId('study-card')
    .locator('.markdown')
    .first()
    .evaluate((el) => parseFloat(getComputedStyle(el).fontSize));

test('keeps the reading settings and applies them to the card only', async ({ page }) => {
  const errors: string[] = [];
  collectErrors(page, errors);
  const deck = await createDeck(page, 'Lesen');
  await addNote(page, deck, 'Große Schrift');

  await page.goto(`/study/${deck}`);
  const before = await fontSize(page);

  await page.goto('/einstellungen/aussehen');
  const heading = page.getByRole('heading', { name: 'Aussehen' });
  const headingSize = await heading.evaluate((el) => getComputedStyle(el).fontSize);
  await page.getByRole('radio', { name: 'Sehr groß' }).check();
  await page.getByRole('radio', { name: 'Sehr weit' }).check();
  expect(await heading.evaluate((el) => getComputedStyle(el).fontSize)).toBe(headingSize);
  await page.reload();
  await expect(page.getByRole('radio', { name: 'Sehr groß' })).toBeChecked();

  await page.goto(`/study/${deck}`);
  expect(await fontSize(page)).toBeCloseTo(before * 1.3, 1);
  expect(errors).toEqual([]);
});

test('marks cards after a new source version and clears the mark while studying', async ({
  page,
}) => {
  const errors: string[] = [];
  collectErrors(page, errors);
  await page.goto('/quellen');
  await page.getByRole('button', { name: 'Neue Quelle' }).click();
  await page.getByLabel('Kürzel').fill('NS');
  await page.getByLabel('Titel').fill('Lehrbuch');
  await page.getByLabel('Version').fill('2025');
  await page.getByRole('button', { name: 'Speichern' }).click();

  const deck = await createDeck(page, 'Belege');
  await addNote(page, deck, 'Puls messen', { cite: true });

  await page.goto('/quellen');
  await page.getByRole('button', { name: 'Quelle NS bearbeiten' }).click();
  await page.getByLabel('Version').fill('2027');
  await page.getByRole('button', { name: 'Speichern' }).click();
  await page
    .getByRole('alertdialog')
    .getByRole('button', { name: 'Markieren', exact: true })
    .click();
  await page.getByRole('link', { name: 'Zu prüfende Karten zu NS' }).click();
  await expect(page).toHaveURL(/\/karten\?q=/);
  await expect(page.getByText('Puls messen')).toBeVisible();

  await page.goto(`/study/${deck}`);
  await page.getByRole('button', { name: 'Aufdecken' }).click();
  await page.getByRole('button', { name: 'Geprüft' }).click();
  await expect(page.getByTestId('review-needed')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('warns about the coming load and shows the network of links', async ({ page }) => {
  const errors: string[] = [];
  collectErrors(page, errors);
  const deck = await createDeck(page, 'Netz');
  await addNote(page, deck, 'Organversagen');
  await addNote(page, deck, 'Sepsis', { link: 'Organversagen' });

  await page.goto('/statistik');
  await expect(page.getByRole('heading', { name: 'So viel kommt auf dich zu' })).toBeVisible();
  await expect(page.getByTestId('load-mean')).toContainText('Minuten am Tag');

  await page.goto('/decks');
  await page.getByRole('link', { name: 'Kartennetz' }).click();
  const graph = page.getByTestId('link-graph');
  await expect(graph.locator('[data-node="note"]')).toHaveCount(2);
  await graph.getByRole('button', { name: 'Vorschau: Sepsis' }).click();
  await expect(page.getByTestId('note-preview')).toContainText('Sepsis');
  await page.getByRole('button', { name: 'Schließen' }).click();
  await page.getByRole('button', { name: 'Vergrößern' }).click();

  // From the box in the study view into the neighbourhood of the shown note.
  await page.goto(`/study/${deck}`);
  await page.getByRole('button', { name: 'Aufdecken' }).click();
  await page.getByRole('link', { name: 'Netz ansehen' }).click();
  await expect(page).toHaveURL(/\/verknuepfungen\?notiz=/);
  await expect(page.getByTestId('link-graph').locator('[data-node="note"]')).toHaveCount(2);
  expect(errors).toEqual([]);
});
