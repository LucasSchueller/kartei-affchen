import { expect, type Locator, type Page, type TestInfo } from '@playwright/test';

/** Whether the project emulates a touch device (project `ipad`): taps and drags are real touches. */
export function isTouch(testInfo: TestInfo): boolean {
  return testInfo.project.use.hasTouch === true;
}

export function collectErrors(page: Page, errors: string[]): void {
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
}

/** Creates a deck through the UI and returns its id. */
export async function createDeck(page: Page, name: string): Promise<string> {
  await page.goto('/decks');
  await page.getByRole('button', { name: 'Neuer Stapel' }).click();
  await page.getByRole('dialog').getByLabel('Name').fill(name);
  await page.getByRole('dialog').getByRole('button', { name: 'Speichern' }).click();
  const link = page.getByRole('link', { name, exact: true });
  await expect(link).toBeVisible();
  return (await link.getAttribute('href'))!.split('/').pop()!;
}

/** Opens the editor for a new note of the given card type (by its German label). */
export async function openNewNote(page: Page, deckId: string, typeLabel: string): Promise<void> {
  await page.goto(`/decks/${deckId}`);
  await page.getByRole('link', { name: 'Neue Karte' }).click();
  await page.getByRole('button', { name: /^Kartentyp/ }).click();
  await page
    .getByRole('dialog', { name: 'Kartentyp' })
    .getByRole('button', { name: typeLabel, exact: true })
    .click();
}

const moreSheet = (page: Page) => page.getByRole('dialog', { name: 'Mehr zu dieser Karte' });

/** Opens "Mehr" in the editor of a note; ends the writing first if a text is still active. */
export async function openMore(page: Page): Promise<void> {
  const done = page.getByRole('toolbar').getByRole('button', { name: 'Fertig' });
  if (await done.isVisible()) await done.click();
  await page.getByRole('button', { name: /^Mehr\b(?!f)/ }).click();
  await expect(moreSheet(page)).toBeVisible();
}

/** Back from "Mehr" to the card. */
export async function closeMore(page: Page): Promise<void> {
  await moreSheet(page).getByRole('button', { name: 'Fertig' }).click();
  await expect(moreSheet(page)).toHaveCount(0);
}

/** Opens one of the closed rows ("Belege", "Verknüpfungen", …) behind "Mehr". */
export async function openDetails(page: Page, title: string): Promise<void> {
  if (!(await moreSheet(page).isVisible())) await openMore(page);
  await moreSheet(page).locator('summary').filter({ hasText: title }).click();
}

/** Opens the editor of a note from the card list of its deck. */
export async function editFromList(page: Page, title: string | RegExp): Promise<void> {
  await page.getByTestId('note-list').getByRole('button', { name: title }).first().click();
  await page.getByRole('link', { name: 'Bearbeiten' }).click();
}

/** A plain picture made in the browser with a canvas (no files, no real data). */
export async function makeImage(page: Page, width = 800, height = 600): Promise<Buffer> {
  const dataUrl = await page.evaluate(
    ([w, h]) => {
      const canvas = document.createElement('canvas');
      canvas.width = w as number;
      canvas.height = h as number;
      const ctx = canvas.getContext('2d')!;
      const gradient = ctx.createLinearGradient(0, 0, w as number, h as number);
      gradient.addColorStop(0, '#dbeafe');
      gradient.addColorStop(1, '#fde68a');
      ctx.fillStyle = gradient;
      ctx.fillRect(0, 0, w as number, h as number);
      ctx.fillStyle = '#1e3a8a';
      ctx.font = '48px sans-serif';
      ctx.fillText('Testbild', 40, 80);
      return canvas.toDataURL('image/png');
    },
    [width, height],
  );
  return Buffer.from(dataUrl.split(',')[1]!, 'base64');
}

/** A small made-up flow chart: a pill, two hexagons, a box and a list, joined by lines. */
export async function makePath(page: Page): Promise<Buffer> {
  const dataUrl = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 600;
    canvas.height = 800;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, 600, 800);
    ctx.strokeStyle = '#111111';
    ctx.lineWidth = 2;
    ctx.font = '20px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const line = (...p: [number, number][]) => {
      ctx.beginPath();
      p.forEach(([x, y]) => ctx.lineTo(x, y));
      ctx.stroke();
    };
    const box = (color: string, text: string, y: number, outline: () => void) => {
      ctx.beginPath();
      outline();
      ctx.closePath();
      ctx.fillStyle = color;
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#111111';
      ctx.fillText(text, 180, y);
    };
    const hexagon = (y: number) => () => {
      for (const [dx, dy] of [
        [-110, 0],
        [-80, -35],
        [80, -35],
        [110, 0],
        [80, 35],
        [-80, 35],
      ] as const) {
        ctx.lineTo(180 + dx, y + dy);
      }
    };
    line([180, 135], [180, 185]);
    line([180, 255], [180, 325]);
    line([180, 395], [180, 465]);
    box('#ffe04a', 'Welke Blätter', 100, () => ctx.roundRect(80, 65, 200, 70, 35));
    box('#ffe04a', 'Erde trocken?', 220, hexagon(220));
    box('#ffe04a', 'Topf zu klein?', 360, hexagon(360));
    box('#4aa8e8', 'Umtopfen', 500, () => ctx.rect(80, 465, 200, 70));
    ctx.beginPath();
    ctx.rect(350, 560, 200, 150);
    ctx.fillStyle = '#d0d0d0';
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#111111';
    ctx.textAlign = 'left';
    ['Zeichen', 'gelbe Ränder', 'weiche Stiele', 'Geruch'].forEach((text, i) =>
      ctx.fillText(text, 365, 585 + i * 33),
    );
    return canvas.toDataURL('image/png');
  });
  return Buffer.from(dataUrl.split(',')[1]!, 'base64');
}

/** Uploads a canvas-made picture into the image input of the open editor. */
export async function uploadImage(page: Page, picture?: Buffer): Promise<void> {
  const buffer = picture ?? (await makeImage(page));
  await page
    .getByTestId('image-file-input')
    .first()
    .setInputFiles({ name: 'testbild.png', mimeType: 'image/png', buffer });
}

export interface Point {
  x: number;
  y: number;
}

/** Touch input through the DevTools protocol (Playwright has no multi-finger API). */
export async function touchGesture(
  page: Page,
  /** One list of points per step; each entry holds one point per finger. */
  steps: readonly (readonly Point[])[],
): Promise<void> {
  const client = await page.context().newCDPSession(page);
  try {
    const [first, ...rest] = steps;
    if (!first) return;
    await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [...first] });
    for (const step of rest) {
      await client.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [...step] });
    }
    await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  } finally {
    await client.detach();
  }
}

/** Interpolated steps between two sets of finger positions. */
export function interpolate(from: readonly Point[], to: readonly Point[], count = 8): Point[][] {
  return Array.from({ length: count + 1 }, (_, i) =>
    from.map((p, j) => ({
      x: p.x + ((to[j]!.x - p.x) * i) / count,
      y: p.y + ((to[j]!.y - p.y) * i) / count,
    })),
  );
}

/** Drags from one point to another: a finger on touch projects, the mouse otherwise. */
export async function drag(page: Page, touch: boolean, from: Point, to: Point): Promise<void> {
  if (touch) {
    await touchGesture(page, interpolate([from], [to]));
    return;
  }
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 8 });
  await page.mouse.up();
}

/** Taps or clicks a page point. */
export async function tapAt(page: Page, touch: boolean, point: Point): Promise<void> {
  if (touch) await page.touchscreen.tap(point.x, point.y);
  else await page.mouse.click(point.x, point.y);
}

/** Taps or clicks an element. */
export async function tap(locator: Locator, touch: boolean): Promise<void> {
  if (touch) await locator.tap();
  else await locator.click();
}

/** Bounding box of the drawing surface (the Konva content, not the wider wrapper). */
export async function canvasBox(page: Page): Promise<{
  x: number;
  y: number;
  width: number;
  height: number;
}> {
  const surface = page.locator('[data-testid="io-canvas"] .konvajs-content');
  // Pointer input only reaches points inside the viewport, and the dock covers the bottom edge.
  await surface.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  const box = await surface.boundingBox();
  if (!box) throw new Error('canvas not visible');
  return box;
}

/** Page point at a relative position (0 to 1) of the drawing surface. */
export async function canvasPoint(page: Page, rx: number, ry: number): Promise<Point> {
  const box = await canvasBox(page);
  return { x: box.x + box.width * rx, y: box.y + box.height * ry };
}

interface LogRow {
  kind?: string;
  failedSubItems?: string[];
}

/** Review log rows straight from IndexedDB. */
export async function readLogs(page: Page): Promise<LogRow[]> {
  return page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open('kartei-affchen');
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(new Error('open failed'));
    });
    const all = await new Promise<LogRow[]>((resolve, reject) => {
      const req = db.transaction('reviewLogs').objectStore('reviewLogs').getAll();
      req.onsuccess = () => resolve(req.result as LogRow[]);
      req.onerror = () => reject(new Error('read failed'));
    });
    db.close();
    return all;
  });
}
