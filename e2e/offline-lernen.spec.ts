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

test('with /api blocked: create a deck, study a card, no error shown, settings say sign-in is not possible', async ({
  page,
}) => {
  // This server has offered accounts before, so the calm hint is shown (otherwise nothing).
  await page.addInitScript(() => localStorage.setItem('kartei.accountsKnown', '1'));
  await page.route('**/api/**', (route) => route.abort('connectionrefused'));
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));

  await page.goto('/decks');
  await page.getByRole('button', { name: 'Neuer Stapel' }).click();
  await page.getByRole('dialog').getByLabel('Name').fill('Offline');
  await page.getByRole('dialog').getByRole('button', { name: 'Speichern' }).click();
  const link = page.getByRole('link', { name: 'Offline', exact: true });
  await expect(link).toBeVisible();
  const deckId = (await link.getAttribute('href'))!.split('/').pop()!;

  await seedCard(page, deckId, 'Frage ohne Netz?', '**Antwort**');
  await page.reload();
  await page.getByRole('link', { name: 'Offline lernen' }).click();
  await expect(page.getByText('Frage ohne Netz?')).toBeVisible();
  await page.keyboard.press('Space');
  await expect(page.getByTestId('study-back')).toContainText('Antwort');
  // Default rating scheme is two buttons (Melli): key 2 = "Gewusst".
  await page.keyboard.press('2');
  // ADR 0013: the new card comes back in a learning step; end the round for today.
  await page.getByRole('button', { name: 'Für heute fertig' }).click();
  await expect(page.getByText('Geschafft!')).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);

  await page.goto('/einstellungen');
  await expect(page.getByText(/Anmelden ist gerade nicht möglich/)).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
  expect(errors).toEqual([]);
});
