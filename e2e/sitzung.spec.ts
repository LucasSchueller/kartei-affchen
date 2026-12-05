import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium, expect, test, type BrowserContext, type Page } from '@playwright/test';

const chromiumPath = process.env['PLAYWRIGHT_CHROMIUM_PATH'];

async function launch(userDataDir: string, baseURL: string): Promise<BrowserContext> {
  return chromium.launchPersistentContext(userDataDir, {
    baseURL,
    ...(chromiumPath ? { executablePath: chromiumPath } : {}),
  });
}

function collectErrors(page: Page, errors: string[]) {
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
}

/** Creates the deck through the UI and returns its id. */
async function createDeck(page: Page, name: string): Promise<string> {
  await page.goto('/decks');
  await page.getByRole('button', { name: 'Neuer Stapel' }).click();
  await page.getByRole('dialog').getByLabel('Name').fill(name);
  await page.getByRole('dialog').getByRole('button', { name: 'Speichern' }).click();
  const link = page.getByRole('link', { name, exact: true });
  await expect(link).toBeVisible();
  return (await link.getAttribute('href'))!.split('/').pop()!;
}

/**
 * Seeds one basic note per front text in fixed order straight into IndexedDB and sets the
 * deck settings of the session: all cards, fixed order, no resume offer (concept 12, scenario 1).
 */
async function seedDeck(page: Page, deckId: string, fronts: readonly string[]) {
  await page.evaluate(
    async ({ deckId, fronts }) => {
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const req = indexedDB.open('kartei-affchen');
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(new Error('open failed'));
      });
      const at = new Date().toISOString();
      const tx = db.transaction(['decks', 'notes', 'cards'], 'readwrite');
      const decks = tx.objectStore('decks');
      const deck = await new Promise<Record<string, unknown>>((resolve, reject) => {
        const req = decks.get(deckId);
        req.onsuccess = () => resolve(req.result as Record<string, unknown>);
        req.onerror = () => reject(new Error('read failed'));
      });
      decks.put({
        ...deck,
        overrides: { selection: 'all', order: 'fixed', resumeInterrupted: false },
      });
      fronts.forEach((front, i) => {
        const noteId = crypto.randomUUID();
        tx.objectStore('notes').put({
          id: noteId,
          deckId,
          type: 'basic',
          typeVersion: 1,
          fields: { front, back: `Antwort ${front}`, reverse: false },
          tags: [],
          tier: 'kern',
          sources: [],
          createdAt: at,
          updatedAt: at,
          deletedAt: null,
        });
        tx.objectStore('cards').put({
          id: crypto.randomUUID(),
          noteId,
          ordinal: 1,
          position: `a${i}`,
          schedule: {
            due: '2000-01-01T00:00:00.000Z',
            lastReview: null,
            stability: 0,
            difficulty: 0,
            state: 0,
            status: 'new',
            reps: 0,
            lapses: 0,
            scheduledDays: 0,
            learningStep: 0,
          },
          suspended: false,
          createdAt: at,
          updatedAt: at,
          deletedAt: null,
        });
      });
      await new Promise<void>((resolve, reject) => {
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(new Error('write failed'));
      });
      db.close();
    },
    { deckId, fronts },
  );
}

async function countLogs(page: Page, kind?: string): Promise<number> {
  return page.evaluate(async (wanted) => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open('kartei-affchen');
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(new Error('open failed'));
    });
    const all = await new Promise<{ kind?: string }[]>((resolve, reject) => {
      const req = db.transaction('reviewLogs').objectStore('reviewLogs').getAll();
      req.onsuccess = () => resolve(req.result as { kind?: string }[]);
      req.onerror = () => reject(new Error('read failed'));
    });
    db.close();
    return all.filter((l) => wanted === undefined || (l.kind ?? 'review') === wanted).length;
  }, kind);
}

/** Expects the card with this front, reveals it and rates it with the given key. */
async function step(page: Page, front: string, key: string) {
  await expect(page.getByTestId('study-card')).toContainText(front);
  await page.keyboard.press('Space');
  await expect(page.getByTestId('study-back')).toContainText(`Antwort ${front}`);
  await page.keyboard.press(key);
}

let dir: string;
test.beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'kartei-e2e-'));
});
test.afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

test('scenario 1: A-E, failure round B and D, D again, closing mid-round and reopening gives A-E', async ({}, testInfo) => {
  const baseURL = testInfo.project.use.baseURL!;
  const errors: string[] = [];
  let context = await launch(dir, baseURL);
  let page = await context.newPage();
  collectErrors(page, errors);

  const deckId = await createDeck(page, 'Reihe');
  await seedDeck(page, deckId, ['A', 'B', 'C', 'D', 'E']);
  await page.goto(`/study/${deckId}?selection=all`);

  const progress = page.getByTestId('study-progress');
  await expect(progress).toHaveText('Karte 1 von 5');
  // Melli cannot do B and D ("Nicht gewusst" = key 1).
  await step(page, 'A', '2');
  await step(page, 'B', '1');
  // Position = distinct cards rated + 1: check it while C is shown, then once D has appeared.
  await expect(page.getByTestId('study-card')).toContainText('C');
  await expect(progress).toHaveText('Karte 3 von 5');
  await step(page, 'C', '2');
  await expect(page.getByTestId('study-card')).toContainText('D');
  await expect(progress).toHaveText('Karte 4 von 5');
  await step(page, 'D', '1');
  await step(page, 'E', '2');

  // ADR 0013: a break screen comes before every failure round.
  await page.getByRole('button', { name: 'Weiter' }).click();
  // Failure round 1: B and D; in rounds the progress shows open failures, never "5 of 5".
  await expect(progress).toContainText('Wiederholungsrunde 1');
  await expect(progress).toContainText('2 Fehler offen');
  await expect(progress).not.toContainText('von');
  await step(page, 'B', '2');
  await step(page, 'D', '1');

  await page.getByRole('button', { name: 'Weiter' }).click();
  // D failed again: it follows once more (round 2), closing the browser in the middle of it.
  await expect(progress).toContainText('Wiederholungsrunde 2');
  await expect(progress).toContainText('1 Fehler offen');
  await expect(page.getByTestId('study-card')).toContainText('D');
  expect(await countLogs(page)).toBe(7);
  await context.close();

  context = await launch(dir, baseURL);
  page = await context.newPage();
  collectErrors(page, errors);
  await page.goto(`/study/${deckId}?selection=all`);
  const reopened = page.getByTestId('study-progress');
  await expect(reopened).toHaveText('Karte 1 von 5');
  for (const front of ['A', 'B', 'C', 'D', 'E']) await step(page, front, '2');
  await expect(page.getByText('Geschafft!')).toBeVisible();

  expect(errors).toEqual([]);
  await context.close();
});

test('undo restores the previous card, also on the finished screen, and is announced', async ({}, testInfo) => {
  const baseURL = testInfo.project.use.baseURL!;
  const errors: string[] = [];
  const context = await launch(dir, baseURL);
  const page = await context.newPage();
  collectErrors(page, errors);

  const deckId = await createDeck(page, 'Zurück');
  await seedDeck(page, deckId, ['A', 'B']);
  await page.goto(`/study/${deckId}`);

  await step(page, 'A', '2');
  await expect(page.getByTestId('study-card')).toContainText('B');
  await page.keyboard.press('z');
  await expect(page.getByTestId('study-card')).toContainText('A');
  await expect(page.getByText('Die letzte Bewertung wurde zurückgenommen.')).toBeVisible();
  await expect(page.locator('[aria-live="polite"]')).toHaveText(
    'Die letzte Bewertung wurde zurückgenommen.',
  );
  expect(await countLogs(page, 'undo')).toBe(1);

  await step(page, 'A', '2');
  await step(page, 'B', '2');
  await expect(page.getByText('Geschafft!')).toBeVisible();
  await page.getByRole('button', { name: /^Rückgängig/ }).click();
  await expect(page.getByTestId('study-card')).toContainText('B');
  expect(await countLogs(page, 'undo')).toBe(2);

  expect(errors).toEqual([]);
  await context.close();
});
