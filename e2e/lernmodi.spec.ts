import { expect, test, type Page } from '@playwright/test';
import { collectErrors, createDeck, openNewNote, readLogs } from './helpers.js';

// Konzept 4.9: mock exam, scratch pad and the quiz for two, through the real UI.

async function saveNote(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByTestId('note-list')).toBeVisible();
}

async function addBasic(page: Page, deckId: string, front: string, back: string): Promise<void> {
  await openNewNote(page, deckId, 'Basis');
  await page.getByLabel('Vorderseite', { exact: true }).fill(front);
  await page.getByLabel('Rückseite', { exact: true }).fill(back);
  await saveNote(page);
}

/** Number of painted pixels of the scratch pad. */
function painted(page: Page): Promise<number> {
  return page.getByTestId('scratch-canvas').evaluate((el) => {
    const canvas = el as HTMLCanvasElement;
    const { data } = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height);
    let n = 0;
    for (let i = 3; i < data.length; i += 4) if (data[i] !== 0) n += 1;
    return n;
  });
}

async function scribble(page: Page): Promise<void> {
  const canvas = page.getByTestId('scratch-canvas');
  await canvas.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  const box = (await canvas.boundingBox())!;
  await page.mouse.move(box.x + 30, box.y + 30);
  await page.mouse.down();
  await page.mouse.move(box.x + 180, box.y + 90, { steps: 8 });
  await page.mouse.up();
}

test('mock exam offline: nothing revealed, self-assessment, result and logs', async ({
  page,
  context,
}) => {
  const errors: string[] = [];
  collectErrors(page, errors);
  const deckId = await createDeck(page, 'Kardiologie');

  await openNewNote(page, deckId, 'Auswahl');
  await page.getByLabel('Frage', { exact: true }).fill('Welches Organ pumpt Blut?');
  await page.getByLabel('Text der Option 1').fill('Herz');
  await page.getByLabel('Text der Option 2').fill('Leber');
  await saveNote(page);
  await openNewNote(page, deckId, 'Freitext');
  await page.getByLabel('Frage', { exact: true }).fill('Erkläre die Systole.');
  await page.getByLabel('Musterlösung', { exact: true }).fill('Anspannung und Auswurf');
  await saveNote(page);

  await page.goto('/pruefungen');
  await page.getByRole('link', { name: 'Probeklausur', exact: true }).click();
  await expect(page.getByTestId('mock-available')).toHaveText('2 passende Fragen');
  await context.setOffline(true);
  await page.getByLabel(/Zeitlimit/).fill('30');
  await page.getByRole('button', { name: 'Probeklausur starten' }).click();
  await expect(page.getByTestId('mock-time')).toHaveText('Noch 30 Minuten');

  for (let i = 0; i < 2; i++) {
    await expect(page.getByText(`Frage ${i + 1} von 2`)).toBeVisible();
    await expect(page.getByText('Anspannung und Auswurf')).toHaveCount(0);
    const herz = page.getByRole('radio', { name: 'Herz' });
    if (await herz.isVisible()) await herz.click();
    else await page.getByLabel('Deine Antwort').fill('Der Muskel zieht sich zusammen');
    if (i === 0) await page.getByRole('button', { name: 'Weiter' }).click();
  }
  await page.getByRole('button', { name: 'Abgeben' }).click();
  await expect(page.getByText('Anspannung und Auswurf')).toBeVisible();
  await page.getByRole('button', { name: 'Noch nicht' }).click();
  await page.getByRole('button', { name: 'Auswertung ansehen' }).click();

  await expect(page.getByTestId('mock-score')).toHaveText('50 %');
  await expect(page.getByTestId('mock-deck')).toContainText('Kardiologie: 1 von 2');
  await expect(page.getByText(/Deine Planung bleibt unverändert/)).toBeVisible();
  expect(await readLogs(page)).toHaveLength(2);

  await page.getByRole('link', { name: 'Falsche jetzt üben' }).click();
  await expect(page.getByTestId('study-progress')).toHaveText('Karte 1 von 1');
  await expect(page.getByTestId('free-text-card')).toBeVisible();
  expect(errors).toEqual([]);
});

test('scratch pad: draw, keep after revealing, empty on the next card, choice remembered', async ({
  page,
}) => {
  const errors: string[] = [];
  collectErrors(page, errors);
  const deckId = await createDeck(page, 'Kritzeln');
  await addBasic(page, deckId, 'Erste Frage', 'A');
  await addBasic(page, deckId, 'Zweite Frage', 'B');

  await page.goto(`/study/${deckId}?selection=all`);
  await page.getByRole('button', { name: 'Kritzelblock' }).click();
  expect(await painted(page)).toBe(0);
  await scribble(page);
  const ink = await painted(page);
  expect(ink).toBeGreaterThan(100);

  await page.getByRole('button', { name: 'Aufdecken' }).click();
  await expect(page.getByTestId('study-back')).toBeVisible();
  expect(await painted(page)).toBe(ink);
  await page.getByRole('button', { name: 'Strich zurück' }).click();
  expect(await painted(page)).toBe(0);
  await scribble(page);

  await page.keyboard.press('2');
  await expect(page.getByTestId('study-progress')).toHaveText('Karte 2 von 2');
  expect(await painted(page)).toBe(0);

  // Remembered across a reload (the running session is offered again first).
  await page.reload();
  await page.getByRole('dialog').getByRole('button').first().click();
  await expect(page.getByTestId('scratch-canvas')).toBeVisible();
  expect(errors).toEqual([]);
});

test('quiz for two: question and solution together, nothing is written', async ({ page }) => {
  const errors: string[] = [];
  collectErrors(page, errors);
  const deckId = await createDeck(page, 'Zusammen');
  await addBasic(page, deckId, 'Frage eins', 'Antwort eins');
  await addBasic(page, deckId, 'Frage zwei', 'Antwort zwei');

  await page.goto(`/study/${deckId}`);
  await page.getByRole('button', { name: 'Auswahl', exact: true }).click();
  await page.getByRole('link', { name: 'Zu zweit abfragen' }).click();
  const card = page.getByTestId('pair-card');
  await expect(card).toContainText('Frage');
  await expect(card.getByTestId('study-back')).toContainText('Antwort');
  await page.getByRole('button', { name: 'Gewusst', exact: true }).click();
  await page.getByRole('button', { name: 'Weiter' }).click();
  await expect(page.getByTestId('pair-result')).toHaveText(
    'Gewusst: 1 · Nicht gewusst: 0 · Übersprungen: 1',
  );
  expect(await readLogs(page)).toHaveLength(0);
  expect(errors).toEqual([]);
});
