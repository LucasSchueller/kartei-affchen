import { expect, test, type Page } from '@playwright/test';
import { buildFixtures } from '../packages/anki/src/testing/fixtures.js';
import { collectErrors, makeImage } from './helpers.js';
import { pathImagePackage, sharePackage, versionedPackage } from './fixtures/lernpaket.js';

// Plan M4 F12: the data page through the real UI and the real import worker. Concept 12, scenario
// 7 (idempotent re-import), the Anki import without a reload, and the backup reminder.

interface Row {
  id: string;
  deckId?: string;
  fields?: { front?: string; back?: string };
  schedule?: Record<string, unknown>;
  deletedAt?: string | null;
}

async function readTable(page: Page, table: 'notes' | 'cards' | 'decks'): Promise<Row[]> {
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
    return all as Row[];
  }, table);
}

/** Picks a file in the import dialog and runs the import to the report. */
async function importFile(page: Page, name: string, buffer: Buffer): Promise<void> {
  await page.getByTestId('import-open').click();
  await page
    .getByTestId('import-file')
    .setInputFiles({ name, mimeType: 'application/zip', buffer });
  await expect(page.getByTestId('import-analysis')).toBeVisible();
  await page.getByTestId('import-start').click();
  const skip = page.getByTestId('import-skip-backup');
  const report = page.getByTestId('import-report');
  await expect(skip.or(report)).toBeVisible();
  if (await skip.isVisible()) await skip.click();
  await expect(report).toBeVisible();
}

async function closeImport(page: Page): Promise<void> {
  await page.getByTestId('import-done').click();
  await expect(page.getByTestId('import-open')).toBeVisible();
}

async function studyOneCard(page: Page, deckName: string, front: string): Promise<void> {
  await page.goto('/decks');
  await page.getByRole('link', { name: `${deckName} lernen` }).click();
  await expect(page.getByText(front)).toBeVisible();
  await page.keyboard.press('Space');
  await expect(page.getByTestId('study-back')).toBeVisible();
  await page.keyboard.press('2');
  await page.getByRole('button', { name: 'Für heute fertig' }).click();
  await expect(page.getByText('Geschafft!')).toBeVisible();
}

test('scenario 7: a corrected package updates the text and keeps the learning state', async ({
  page,
}) => {
  const errors: string[] = [];
  collectErrors(page, errors);
  await page.goto('/daten');

  await importFile(
    page,
    'pruefung.lernpaket',
    sharePackage({
      front: 'Wie heißt Frage 1?',
      back: 'Antwort alt',
      updatedAt: '2030-01-01T00:00:00.000Z',
    }),
  );
  await closeImport(page);
  expect(await readTable(page, 'notes')).toHaveLength(1);

  await studyOneCard(page, 'Paketstapel', 'Wie heißt Frage 1?');
  const learned = (await readTable(page, 'cards'))[0]!;
  expect(learned.schedule).toMatchObject({ reps: 1 });

  await page.goto('/daten');
  await importFile(
    page,
    'pruefung-korrigiert.lernpaket',
    sharePackage({
      front: 'Wie heißt Frage eins, korrigiert?',
      back: 'Antwort korrigiert',
      updatedAt: '2030-02-01T00:00:00.000Z',
    }),
  );
  await closeImport(page);

  const notes = await readTable(page, 'notes');
  expect(notes).toHaveLength(1);
  expect(notes[0]!.fields?.front).toBe('Wie heißt Frage eins, korrigiert?');
  expect(notes[0]!.fields?.back).toBe('Antwort korrigiert');
  const cards = await readTable(page, 'cards');
  expect(cards).toHaveLength(1);
  expect(cards[0]!.id).toBe(learned.id);
  expect(cards[0]!.schedule).toEqual(learned.schedule);
  expect(await readTable(page, 'decks')).toHaveLength(1);

  await page.goto(`/decks/${notes[0]!.deckId!}`);
  await expect(page.getByText('Wie heißt Frage eins, korrigiert?')).toBeVisible();
  await expect(page.getByText('Wie heißt Frage 1?')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('a newer version of a package shows what changes and lets the user decide (ADR 0037)', async ({
  page,
}) => {
  const errors: string[] = [];
  collectErrors(page, errors);
  const leaf = { id: 'n1', front: 'Wozu dienen Spaltöffnungen?' };
  const vein = { id: 'n2', front: 'Was leiten Blattadern?', back: 'Wasser und Zucker.' };
  const old = { id: 'n3', front: 'Was ist ein Blattstiel?', back: 'Der Stiel des Blattes.' };
  const fresh = { id: 'n4', front: 'Was ist Chlorophyll?', back: 'Der grüne Farbstoff.' };
  await page.goto('/daten');
  await importFile(
    page,
    'pflanzen.lernpaket',
    versionedPackage('1.0.0', [{ ...leaf, back: 'Sie lassen Luft hinein.' }, vein, old]),
  );
  await closeImport(page);

  await page.getByTestId('import-open').click();
  await page.getByTestId('import-file').setInputFiles({
    name: 'pflanzen-neu.lernpaket',
    mimeType: 'application/zip',
    buffer: versionedPackage('1.1.0', [
      { ...leaf, back: 'Sie lassen Luft hinein und Wasserdampf hinaus.', tags: ['atmung'] },
      vein,
      fresh,
    ]),
  });
  await expect(page.getByTestId('import-update-release')).toContainText('Bei dir: 1.0.0');
  await expect(page.getByTestId('import-update-created')).toContainText('1 neue Notiz');
  await expect(page.getByTestId('import-update-conflicts')).toHaveCount(0);
  const changed = page.getByTestId('import-update-changed');
  await changed.getByTestId('import-update-changed-list').click();
  await changed.getByText(leaf.front).click();
  await expect(changed.getByTestId('note-change-before').first()).toContainText('Luft hinein.');
  await expect(changed.getByTestId('note-change-after').first()).toContainText('Wasserdampf');
  await page.getByTestId('import-update-dropped-remove').check();
  await page.getByTestId('import-start').click();
  await page.getByTestId('import-skip-backup').click();
  await expect(page.getByTestId('import-report')).toBeVisible();

  const live = (await readTable(page, 'notes')).filter((n) => !n.deletedAt);
  expect(live.map((n) => n.fields?.front).sort()).toEqual(
    [leaf.front, vein.front, fresh.front].sort(),
  );
  expect(await readTable(page, 'decks')).toHaveLength(2);
  expect(errors).toEqual([]);
});

test('a shared package with images by path: the preview matches what the import writes', async ({
  page,
}) => {
  const errors: string[] = [];
  collectErrors(page, errors);
  await page.goto('/daten');
  const buffer = pathImagePackage(await makeImage(page));

  await page.getByTestId('import-open').click();
  await page
    .getByTestId('import-file')
    .setInputFiles({ name: 'bild.lernpaket', mimeType: 'application/zip', buffer });
  await expect(page.getByTestId('import-count-notes')).toHaveText('2');
  await expect(page.getByTestId('import-count-media')).toHaveText('1');
  await expect(page.getByTestId('import-hints')).toHaveCount(0);
  const cards = Number(await page.getByTestId('import-count-cards').textContent());
  expect(cards).toBeGreaterThan(0);

  await page.getByTestId('import-start').click();
  await expect(page.getByTestId('import-report')).toBeVisible();
  await closeImport(page);
  expect(await readTable(page, 'notes')).toHaveLength(2);
  expect(await readTable(page, 'cards')).toHaveLength(cards);

  await page.goto('/decks');
  await page.getByRole('link', { name: 'Bildstapel lernen' }).click();
  const image = page.locator('main img').first();
  await expect(image).toBeVisible();
  await expect
    .poll(() => image.evaluate((img) => (img as HTMLImageElement).naturalWidth))
    .toBeGreaterThan(0);
  expect(errors).toEqual([]);
});

test('imports a generated .colpkg: deck tree and counts appear without a reload, a second import adds nothing', async ({
  page,
}) => {
  test.setTimeout(90_000);
  const errors: string[] = [];
  collectErrors(page, errors);
  const colpkg = Buffer.from((await buildFixtures())['colpkg-anki21b']);

  await page.goto('/decks');
  await expect(page.getByText('Noch keine Stapel. Lege den ersten an.')).toBeVisible();
  await page.goto('/daten');
  await page.getByTestId('import-open').click();
  await page.getByTestId('import-file').setInputFiles({
    name: 'sammlung.colpkg',
    mimeType: 'application/octet-stream',
    buffer: colpkg,
  });
  await expect(page.getByTestId('import-analysis')).toBeVisible({ timeout: 30_000 });
  expect(Number(await page.getByTestId('import-count-notes').innerText())).toBeGreaterThan(0);
  await page.getByTestId('import-start').click();
  await expect(page.getByTestId('import-report')).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId('import-report')).toContainText('Notizen neu');
  await closeImport(page);

  // no reload: the client navigation to the deck list shows the imported tree
  await page.getByRole('link', { name: 'Stapel', exact: true }).first().click();
  await expect(page.getByRole('link', { name: 'Biologie', exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Sprachen', exact: true })).toBeVisible();
  const rows = page.getByTestId('deck-tree').getByRole('listitem');
  const count = await rows.count();
  const noteRows = (await readTable(page, 'notes')).length;
  expect(noteRows).toBeGreaterThan(0);

  await page.goto('/daten');
  await importFile(page, 'sammlung.colpkg', colpkg);
  const again = page.getByTestId('import-report');
  await expect(again).toContainText('Notizen unverändert');
  for (const created of ['Notizen neu', 'Karten neu', 'Stapel neu', 'Bewertungen neu']) {
    await expect(again).not.toContainText(created);
  }
  await closeImport(page);
  expect(await readTable(page, 'notes')).toHaveLength(noteRows);
  await page.goto('/decks');
  await expect(rows).toHaveCount(count);
  expect(errors).toEqual([]);
});

test('a file replaces one deck: the preview names what goes, other decks stay (ADR 0027)', async ({
  page,
}) => {
  test.setTimeout(90_000);
  const errors: string[] = [];
  collectErrors(page, errors);
  await page.goto('/daten');
  const colpkg = Buffer.from((await buildFixtures())['colpkg-anki21b']);
  await importFile(page, 'sammlung.colpkg', colpkg);
  await closeImport(page);

  await page.getByTestId('import-open').click();
  await page.getByTestId('import-file').setInputFiles({
    name: 'neu.lernpaket',
    mimeType: 'application/zip',
    buffer: sharePackage({
      front: 'Neue Frage',
      back: 'Neue Antwort',
      updatedAt: '2030-01-01T00:00:00.000Z',
    }),
  });
  await page.getByTestId('import-target-replace').check();
  await expect(page.getByTestId('import-start')).toBeDisabled();
  await page.getByTestId('import-replace-deck').selectOption({ label: 'Biologie' });
  await expect(page.getByTestId('import-replace-preview')).toContainText('1 Notiz ist neu.');
  await expect(page.getByTestId('import-replace-preview')).toContainText('fehlen in der Datei');
  await page.getByTestId('import-start').click();
  await page.getByTestId('import-skip-backup').click();
  await expect(page.getByTestId('import-report')).toContainText('Notizen entfernt');
  await closeImport(page);

  await page.getByRole('link', { name: 'Stapel', exact: true }).first().click();
  await expect(page.getByRole('link', { name: 'Biologie', exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Sprachen', exact: true })).toBeVisible();
  // its sub-deck is gone, and the root deck of the file did not become a deck of its own
  await expect(page.getByRole('link', { name: 'Zelle', exact: true })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Paketstapel', exact: true })).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('a package whose deck was deleted comes back with its learning state (ADR 0032)', async ({
  page,
}) => {
  const errors: string[] = [];
  collectErrors(page, errors);
  const buffer = sharePackage({
    front: 'Alte Frage',
    back: 'Alte Antwort',
    updatedAt: '2030-01-01T00:00:00.000Z',
  });
  await page.goto('/daten');
  await importFile(page, 'pruefung.lernpaket', buffer);
  await closeImport(page);
  await studyOneCard(page, 'Paketstapel', 'Alte Frage');
  const learned = (await readTable(page, 'cards'))[0]?.schedule;
  expect(learned).toMatchObject({ reps: 1 });

  await page.goto('/decks');
  await page.getByRole('button', { name: 'Bearbeiten', exact: true }).click();
  await page.getByRole('button', { name: 'Optionen für Paketstapel' }).click();
  await page.getByRole('button', { name: 'Stapel löschen' }).click();
  await page.getByRole('button', { name: 'Löschen', exact: true }).click();
  await expect(page.getByRole('link', { name: 'Paketstapel', exact: true })).toHaveCount(0);

  await page.goto('/daten');
  await page.getByTestId('import-open').click();
  await page
    .getByTestId('import-file')
    .setInputFiles({ name: 'pruefung.lernpaket', mimeType: 'application/zip', buffer });
  await expect(page.getByTestId('import-deleted')).toContainText('„Paketstapel“');
  await expect(page.getByTestId('import-deleted-keep')).toBeChecked();
  await page.getByTestId('import-start').click();
  const skip = page.getByTestId('import-skip-backup');
  const report = page.getByTestId('import-report');
  await expect(skip.or(report)).toBeVisible();
  if (await skip.isVisible()) await skip.click();
  await expect(report).toContainText('Stapel zurückgeholt');
  await closeImport(page);

  const cards = await readTable(page, 'cards');
  expect(cards).toHaveLength(1);
  expect(cards[0]).toMatchObject({ deletedAt: null, schedule: learned });
  await page.goto('/decks');
  await expect(page.getByRole('link', { name: 'Paketstapel', exact: true })).toBeVisible();
  expect(errors).toEqual([]);
});

test('backup reminder shows after a review once the period passed and goes after "Jetzt sichern"', async ({
  page,
}) => {
  const errors: string[] = [];
  collectErrors(page, errors);
  await page.goto('/daten');
  await importFile(
    page,
    'erinnerung.lernpaket',
    sharePackage({ front: 'Frage', back: 'Antwort', updatedAt: '2030-01-01T00:00:00.000Z' }),
  );
  await closeImport(page);
  await studyOneCard(page, 'Paketstapel', 'Frage');

  await page.goto('/decks');
  await expect(page.getByRole('link', { name: 'Paketstapel lernen' })).toBeVisible();
  await expect(page.getByTestId('backup-reminder')).toHaveCount(0);

  // four days later: the default period is three days
  await page.clock.setFixedTime(new Date(Date.now() + 4 * 86_400_000));
  await page.goto('/decks');
  const reminder = page.getByTestId('backup-reminder');
  await expect(reminder).toBeVisible();
  await reminder.getByRole('link', { name: 'Jetzt sichern' }).click();
  await expect(page).toHaveURL(/\/einstellungen\/sicherung$/);

  const downloading = page.waitForEvent('download');
  await page.getByTestId('backup-section').getByRole('button', { name: 'Jetzt sichern' }).click();
  const download = await downloading;
  expect(download.suggestedFilename()).toMatch(
    /^kartei-affchen-sicherung-\d{4}-\d{2}-\d{2}\.lernpaket$/,
  );
  await expect(page.getByText('Sicherung erstellt.')).toBeVisible();

  await page.goto('/decks');
  await expect(page.getByRole('link', { name: 'Paketstapel lernen' })).toBeVisible();
  await expect(page.getByTestId('backup-reminder')).toHaveCount(0);

  // nothing reviewed since the backup: quiet however old it gets
  await page.clock.setFixedTime(new Date(Date.now() + 30 * 86_400_000));
  await page.goto('/decks');
  await expect(page.getByTestId('backup-reminder')).toHaveCount(0);
  expect(errors).toEqual([]);
});
