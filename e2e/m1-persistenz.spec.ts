import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium, expect, test, type BrowserContext, type Page } from '@playwright/test';
import { closeMore, openMore } from './helpers.js';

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

async function createDeck(page: Page, name: string) {
  await page.getByRole('button', { name: 'Neuer Stapel' }).click();
  await page.getByRole('dialog').getByLabel('Name').fill(name);
  await page.getByRole('dialog').getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByRole('link', { name, exact: true })).toBeVisible();
}

async function readAll(page: Page, table: 'reviewLogs' | 'cards') {
  return page.evaluate(async (name) => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open('kartei-affchen');
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(new Error('open failed'));
    });
    const all = await new Promise<unknown[]>((resolve, reject) => {
      const req = db.transaction(name).objectStore(name).getAll();
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(new Error('read failed'));
    });
    db.close();
    return all as { rating?: number; schedule?: { reps: number; state: number } }[];
  }, table);
}

/** Creates a deck with a sub-deck and one basic note with a reverse card (via the UI). */
async function setUp(page: Page) {
  await page.goto('/decks');
  await createDeck(page, 'Anatomie');
  await page.getByRole('button', { name: 'Bearbeiten', exact: true }).click();
  await page.getByRole('button', { name: 'Optionen für Anatomie' }).click();
  await page.getByRole('button', { name: 'Unterstapel anlegen' }).click();
  await page.getByRole('dialog').getByLabel('Name').fill('Herz');
  await page.getByRole('dialog').getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByTestId('deck-tree').getByRole('listitem')).toHaveCount(2);

  await page.getByRole('link', { name: 'Herz', exact: true }).click();
  await page.getByRole('link', { name: 'Neue Karte' }).click();
  await page.getByLabel('Vorderseite', { exact: true }).fill('Wo liegt der Sinusknoten?');
  await page.getByLabel('Rückseite', { exact: true }).fill('Im **rechten Vorhof**');
  await openMore(page);
  await page.getByLabel(/Umkehrkarte/).check();
  await closeMore(page);
  await page.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByTestId('note-list')).toContainText('2 Karten');
}

async function rateGood(page: Page) {
  await page.keyboard.press('Space');
  await expect(page.getByTestId('study-back')).toBeVisible();
  await page.keyboard.press('2');
}

let dir: string;
test.beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'kartei-e2e-'));
});
test.afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

test('M1 criterion: decks, cards and learning state survive closing and reopening the browser', async ({}, testInfo) => {
  const baseURL = testInfo.project.use.baseURL!;
  const errors: string[] = [];
  let context = await launch(dir, baseURL);
  let page = await context.newPage();
  collectErrors(page, errors);

  await setUp(page);
  await page.goto('/decks');
  await expect(page.getByTestId('deck-tree').getByRole('listitem').first()).toContainText(
    '0 fällig · 2 neu',
  );

  // Study both cards with "Gewusst": each enters its first learning step (due in minutes).
  await page.getByRole('link', { name: 'Anatomie lernen' }).click();
  await expect(page.getByTestId('study-card')).toBeVisible();
  await rateGood(page);
  await expect(page.getByTestId('study-progress')).toHaveText('Karte 2 von 2');
  await rateGood(page);
  // ADR 0013: both cards return in a round; end it for today.
  await page.getByRole('button', { name: 'Für heute fertig' }).click();
  await expect(page.getByText('Geschafft!')).toBeVisible();
  await expect(page.getByText('2 Karten gelernt.')).toBeVisible();
  expect(await readAll(page, 'reviewLogs')).toHaveLength(2);

  // Really close the browser; only the profile directory remains.
  await context.close();

  context = await launch(dir, baseURL);
  page = await context.newPage();
  collectErrors(page, errors);
  await page.goto('/decks');
  const rows = page.getByTestId('deck-tree').getByRole('listitem');
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(0)).toContainText('Anatomie');
  await expect(rows.nth(0)).toHaveAttribute('data-depth', '0');
  await expect(rows.nth(1)).toContainText('Herz');
  await expect(rows.nth(1)).toHaveAttribute('data-depth', '1');
  // Learning steps are not yet due, nothing is new any more.
  await expect(rows.nth(0)).toContainText('0 fällig · 0 neu');

  const logs = await readAll(page, 'reviewLogs');
  expect(logs).toHaveLength(2);
  expect(logs.map((l) => l.rating)).toEqual([3, 3]);
  const cards = await readAll(page, 'cards');
  expect(cards).toHaveLength(2);
  expect(cards.map((c) => c.schedule!.reps)).toEqual([1, 1]);

  await page.getByRole('link', { name: 'Herz', exact: true }).click();
  await expect(page.getByTestId('note-list')).toContainText('Wo liegt der Sinusknoten?');
  await expect(page.getByTestId('note-list')).toContainText('2 Karten');

  // A day later (fake clock, reloaded) both cards are due again: the schedule was persisted.
  await page.clock.install({ time: Date.now() + 24 * 3600 * 1000 });
  await page.goto('/decks');
  await expect(page.getByTestId('deck-tree').getByRole('listitem').first()).toContainText(
    '2 fällig · 0 neu',
  );

  expect(errors).toEqual([]);
  await context.close();
});

test('two tabs rate in parallel and no review log is lost', async ({}, testInfo) => {
  const baseURL = testInfo.project.use.baseURL!;
  const errors: string[] = [];
  const context = await launch(dir, baseURL);
  const first = await context.newPage();
  collectErrors(first, errors);
  await setUp(first);
  await first.goto('/decks');
  const href = await first.getByRole('link', { name: 'Herz', exact: true }).getAttribute('href');
  const deckId = href!.split('/').pop()!;

  const second = await context.newPage();
  collectErrors(second, errors);
  await Promise.all([first.goto(`/study/${deckId}`), second.goto(`/study/${deckId}`)]);
  await expect(first.getByTestId('study-card')).toBeVisible();
  await expect(second.getByTestId('study-card')).toBeVisible();

  await Promise.all([rateGood(first), rateGood(second)]);
  await expect.poll(async () => (await readAll(first, 'reviewLogs')).length).toBe(2);

  await first.reload();
  await second.reload();
  expect(await readAll(first, 'reviewLogs')).toHaveLength(2);
  expect(await readAll(second, 'reviewLogs')).toHaveLength(2);
  expect(errors).toEqual([]);
  await context.close();
});
