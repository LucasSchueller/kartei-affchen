import { expect, test, type Page } from '@playwright/test';

/** Seeds a basic note with one card straight into IndexedDB (no editor yet, A9). */
async function seedCard(page: Page, deckId: string, front: string, back: string) {
  await page.evaluate(
    async ({ deckId, front, back }) => {
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const req = indexedDB.open('kartei-affchen');
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(new Error('open failed'));
      });
      const at = new Date().toISOString();
      const noteId = crypto.randomUUID();
      const tx = db.transaction(['notes', 'cards'], 'readwrite');
      tx.objectStore('notes').put({
        id: noteId,
        deckId,
        type: 'basic',
        typeVersion: 1,
        fields: { front, back, reverse: false },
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
        position: 'a0',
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
      await new Promise<void>((resolve, reject) => {
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(new Error('write failed'));
      });
      db.close();
    },
    { deckId, front, back },
  );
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
    return all as { rating?: number; schedule?: { reps: number } }[];
  }, table);
}

test('study a card by keyboard, the rating is stored and survives a reload', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });

  await page.goto('/decks');
  await page.getByRole('button', { name: 'Neuer Stapel' }).click();
  await page.getByRole('dialog').getByLabel('Name').fill('Anatomie');
  await page.getByRole('dialog').getByRole('button', { name: 'Speichern' }).click();
  const link = page.getByRole('link', { name: 'Anatomie', exact: true });
  await expect(link).toBeVisible();
  const deckId = (await link.getAttribute('href'))!.split('/').pop()!;

  await seedCard(page, deckId, 'Hauptstadt von Deutschland?', '**Berlin**');
  await page.reload();
  await expect(page.getByText('1 neu', { exact: true })).toBeVisible();

  await page.getByRole('link', { name: 'Anatomie lernen' }).click();
  await expect(page).toHaveURL(new RegExp(`/study/${deckId}$`));
  await expect(page.getByText('Hauptstadt von Deutschland?')).toBeVisible();
  await expect(page.getByTestId('study-back')).toHaveCount(0);
  await page.keyboard.press('Space');
  await expect(page.getByTestId('study-back')).toContainText('Berlin');
  await expect(page.getByRole('button', { name: /^Gewusst.*Min\./ })).toBeVisible();
  await page.keyboard.press('2');
  // ADR 0013: the new card is in a learning step and comes back, so the round break appears.
  await page.getByRole('button', { name: 'Für heute fertig' }).click();
  await expect(page.getByText('Geschafft!')).toBeVisible();
  await expect(page.getByText('1 Karte gelernt.')).toBeVisible();

  const logs = await readAll(page, 'reviewLogs');
  expect(logs).toHaveLength(1);
  expect(logs[0]!.rating).toBe(3);
  expect((await readAll(page, 'cards'))[0]!.schedule!.reps).toBe(1);

  await page.reload();
  await expect(page.getByText('Gerade ist nichts fällig.')).toBeVisible();
  expect(errors).toEqual([]);
});
