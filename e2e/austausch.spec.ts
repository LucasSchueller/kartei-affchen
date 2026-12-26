import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import { collectErrors } from './helpers.js';

// Konzept 4.12: CSV list in, Anki and CrowdAnki files out, through the real UI and workers.

async function count(page: Page, table: 'notes' | 'cards' | 'decks'): Promise<number> {
  return page.evaluate(async (name) => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open('kartei-affchen');
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(new Error('open failed'));
    });
    const n = await new Promise<number>((resolve, reject) => {
      const req = db.transaction(name).objectStore(name).count();
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(new Error('read failed'));
    });
    db.close();
    return n;
  }, table);
}

async function importCsv(page: Page, text: string, deck: string | null): Promise<void> {
  await page.getByTestId('csv-open').click();
  await page
    .getByTestId('csv-file')
    .setInputFiles({ name: 'Anatomie.csv', mimeType: 'text/csv', buffer: Buffer.from(text) });
  if (deck) await page.getByTestId('csv-deck').selectOption({ label: deck });
  await page.getByTestId('csv-start').click();
  await expect(page.getByTestId('csv-report')).toBeVisible();
}

async function exportFile(page: Page, format: 'apkg' | 'crowdanki') {
  await page.getByTestId('anki-export-open').click();
  await page.getByTestId('anki-export-format').selectOption(format);
  const download = page.waitForEvent('download');
  await page.getByTestId('anki-export-start').click();
  const file = await download;
  await expect(page.getByTestId('anki-export-report')).toBeVisible();
  return { name: file.suggestedFilename(), buffer: await readFile(await file.path()) };
}

test('CSV in, .apkg and CrowdAnki out, and back without duplicates', async ({ page }) => {
  test.setTimeout(90_000);
  const errors: string[] = [];
  collectErrors(page, errors);
  await page.goto('/daten');

  await importCsv(page, 'Frage;Antwort\nHerz;Pumpe\nLunge;Gasaustausch\n', null);
  await expect(page.getByTestId('csv-report-created')).toHaveText('2');
  await page.getByTestId('csv-done').click();

  await importCsv(page, 'Frage;Antwort\nHerz;Muskelpumpe\nLunge;Gasaustausch\n', 'Anatomie');
  await expect(page.getByTestId('csv-report-created')).toHaveText('0');
  await expect(page.getByTestId('csv-report-updated')).toHaveText('1');
  await page.getByTestId('csv-done').click();
  expect(await count(page, 'notes')).toBe(2);

  const apkg = await exportFile(page, 'apkg');
  expect(apkg.name).toMatch(/\.apkg$/);
  await page.reload();
  const crowd = await exportFile(page, 'crowdanki');
  expect(crowd.name).toMatch(/-crowdanki\.zip$/);
  await page.reload();

  // Both files lead back to the same notes.
  for (const file of [apkg, crowd]) {
    await page.getByTestId('import-open').click();
    await page
      .getByTestId('import-file')
      .setInputFiles({ name: file.name, mimeType: 'application/zip', buffer: file.buffer });
    await expect(page.getByTestId('import-count-notes')).toHaveText('2');
    await page.getByTestId('import-start').click();
    await page.getByTestId('import-skip-backup').click();
    await expect(page.getByTestId('import-report')).toBeVisible();
    await page.getByTestId('import-done').click();
    expect(await count(page, 'notes')).toBe(2);
    expect(await count(page, 'cards')).toBe(2);
  }
  expect(errors).toEqual([]);
});
