import { expect, test, type Page } from '@playwright/test';
import {
  collectErrors,
  createDeck,
  openNewNote,
  readLogs,
  openMore,
  closeMore,
} from './helpers.js';
import { flowPackage } from './fixtures/lernpaket.js';

/** Saves the open note and waits for the deck page. */
async function saveNote(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByTestId('note-list')).toBeVisible();
}

const study = (page: Page, deckId: string) => page.goto(`/study/${deckId}?selection=all`);
const rated = (page: Page) => expect.poll(async () => (await readLogs(page)).length);

test('sequence: create it, sort it and check it', async ({ page }) => {
  const errors: string[] = [];
  collectErrors(page, errors);
  const deckId = await createDeck(page, 'Kette');
  await openNewNote(page, deckId, 'Pfeilkette');
  await page.getByLabel('Aufgabe', { exact: true }).fill('Vom Samen zur Frucht');
  await page.getByLabel('Text von Schritt 1').fill('Keimung');
  await page.getByLabel('Text von Schritt 2').fill('Blüte');
  await page.getByRole('button', { name: 'Schritt hinzufügen' }).click();
  await page.getByLabel('Text von Schritt 3').fill('Frucht');
  await saveNote(page);

  await study(page, deckId);
  const steps = page.getByTestId('sequence-step');
  await expect(steps).toHaveCount(3);
  const shown = () => steps.allInnerTexts().then((all) => all.map((t) => t.trim()));
  expect(await shown()).not.toEqual(['Keimung', 'Blüte', 'Frucht']);
  // Bubble the steps into place with the arrow buttons.
  for (const [target, text] of ['Keimung', 'Blüte'].entries()) {
    for (let at = (await shown()).indexOf(text); at > target; at--) {
      await page.getByRole('button', { name: `Schritt an Position ${at + 1} nach oben` }).click();
    }
  }
  await page.getByRole('button', { name: 'Prüfen' }).click();
  await expect(page.getByTestId('sequence-answer')).toHaveCount(3);
  await expect(page.locator('[data-testid="sequence-answer"][data-state="wrong"]')).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^Gewusst/ })).toHaveAttribute(
    'aria-description',
    'Empfohlen',
  );
  await page.keyboard.press('2');
  await rated(page).toBe(1);
  expect(errors).toEqual([]);
});

test('sequence: a step can be dragged to another place', async ({ page }) => {
  const deckId = await createDeck(page, 'Ziehen');
  await openNewNote(page, deckId, 'Pfeilkette');
  await page.getByLabel('Aufgabe', { exact: true }).fill('Zwei Schritte');
  await page.getByLabel('Text von Schritt 1').fill('Erstens');
  await page.getByLabel('Text von Schritt 2').fill('Zweitens');
  await saveNote(page);
  await study(page, deckId);
  const steps = page.getByTestId('sequence-step');
  await expect(steps.first()).toContainText('Zweitens');
  const from = (await page
    .getByRole('button', { name: 'Schritt an Position 1 ziehen' })
    .boundingBox())!;
  const to = (await steps.nth(1).boundingBox())!;
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(from.x + from.width / 2, to.y + to.height, { steps: 10 });
  await page.mouse.up();
  await expect(steps.first()).toContainText('Erstens');
});

test('table: explore rows and mark one; per row makes one card per row', async ({ page }) => {
  const errors: string[] = [];
  collectErrors(page, errors);
  async function fill(deckId: string, perRow: boolean) {
    await openNewNote(page, deckId, 'Steckbrief');
    await page.getByLabel('Titel', { exact: true }).fill('Der Mars');
    await page.getByLabel('Merkmal in Zeile 1').fill('Farbe');
    await page.getByLabel('Wert in Zeile 1').fill('rot');
    await page.getByRole('button', { name: 'Zeile hinzufügen' }).click();
    await page.getByLabel('Merkmal in Zeile 2').fill('Monde');
    await page.getByLabel('Wert in Zeile 2').fill('zwei');
    await openMore(page);
    if (perRow) await page.getByLabel('Eine Karte je Zeile').check();
    await expect(page.getByTestId('card-count')).toHaveText(
      perRow ? 'Erzeugt 2 Karten' : 'Erzeugt 1 Karte',
    );
    await closeMore(page);
    await saveNote(page);
  }

  const explore = await createDeck(page, 'Erkunden');
  await fill(explore, false);
  await study(page, explore);
  const rows = page.getByTestId('mark-row');
  await rows.nth(0).click();
  await expect(rows.nth(0)).toContainText('rot');
  await rows.nth(0).click();
  await expect(rows.nth(0)).toHaveAttribute('data-state', 'failed');
  await rows.nth(1).click();
  await expect(page.getByRole('button', { name: /^Nicht gewusst/ })).toHaveAttribute(
    'aria-description',
    'Empfohlen',
  );
  await page.getByRole('button', { name: /^Nicht gewusst/ }).click();
  await rated(page).toBe(1);
  expect((await readLogs(page))[0]!.failedSubItems).toHaveLength(1);

  const single = await createDeck(page, 'Zeilenweise');
  await fill(single, true);
  await study(page, single);
  const card = page.getByTestId('table-card');
  await expect(card.getByTestId('table-row')).toHaveCount(2);
  // Exactly one value is hidden: the asked one; the other row stays readable.
  await expect(card.getByRole('button', { name: 'Gesuchter Wert, verdeckt' })).toHaveCount(1);
  await page.getByRole('button', { name: 'Aufdecken' }).click();
  await expect(card).toContainText('rot');
  await expect(card).toContainText('zwei');
  expect(errors).toEqual([]);
});

test('mnemonic: take the letters from the word and uncover them', async ({ page }) => {
  const errors: string[] = [];
  collectErrors(page, errors);
  const deckId = await createDeck(page, 'Merken');
  await openNewNote(page, deckId, 'Merkwort');
  await page.getByLabel('Merkwort').fill('NO');
  await page.getByRole('button', { name: 'Buchstaben aus dem Wort übernehmen' }).click();
  await page.getByLabel('Bedeutung in Zeile 1').fill('Norden');
  await page.getByLabel('Bedeutung in Zeile 2').fill('Osten');
  await saveNote(page);

  await study(page, deckId);
  const rows = page.getByTestId('mark-row');
  await rows.nth(0).click();
  await expect(rows.nth(0)).toContainText('Norden');
  await expect(page.getByTestId('mnemonic-card')).not.toContainText('Osten');
  await page.getByRole('button', { name: 'Alle aufdecken' }).click();
  await expect(rows.nth(1)).toContainText('Osten');
  await expect(page.getByRole('button', { name: /^Gewusst/ })).toBeVisible();
  await page.keyboard.press('2');
  await rated(page).toBe(1);
  expect(errors).toEqual([]);
});

test('match: assign left to right and check', async ({ page }) => {
  const errors: string[] = [];
  collectErrors(page, errors);
  const deckId = await createDeck(page, 'Paare');
  await openNewNote(page, deckId, 'Zuordnen');
  await page.getByLabel('Aufgabe', { exact: true }).fill('Welches Tier macht was?');
  await page.getByLabel('Links in Paar 1').fill('Katze');
  await page.getByLabel('Rechts in Paar 1').fill('miau');
  await page.getByLabel('Links in Paar 2').fill('Hund');
  await page.getByLabel('Rechts in Paar 2').fill('wuff');
  await saveNote(page);

  await study(page, deckId);
  const card = page.getByTestId('match-card');
  // Drawn by hand, taken back, then joined with one tap per pair.
  const at = async (id: string, text: string) => {
    const spot = (await card.getByTestId(id).filter({ hasText: text }).boundingBox())!;
    return { x: spot.x + spot.width / 2, y: spot.y + spot.height / 2 };
  };
  // Waits until the card has come in.
  await card.getByTestId('match-left').first().hover();
  const from = await at('match-left', 'Hund');
  const to = await at('match-right', 'miau');
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 5 });
  await page.mouse.up();
  await expect(card.getByTestId('match-line')).toHaveCount(1);
  await expect(card.locator('[data-testid="match-left"][data-state="joined"]')).toHaveText('Hund');
  await card.getByTestId('match-left').filter({ hasText: 'Hund' }).click();
  await expect(card.getByTestId('match-line')).toHaveCount(0);
  await card.getByTestId('match-right').filter({ hasText: 'wuff' }).click();
  await card.getByTestId('match-right').filter({ hasText: 'miau' }).click();
  await expect(card.getByTestId('match-line')).toHaveCount(2);
  // Checking colours the board, nothing changes its place.
  expect(await at('match-right', 'miau')).toEqual(to);
  // The last tap keeps no focus, so the key on the button works.
  await page.keyboard.press('Space');
  await expect(card.locator('[data-testid="match-left"][data-state="right"]')).toHaveCount(2);
  expect(await at('match-right', 'miau')).toEqual(to);
  await page.keyboard.press('2');
  await rated(page).toBe(1);
  expect(errors).toEqual([]);
});

test('flow: write a branch, turn the boxes over and mark one', async ({ page }) => {
  const errors: string[] = [];
  collectErrors(page, errors);
  const deckId = await createDeck(page, 'Pflanzen');
  await openNewNote(page, deckId, 'Ablauf');
  await page.getByLabel('Aufgabe', { exact: true }).fill('Die Pflanze welkt');
  await page.getByLabel('Text von Kasten 1').fill('Erde trocken?');
  await page.getByLabel('Text von Kasten 2').fill('Gießen');
  await page.getByRole('button', { name: 'Kasten hinzufügen' }).click();
  await page.getByLabel('Text von Kasten 3').fill('Heller stellen');
  await page.getByLabel('Text von Kasten 1').click();
  await page.getByLabel('Beschriftung von Weg 1 aus Kasten 1').fill('ja');
  await page.getByRole('button', { name: 'Weiteren Weg aus Kasten 1 hinzufügen' }).click();
  await page.getByLabel('Beschriftung von Weg 2 aus Kasten 1').fill('nein');
  await page.getByLabel('Text von Kasten 2').click();
  await page.getByRole('button', { name: 'Weg 1 aus Kasten 2 entfernen' }).click();
  await saveNote(page);

  await study(page, deckId);
  const boxes = page.getByTestId('flow-box');
  await expect(boxes).toHaveCount(3);
  await expect(page.getByText('Gießen')).toBeHidden();
  // The card comes in with a small movement; the places count once it stands still.
  await page.waitForFunction(() =>
    document.getAnimations().every((a) => a.playState !== 'running'),
  );
  // The two ways stand side by side below the question.
  const [question, water, light] = await Promise.all(
    [0, 1, 2].map(async (i) => (await boxes.nth(i).boundingBox())!),
  );
  expect(water!.y).toBeGreaterThan(question!.y + question!.height);
  expect(light!.y).toBe(water!.y);
  expect(light!.x).toBeGreaterThan(water!.x + water!.width);

  await boxes.nth(0).click();
  await boxes.nth(1).click();
  await expect(page.getByText('Gießen')).toBeVisible();
  await expect(page.getByText('Heller stellen')).toBeHidden();
  // Turning a box over moves nothing.
  expect(await boxes.nth(2).boundingBox()).toEqual(light);
  await boxes.nth(1).click();
  await boxes.nth(2).click();
  await page.getByRole('button', { name: /^Nicht gewusst/ }).click();
  await rated(page).toBe(1);
  expect((await readLogs(page))[0]!.failedSubItems).toHaveLength(1);
  expect(errors).toEqual([]);
});

test('flow: a chart as in its original, on every screen, and its readable view', async ({
  page,
}) => {
  const errors: string[] = [];
  collectErrors(page, errors);
  await page.goto('/daten');
  await page.getByTestId('import-open').click();
  await page
    .getByTestId('import-file')
    .setInputFiles({ name: 'a.lernpaket', mimeType: 'application/zip', buffer: flowPackage() });
  await page.getByTestId('import-start').click();
  await expect(page.getByTestId('import-report')).toBeVisible();
  await page.goto('/decks');
  await page.getByRole('link', { name: 'Ablaufstapel lernen' }).click();

  const sheet = page.getByTestId('flow-original');
  await expect(sheet).toBeVisible();
  await page.waitForFunction(() =>
    document.getAnimations().every((a) => a.playState !== 'running'),
  );
  // The places are those of the original, whatever the size of the screen.
  const frame = (await sheet.boundingBox())!;
  const place = async (text: string) => {
    const b = (await sheet.getByTestId('flow-box').filter({ hasText: text }).boundingBox())!;
    const share = frame.width / 800;
    return [(b.x - frame.x) / share, (b.y - frame.y) / share, b.width / share, b.height / share];
  };
  const near = (values: number[]) => values.map((v): unknown => expect.closeTo(v, -0.5));
  expect(await place('Pflanze welkt')).toEqual(near([260, 20, 280, 60]));
  expect(await place('Topf wiegen')).toEqual(near([20, 280, 210, 60]));

  const water = page.getByRole('button', { name: /^Kasten 3/ });
  await expect(water).toHaveAttribute('data-state', 'hidden');
  await water.click();
  await expect(water).toHaveAttribute('data-state', 'open');
  // Too small to read on a phone, so the text appears once more in a bubble.
  await expect(page.getByTestId('flow-bubble')).toHaveCount(frame.width < 500 ? 1 : 0);

  await page.getByRole('radio', { name: 'Gut lesbar' }).check();
  await expect(sheet).toHaveCount(0);
  await expect(page.getByTestId('flow-box')).toHaveCount(5);
  await expect(page.getByTestId('flow-box').nth(2)).toHaveAttribute('data-state', 'open');
  expect(errors).toEqual([]);
});
