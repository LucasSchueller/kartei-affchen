import { expect, test, type Page } from '@playwright/test';
import { createDeck, openNewNote } from './helpers.js';

// Findings of the audit from December 2026: nothing may be pushed off a phone screen.

const LONG = 'Thrombozytenaggregationshemmungsnebenwirkungsübersicht';

/** Pixels the page can be scrolled sideways. */
const overflow = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

async function saveBasic(page: Page, deckId: string, front: string, back: string): Promise<void> {
  await openNewNote(page, deckId, 'Basis');
  await page.getByRole('textbox', { name: 'Vorderseite' }).fill(front);
  await page.getByRole('textbox', { name: 'Rückseite' }).fill(back);
  await page.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByTestId('note-list')).toContainText(front.slice(0, 12));
}

test.use({ viewport: { width: 360, height: 740 } });

test('long words and wide tables stay inside a phone screen, also held sideways', async ({
  page,
}) => {
  const deckId = await createDeck(page, LONG);
  const header = `| ${LONG} | Dosis | ${LONG} |\n|---|---|---|\n| ${LONG} | 5 mg | ${LONG} |`;
  await saveBasic(page, deckId, `Frage ${LONG}`, header);

  await page.goto(`/study/${deckId}`);
  await page.getByRole('button', { name: 'Aufdecken' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Aufgedeckt' })).toBeAttached();
  const table = page.locator('.markdown table');
  await expect(table).toBeVisible();
  expect(await table.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);
  expect(await overflow(page)).toBe(0);

  await page.setViewportSize({ width: 740, height: 360 });
  const dock = (await page.getByTestId('study-dock').boundingBox())!;
  expect(dock.height).toBeLessThan(100);
  await page.setViewportSize({ width: 360, height: 740 });
  await page.getByTestId('study-dock').getByRole('button').first().click();

  for (const path of ['/karten', '/statistik', '/decks', `/decks/${deckId}`]) {
    await page.goto(path);
    await expect(page.locator('main h2').first()).toBeVisible();
    if (path === '/statistik') await expect(page.getByTestId('progress-table')).toBeVisible();
    expect(await overflow(page), path).toBe(0);
  }
});

test('changing the page moves the focus to its heading', async ({ page }) => {
  await createDeck(page, 'Fokus');
  await page.getByRole('link', { name: 'Fokus', exact: true }).click();
  await expect(page.getByRole('heading', { level: 2 }).first()).toBeFocused();
});

test('a glossary entry is only deleted after a question', async ({ page }) => {
  await page.goto('/glossar');
  await page.getByRole('button', { name: 'Neues Glossar' }).click();
  await page.getByLabel('Name').fill('Klinik');
  await page.getByRole('button', { name: 'Speichern' }).click();
  await page.getByRole('link', { name: /Klinik/ }).click();
  await page.getByRole('button', { name: 'Neuer Eintrag' }).click();
  await page.getByLabel('Begriff', { exact: true }).fill('Angina');
  await page.getByRole('button', { name: 'Speichern' }).click();

  await page.getByRole('button', { name: 'Eintrag Angina bearbeiten' }).click();
  await page.getByLabel('Kurzerklärung').fill('Enge');
  const remove = page.getByRole('button', { name: 'Eintrag löschen' });
  await remove.click();
  await page.keyboard.press('Escape');
  await expect(remove).toBeFocused();
  // Not deleting keeps what was typed in the sheet.
  await expect(page.getByLabel('Kurzerklärung')).toHaveValue('Enge');
  await remove.click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Löschen' }).click();
  await expect(page.getByText('In diesem Glossar gibt es noch keine Einträge.')).toBeVisible();
});

test('the text size of the browser changes the text of the app', async ({ page }) => {
  const deckId = await createDeck(page, 'Schriftgröße');
  await saveBasic(page, deckId, 'Frage', 'Antwort');
  const sizes = () =>
    page.evaluate(() =>
      ['body', '.ka-btn'].map((s) =>
        parseFloat(getComputedStyle(document.querySelector(s)!).fontSize),
      ),
    );
  const before = await sizes();
  // What a browser does with a bigger default font: rem follows, px does not.
  await page.addStyleTag({ content: 'html { font-size: 150% }' });
  expect(await sizes()).toEqual(before.map((n) => n * 1.5));
  expect(await overflow(page)).toBe(0);

  await openNewNote(page, deckId, 'Basis');
  await page.addStyleTag({ content: 'html { font-size: 150% }' });
  const save = await page.getByRole('button', { name: 'Speichern' }).boundingBox();
  // one line of text: the word does not break
  expect(save!.height).toBeLessThan(50);
  expect(await overflow(page)).toBe(0);
});
