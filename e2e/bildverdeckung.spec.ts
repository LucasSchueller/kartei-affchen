import { expect, test, type Page } from '@playwright/test';
import {
  canvasPoint,
  collectErrors,
  createDeck,
  drag,
  isTouch,
  makePath,
  openNewNote,
  readLogs,
  tap,
  tapAt,
  uploadImage,
  openMore,
  closeMore,
} from './helpers.js';

/** Six boxes in a 3 x 2 grid, relative to the picture. */
const GRID = [
  [0.05, 0.32, 0.3, 0.56],
  [0.37, 0.32, 0.62, 0.56],
  [0.69, 0.32, 0.94, 0.56],
  [0.05, 0.66, 0.3, 0.92],
  [0.37, 0.66, 0.62, 0.92],
  [0.69, 0.66, 0.94, 0.92],
] as const;

async function drawGrid(page: Page, touch: boolean): Promise<void> {
  for (const [i, [x0, y0, x1, y1]] of GRID.entries()) {
    await page.getByRole('button', { name: 'Rechteck' }).click();
    await drag(page, touch, await canvasPoint(page, x0, y0), await canvasPoint(page, x1, y1));
    // The new field is selected: its answer goes in right away. An empty input is the new
    // field; before that the input still belongs to the previous one.
    const answer = page.getByLabel('Antwort', { exact: true });
    await expect(answer).toHaveValue('');
    await answer.fill(`Antwort ${i + 1}`);
  }
}

test('scenario 6: six fields, reveal 4, 1, 6, mark 1, rest, one rating, field 1 stands out next time', async ({
  page,
}, testInfo) => {
  const touch = isTouch(testInfo);
  const errors: string[] = [];
  collectErrors(page, errors);

  const deckId = await createDeck(page, 'Herz');
  await openNewNote(page, deckId, 'Bildverdeckung');
  await uploadImage(page);
  await expect(page.getByTestId('io-canvas')).toBeVisible();
  await drawGrid(page, touch);
  await openMore(page);
  await expect(page.getByTestId('card-count')).toHaveText('Erzeugt 1 Karte');
  await closeMore(page);
  await page.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByTestId('note-list')).toContainText(
    'Antwort 1, Antwort 2, Antwort 3, Antwort 4, Antwort 5, Antwort 6',
  );

  // Learn: explore mode (default), fields start covered.
  await page.goto(`/study/${deckId}`);
  const field = (n: number, state = 'verdeckt') =>
    page.getByRole('button', { name: `Feld ${n}, ${state}` });
  for (const n of [1, 2, 3, 4, 5, 6]) await expect(field(n)).toBeVisible();

  for (const n of [4, 1, 6]) {
    await tap(field(n), touch);
    await expect(page.getByRole('button', { name: `Antwort ${n}`, exact: true })).toBeVisible();
  }
  // Tapping an open field again marks it as not known (Melli, question 3).
  await tap(page.getByRole('button', { name: 'Antwort 1', exact: true }), touch);
  await expect(page.getByRole('button', { name: 'Antwort 1, nicht gewusst' })).toBeVisible();
  await expect(page.getByTestId('io-mark')).toHaveCount(1);

  // Reveal the rest; a marked field recommends "not known".
  await tap(page.getByRole('button', { name: 'Alle aufdecken' }), touch);
  for (const n of [2, 3, 5]) {
    await expect(page.getByRole('button', { name: `Antwort ${n}`, exact: true })).toBeVisible();
  }
  const dock = page.getByTestId('study-dock');
  await expect(dock.getByRole('button', { name: /Nicht gewusst/ })).toHaveAttribute(
    'aria-description',
    'Empfohlen',
  );
  await page.keyboard.press('1');

  // One rating, with field 1 as the failed sub item.
  await expect.poll(async () => (await readLogs(page)).length).toBe(1);
  const [log] = await readLogs(page);
  expect(log?.failedSubItems).toHaveLength(1);

  // ADR 0013: the failed card comes back; end the session for today.
  await page.getByRole('button', { name: 'Für heute fertig' }).click();
  await expect(page.getByText('Geschafft!')).toBeVisible();

  // A day later field 1 stands out, the others do not.
  await page.clock.install({ time: Date.now() + 24 * 3600 * 1000 });
  await page.goto(`/study/${deckId}`);
  await expect(field(1, 'verdeckt, beim letzten Mal nicht gewusst')).toBeVisible();
  for (const n of [2, 3, 4, 5, 6]) await expect(field(n)).toBeVisible();
  await expect(page.locator('.io-field--previous')).toHaveCount(1);

  expect(await readLogs(page)).toHaveLength(1);
  expect(errors).toEqual([]);
});

test('a polygon and a group: grouped fields open together when learning', async ({
  page,
}, testInfo) => {
  const touch = isTouch(testInfo);
  const errors: string[] = [];
  collectErrors(page, errors);

  const deckId = await createDeck(page, 'Gruppen');
  await openNewNote(page, deckId, 'Bildverdeckung');
  await uploadImage(page);
  await expect(page.getByTestId('io-canvas')).toBeVisible();

  const answer = page.getByLabel('Antwort', { exact: true });
  await page.getByRole('button', { name: 'Rechteck' }).click();
  await drag(page, touch, await canvasPoint(page, 0.05, 0.66), await canvasPoint(page, 0.3, 0.92));
  await expect(answer).toHaveValue('');
  await answer.fill('Links');

  // Polygon: four taps, closed by tapping the first point again.
  await page.getByRole('button', { name: 'Vieleck' }).click();
  const corners = [
    await canvasPoint(page, 0.4, 0.32),
    await canvasPoint(page, 0.6, 0.32),
    await canvasPoint(page, 0.6, 0.56),
    await canvasPoint(page, 0.4, 0.56),
  ];
  for (const corner of corners) await tapAt(page, touch, corner);
  await tapAt(page, touch, corners[0]!);
  await expect(answer).toHaveValue('');
  await answer.fill('Mitte');

  await page.getByRole('button', { name: 'Rechteck' }).click();
  await drag(page, touch, await canvasPoint(page, 0.69, 0.66), await canvasPoint(page, 0.94, 0.92));
  await expect(answer).toHaveValue('');
  await answer.fill('Rechts');

  // Select the rectangle and the polygon (multi select works without a Shift key) and group.
  await page.getByRole('button', { name: 'Auswählen' }).click();
  await page.getByRole('button', { name: 'Mehrfachauswahl' }).click();
  // The last drawn field is still selected: tapping it again takes it out.
  await tapAt(page, touch, await canvasPoint(page, 0.815, 0.79));
  await tapAt(page, touch, await canvasPoint(page, 0.17, 0.79));
  await tapAt(page, touch, await canvasPoint(page, 0.5, 0.44));
  await page.getByRole('button', { name: 'Felder gruppieren' }).click();
  await expect(page.getByRole('button', { name: 'Gruppe lösen' })).toBeEnabled();
  await page.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByTestId('note-list')).toContainText('Links, Mitte, Rechts');

  // Learning: three masks make two fields; one tap on the group opens both shapes.
  await page.goto(`/study/${deckId}`);
  const fields = page.locator('g[data-field]');
  await expect(fields).toHaveCount(2);
  const group = fields.first();
  await expect(group.locator('.io-shape')).toHaveCount(2);
  await tap(group.locator('.io-shape').first(), touch);
  await expect(group).toHaveClass(/io-field--open/);
  await expect(fields.nth(1)).toHaveClass(/io-field--hidden/);
  await expect(page.getByRole('button', { name: 'Links', exact: true })).toBeVisible();

  expect(errors).toEqual([]);
});

test('fields can be drawn, moved, resized and deleted with the keyboard alone', async ({
  page,
}) => {
  const deckId = await createDeck(page, 'Tastatur');
  await openNewNote(page, deckId, 'Bildverdeckung');
  await uploadImage(page);
  const canvas = page.getByTestId('io-canvas');
  await expect(canvas.locator('canvas').first()).toBeVisible();
  const position = page.getByRole('status').filter({ hasText: 'Feld' });
  await canvas.focus();
  await page.keyboard.press('Enter');
  await expect(position).toHaveText(/Feld 1 von 1: 40 Prozent von links, 45 Prozent von oben/);
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Shift+ArrowDown');
  await expect(position).toHaveText(/42 Prozent von links, .* 20 Prozent breit, 12 Prozent hoch/);
  await page.keyboard.press('Enter');
  await expect(position).toHaveText(/Feld 2 von 2/);
  await page.keyboard.press('PageUp');
  await expect(position).toHaveText(/Feld 1 von 2: 42/);
  await page.keyboard.press('PageDown');
  await page.keyboard.press('Delete');
  await page.keyboard.press('PageDown');
  await expect(position).toHaveText(/Feld 1 von 1/);
  await page.getByLabel('Antwort', { exact: true }).fill('Aorta');
  await canvas.focus();
  await page.keyboard.press('Enter');
  await page.getByLabel('Antwort', { exact: true }).fill('Vene');
  await page.getByRole('button', { name: 'Reihenfolge ändern' }).click();
  await canvas.focus();
  await page.keyboard.press('PageUp');
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByTestId('note-list')).toContainText('Vene, Aorta');
});

test('a flow chart: cover the boxes, split the list, change the order, learn, find by text', async ({
  page,
}, testInfo) => {
  const touch = isTouch(testInfo);
  const errors: string[] = [];
  collectErrors(page, errors);

  const deckId = await createDeck(page, 'Pflanzen');
  await openNewNote(page, deckId, 'Bildverdeckung');
  await uploadImage(page, await makePath(page));
  await expect(page.getByTestId('io-canvas')).toBeVisible();

  // One tap makes a field of the box, the button takes the others.
  await expect(page.getByRole('button', { name: 'Alle 5 Kästen verdecken' })).toBeVisible();
  await tapAt(page, touch, await canvasPoint(page, 0.3, 0.125));
  await page.getByLabel('Antwort', { exact: true }).fill('Welke Blätter');
  await tapAt(page, touch, await canvasPoint(page, 0.8, 0.3));
  await page.getByRole('button', { name: 'Die übrigen 4 Kästen verdecken' }).click();

  await tapAt(page, touch, await canvasPoint(page, 0.75, 0.8));
  await page.getByLabel('Antwort', { exact: true }).fill('gelbe Ränder\nweiche Stiele\nGeruch');
  await page.getByRole('button', { name: 'In 3 Zeilen teilen' }).click();

  // The blue box comes first now.
  await page.getByRole('button', { name: 'Reihenfolge ändern' }).click();
  await tapAt(page, touch, await canvasPoint(page, 0.3, 0.625));
  await page.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByTestId('note-list')).toContainText('gelbe Ränder, weiche Stiele, Geruch');

  await page.goto(`/study/${deckId}`);
  const fields = page.locator('g[data-field]');
  await expect(fields).toHaveCount(7);
  // Stickers take the colour of their box.
  await expect(page.locator('.io-field--colored')).toHaveCount(7);
  await page.getByRole('button', { name: 'Nächstes Feld' }).click();
  await expect(page.getByRole('button', { name: 'Feld 1, aufgedeckt' })).toBeVisible();
  const first = await fields.first().boundingBox();
  const frame = await page.getByTestId('io-stage').boundingBox();
  expect((first!.y + first!.height / 2 - frame!.y) / frame!.height).toBeCloseTo(0.625, 1);
  await page.getByRole('button', { name: 'Nächstes Feld' }).click();
  await expect(page.getByRole('button', { name: 'Welke Blätter', exact: true })).toBeVisible();

  await page.goto('/karten?q=stiele');
  await expect(page.getByTestId('browser-count')).toHaveText('1 Karte');
  expect(errors).toEqual([]);
});

test('an answer that differs from the box is said, a covered field stays covered in the bubble', async ({
  page,
}, testInfo) => {
  const touch = isTouch(testInfo);
  const deckId = await createDeck(page, 'Pflanzen');
  await openNewNote(page, deckId, 'Bildverdeckung');
  await uploadImage(page, await makePath(page));
  await expect(page.getByRole('button', { name: 'Alle 5 Kästen verdecken' })).toBeVisible();
  // Field 1 differs from the writing in its box; field 2 has no answer text and is partly
  // covered by field 3.
  await tapAt(page, touch, await canvasPoint(page, 0.3, 0.125));
  await page.getByLabel('Antwort', { exact: true }).fill('Zu wenig Wasser');
  await tapAt(page, touch, await canvasPoint(page, 0.3, 0.45));
  await page.getByRole('button', { name: 'Rechteck' }).click();
  await drag(page, touch, await canvasPoint(page, 0.3, 0.42), await canvasPoint(page, 0.55, 0.53));
  await page.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByTestId('note-list')).toContainText('Zu wenig Wasser');

  await page.goto(`/study/${deckId}`);
  const fields = page.locator('.io-stage g[data-field]');
  await expect(fields).toHaveCount(3);
  await tap(fields.first(), touch);
  const bubble = page.getByTestId('io-bubble');
  await expect(bubble).toHaveText('Zu wenig Wasser');

  // A tap on the bubble only closes it: nothing behind it opens or gets a mark.
  const said = (await bubble.boundingBox())!;
  await tapAt(page, touch, { x: said.x + said.width / 2, y: said.y + said.height / 2 });
  await expect(bubble).toHaveCount(0);
  await expect(page.locator('.io-stage .io-field--open')).toHaveCount(1);
  await expect(page.getByTestId('io-mark')).toHaveCount(0);

  // Beside the open field: nothing is marked. A touch browser moves such a tap onto the field by
  // itself, so this only holds for the mouse.
  if (!touch) {
    const open = (await fields.first().boundingBox())!;
    await tapAt(page, touch, { x: open.x - 6, y: open.y + open.height / 2 });
    await expect(bubble).toHaveText('Zu wenig Wasser');
    await expect(page.getByTestId('io-mark')).toHaveCount(0);
  }

  await tapAt(page, touch, await pointIn(page, 0.2, 0.45));
  await expect(bubble.locator('.io-field--hidden')).toHaveCount(1);
  // Left alone it goes away by itself.
  await expect(bubble).toHaveCount(0, { timeout: 4000 });

  await tap(page.getByRole('button', { name: 'Alle aufdecken' }), touch);
  await expect(page.getByTestId('io-words')).toHaveText('Zu wenig Wasser');
});

/** A point of the picture on the study card. */
async function pointIn(page: Page, rx: number, ry: number): Promise<{ x: number; y: number }> {
  const box = (await page.getByTestId('io-stage').boundingBox())!;
  return { x: box.x + rx * box.width, y: box.y + ry * box.height };
}
