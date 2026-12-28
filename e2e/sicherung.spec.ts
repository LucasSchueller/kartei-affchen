import { readFile } from 'node:fs/promises';
import { inflateRawSync } from 'node:zlib';
import { expect, test } from '@playwright/test';
import { collectErrors, createDeck, openNewNote, readLogs, uploadImage } from './helpers.js';

/** Reads one entry of a zip through its central directory (stored or deflated). */
function zipEntry(zip: Buffer, name: string): Buffer | undefined {
  const eocd = zip.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  const count = zip.readUInt16LE(eocd + 10);
  let at = zip.readUInt32LE(eocd + 16);
  for (let i = 0; i < count; i++) {
    const method = zip.readUInt16LE(at + 10);
    const size = zip.readUInt32LE(at + 20);
    const nameLen = zip.readUInt16LE(at + 28);
    const extraLen = zip.readUInt16LE(at + 30);
    const commentLen = zip.readUInt16LE(at + 32);
    const offset = zip.readUInt32LE(at + 42);
    if (zip.toString('utf8', at + 46, at + 46 + nameLen) === name) {
      const start = offset + 30 + zip.readUInt16LE(offset + 26) + zip.readUInt16LE(offset + 28);
      const data = zip.subarray(start, start + size);
      return method === 8 ? inflateRawSync(data) : data;
    }
    at += 46 + nameLen + extraLen + commentLen;
  }
  return undefined;
}

test('"Jetzt sichern" downloads a backup .lernpaket with the local data (ADR 0016)', async ({
  page,
}) => {
  const errors: string[] = [];
  collectErrors(page, errors);
  await createDeck(page, 'Sicherungstest');

  await page.goto('/einstellungen/sicherung');
  await expect(page.getByTestId('backup-last')).toHaveText('Noch keine Sicherung auf diesem Gerät');
  const downloading = page.waitForEvent('download');
  await page.getByTestId('backup-section').getByRole('button', { name: 'Jetzt sichern' }).click();
  const download = await downloading;

  expect(download.suggestedFilename()).toMatch(
    /^kartei-affchen-sicherung-\d{4}-\d{2}-\d{2}\.lernpaket$/,
  );
  await expect(page.getByText('Sicherung erstellt.')).toBeVisible();
  await expect(page.getByTestId('backup-last')).toHaveText(/^Zuletzt am /);

  const zip = await readFile(await download.path());
  const manifest = JSON.parse(zipEntry(zip, 'manifest.json')!.toString('utf8')) as {
    kind: string;
    includesProgress: boolean;
    counts: { decks: number };
  };
  expect(manifest).toMatchObject({ kind: 'backup', includesProgress: true });
  expect(manifest.counts.decks).toBe(1);
  const content = JSON.parse(zipEntry(zip, 'content.json')!.toString('utf8')) as {
    decks: { name: string }[];
  };
  expect(content.decks.map((d) => d.name)).toEqual(['Sicherungstest']);
  expect(errors).toEqual([]);
});

test('a backup restores cards, picture and learning state on an empty device', async ({
  page,
  browser,
}) => {
  const deck = await createDeck(page, 'Rundreise');
  await openNewNote(page, deck, 'Basis');
  await page.getByLabel('Vorderseite', { exact: true }).fill('Mit Bild ');
  await uploadImage(page);
  await expect(page.getByLabel('Vorderseite', { exact: true })).toHaveValue(/media:/);
  await page.getByLabel('Rückseite', { exact: true }).fill('Antwort');
  await page.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByTestId('note-list')).toContainText('Mit Bild');
  await page.goto('/decks');
  await page.getByRole('link', { name: 'Rundreise lernen' }).click();
  await expect(page.getByText('Mit Bild')).toBeVisible();
  await page.keyboard.press('Space');
  await expect(page.getByTestId('study-back')).toBeVisible();
  await page.keyboard.press('2');
  await expect.poll(async () => (await readLogs(page)).length).toBe(1);

  await page.goto('/einstellungen/sicherung');
  const downloading = page.waitForEvent('download');
  await page.getByTestId('backup-section').getByRole('button', { name: 'Jetzt sichern' }).click();
  const buffer = await readFile(await (await downloading).path());

  const empty = await browser.newContext();
  const other = await empty.newPage();
  await other.goto('/einstellungen/sicherung');
  await other.getByTestId('restore-open').click();
  await other
    .getByTestId('import-file')
    .setInputFiles({ name: 'sicherung.lernpaket', mimeType: 'application/zip', buffer });
  await expect(other.getByTestId('import-analysis')).toBeVisible();
  await other.getByTestId('import-start').click();
  await expect(other.getByTestId('import-report')).toBeVisible();

  expect(await readLogs(other)).toEqual(await readLogs(page));
  await other.goto(`/decks/${deck}`);
  await other
    .getByTestId('note-list')
    .getByRole('button', { name: 'Optionen für Mit Bild' })
    .click();
  await other.getByRole('link', { name: 'Ansehen' }).click();
  const image = other.getByTestId('card-view').locator('img');
  await expect
    .poll(() => image.evaluate((img: HTMLImageElement) => img.naturalWidth))
    .toBeGreaterThan(0);
  await empty.close();
});
