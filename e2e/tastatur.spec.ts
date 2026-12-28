import { expect, test, type Page } from '@playwright/test';
import {
  collectErrors,
  createDeck,
  openNewNote,
  readLogs,
  openMore,
  closeMore,
} from './helpers.js';

const save = async (page: Page) => {
  await page.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByTestId('note-list')).toBeVisible();
};
const focused = (page: Page) => page.locator(':focus');

test('from the deck list to a rated card without a mouse', async ({ page }) => {
  const errors: string[] = [];
  collectErrors(page, errors);
  await createDeck(page, 'Botanik');
  const deckId = await createDeck(page, 'Zoologie');
  await openNewNote(page, deckId, 'Basis');
  await page.getByLabel('Vorderseite', { exact: true }).fill('Größtes Landtier?');
  await page.getByLabel('Rückseite', { exact: true }).fill('Elefant');
  await save(page);

  await page.goto('/einstellungen');
  await expect(page.getByRole('heading', { name: 'Einstellungen' })).toBeVisible();
  await page.keyboard.press('g');
  await page.keyboard.press('s');
  await expect(page.getByRole('link', { name: 'Zoologie', exact: true })).toBeVisible();
  // Two decks and none focused: L must not guess.
  await page.keyboard.press('l');
  await expect(page).toHaveURL(/\/decks$/);
  await page.keyboard.press('ArrowDown');
  await expect(focused(page)).toHaveText('Botanik');
  await page.keyboard.press('ArrowDown');
  await expect(focused(page)).toHaveText('Zoologie');
  await page.keyboard.press('l');

  await expect(page.getByText('Größtes Landtier?')).toBeVisible();
  await page.keyboard.press('Space');
  const answer = page.getByRole('region', { name: 'Antwort' });
  await expect(answer).toContainText('Elefant');
  await page.keyboard.press('ArrowLeft');
  await expect(focused(page)).toContainText('Nicht gewusst');
  await page.keyboard.press('ArrowRight');
  await expect(focused(page)).toContainText('Gewusst (vollständig)');
  await page.keyboard.press('Enter');
  await expect.poll(async () => (await readLogs(page)).length).toBe(1);
  expect(errors).toEqual([]);
});

test('the space bar folds the options of a card open and shut', async ({ page }) => {
  const deckId = await createDeck(page, 'Zoologie');
  await openNewNote(page, deckId, 'Basis');
  await page.getByLabel('Vorderseite', { exact: true }).fill('Größtes Landtier?');
  await page.getByLabel('Rückseite', { exact: true }).fill('Elefant');
  await save(page);
  const row = page.getByRole('button', { name: 'Optionen für Größtes Landtier?' });
  const view = page.getByRole('link', { name: 'Ansehen' });
  await row.focus();
  await page.keyboard.press('Space');
  await expect(view).toBeVisible();
  await page.keyboard.press('Space');
  await expect(view).toHaveCount(0);
  // Opened with the mouse, and from a link inside the options.
  await row.click();
  await page.keyboard.press('Space');
  await expect(view).toHaveCount(0);
  await row.click();
  await view.focus();
  await page.keyboard.press('Space');
  await expect(view).toHaveCount(0);
  await expect(row).toBeFocused();
  // Without motion the full height is there at once, so the page can scroll to the options.
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const height = await row.evaluate(async (button) => {
    (button as HTMLElement).click();
    await new Promise((done) => requestAnimationFrame(done));
    return document.querySelector('.ka-unfold')!.getBoundingClientRect().height;
  });
  expect(height).toBeGreaterThan(150);
});

test('single keys never leave a half-filled form', async ({ page }) => {
  const deckId = await createDeck(page, 'Entwurf');
  await openNewNote(page, deckId, 'Basis');
  await page.getByLabel('Vorderseite', { exact: true }).fill('Noch nicht fertig');
  await openMore(page);
  await page.getByLabel(/^Umkehrkarte/).check();
  await closeMore(page);
  await page.keyboard.press('/');
  await page.keyboard.press('g');
  await page.keyboard.press('s');
  await expect(page.getByLabel('Vorderseite', { exact: true })).toHaveValue('Noch nicht fertig');
  await expect(page).toHaveURL(/\/notes\/new$/);
});

test('match by keyboard: the focus moves on by itself, Enter checks at the end', async ({
  page,
}) => {
  const deckId = await createDeck(page, 'Paare');
  await openNewNote(page, deckId, 'Zuordnen');
  await page.getByLabel('Aufgabe', { exact: true }).fill('Hauptstädte');
  await page.getByLabel('Links in Paar 1').fill('Italien');
  await page.getByLabel('Rechts in Paar 1').fill('Rom');
  await page.getByLabel('Links in Paar 2').fill('Spanien');
  await page.getByLabel('Rechts in Paar 2').fill('Madrid');
  await save(page);
  await page.goto(`/study/${deckId}?selection=all`);
  await expect(page.getByTestId('match-card')).toBeVisible();

  // Italien is open: digits take an answer, arrows and Enter as well, Backspace takes it back.
  const joined = page.locator('[data-testid="match-left"][data-state="joined"]');
  const answer = (name: string) =>
    page.getByTestId('match-right').filter({ hasText: name }).getByRole('button');
  await page.keyboard.press((await answer('Rom').getAttribute('aria-keyshortcuts'))!);
  await expect(joined).toHaveText('Italien');
  await expect(answer('Madrid')).toBeFocused();
  await page.keyboard.press('Backspace');
  await expect(joined).toHaveCount(0);
  for (let i = 0; i < 4 && !(await focused(page).innerText()).includes('Rom'); i++)
    await page.keyboard.press('ArrowDown');
  await expect(answer('Rom')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(answer('Madrid')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(joined).toHaveCount(2);
  await page.keyboard.press('Enter');
  await expect(page.locator('[data-testid="match-left"][data-state="right"]')).toHaveCount(2);
});

test('sequence by keyboard: Alt and arrow move the step, the focus stays on it', async ({
  page,
}) => {
  const deckId = await createDeck(page, 'Schritte');
  await openNewNote(page, deckId, 'Pfeilkette');
  await page.getByLabel('Aufgabe', { exact: true }).fill('Zwei Schritte');
  await page.getByLabel('Text von Schritt 1').fill('Erstens');
  await page.getByLabel('Text von Schritt 2').fill('Zweitens');
  await save(page);
  await page.goto(`/study/${deckId}?selection=all`);
  const steps = page.getByTestId('sequence-step');
  await expect(steps.first()).toContainText('Zweitens');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Alt+ArrowDown');
  await expect(steps.first()).toContainText('Erstens');
  await expect(focused(page)).toHaveAccessibleName('Schritt an Position 2 ziehen');
});

test('free text: Ctrl and Enter reveal while typing', async ({ page }) => {
  const deckId = await createDeck(page, 'Freitext');
  await openNewNote(page, deckId, 'Freitext');
  await page.getByLabel('Frage', { exact: true }).fill('Was ist Tau?');
  await page.getByLabel('Musterlösung', { exact: true }).fill('Kondensiertes Wasser');
  await save(page);
  await page.goto(`/study/${deckId}?selection=all`);
  await expect(page.getByText('Was ist Tau?')).toBeVisible();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.type('Wasser z1');
  await page.keyboard.press('Control+Enter');
  await expect(page.getByTestId('free-text-own')).toContainText('Wasser z1');
  await expect(page.getByTestId('free-text-model')).toContainText('Kondensiertes Wasser');
});
