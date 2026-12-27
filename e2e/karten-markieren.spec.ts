import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { collectErrors, createDeck, openNewNote } from './helpers.js';

test('mark a card while studying, find it again and study only marked cards', async ({ page }) => {
  const errors: string[] = [];
  collectErrors(page, errors);
  const deckId = await createDeck(page, 'Merken');
  for (const front of ['Frage A', 'Frage B']) {
    await openNewNote(page, deckId, 'Basis');
    await page.getByRole('textbox', { name: 'Vorderseite' }).fill(front);
    await page.getByRole('textbox', { name: 'Rückseite' }).fill(`Antwort zu ${front}`);
    await page.getByRole('button', { name: 'Speichern' }).click();
    await expect(page.getByTestId('note-list')).toContainText(front);
  }

  await page.goto(`/study/${deckId}`);
  await expect(page.getByTestId('study-card')).toContainText('Frage A');
  const mark = page.getByRole('button', { name: 'Karte markieren' });
  await mark.click();
  await expect(mark).toHaveAttribute('aria-pressed', 'true');

  await page.getByRole('button', { name: 'Notiz ergänzen' }).click();
  await page.getByLabel('Frage oder Fehler zu dieser Karte').fill('Stimmt das noch?');
  await page.getByRole('button', { name: 'Fertig' }).click();
  await expect(page.getByRole('button', { name: 'Notiz ansehen' })).toBeVisible();

  await page.goto('/karten?q=ist:markiert');
  await expect(page.getByTestId('browser-count')).toHaveText('1 Karte');
  await expect(page.getByTestId('browser-list')).toContainText('Frage A');
  await expect(page.getByTestId('mark-note')).toHaveText('Stimmt das noch?');
  // The whole row opens the card, but its note still has to be reachable on its own.
  await page.getByRole('button', { name: 'Notiz bearbeiten' }).click();
  await expect(page.getByLabel('Frage oder Fehler zu dieser Karte')).toHaveValue(
    'Stimmt das noch?',
  );
  await page.getByRole('button', { name: 'Fertig' }).click();
  await expect(page).toHaveURL(/\/karten\?q=/);

  await page.goto(`/decks/${deckId}`);
  await page.getByRole('button', { name: 'Teilen' }).click();
  await expect(page.getByLabel('1 Notiz zu einer markierten Karte mitgeben')).toBeChecked();
  const download = page.waitForEvent('download');
  await page.getByTestId('export-start').click();
  const dir = mkdtempSync(join(tmpdir(), 'lernpaket-'));
  execFileSync('python3', ['-m', 'zipfile', '-e', await (await download).path(), dir]);
  const content = JSON.parse(readFileSync(join(dir, 'content.json'), 'utf8')) as {
    feedback: unknown[];
  };
  expect(content.feedback).toEqual([
    expect.objectContaining({ cardKey: 'fwd', text: 'Stimmt das noch?' }),
  ]);
  await page.getByRole('button', { name: 'Schließen' }).click();

  await page.getByRole('link', { name: '1 markierte Karte lernen' }).click();
  await expect(page.getByTestId('study-card')).toContainText('Frage A');
  await expect(page.getByTestId('study-progress')).toContainText('Karte 1 von 1');

  expect(errors).toEqual([]);
});
