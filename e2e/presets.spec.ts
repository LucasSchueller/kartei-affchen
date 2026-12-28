import { expect, test, type Page } from '@playwright/test';

async function createDeck(page: Page, name: string) {
  await page.getByRole('button', { name: 'Neuer Stapel' }).click();
  await page.getByRole('dialog').getByLabel('Name').fill(name);
  await page.getByRole('dialog').getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByRole('link', { name, exact: true })).toBeVisible();
}

test('preset change reaches the sub-deck, override can be reset, all survives a reload', async ({
  page,
}) => {
  await page.goto('/presets');
  await page.getByRole('button', { name: 'Neue Vorlage' }).click();
  await page.getByLabel('Name der neuen Vorlage').fill('Intensiv');
  await page.getByRole('button', { name: 'Speichern' }).click();
  await page.getByRole('link', { name: 'Intensiv' }).click();
  const perDay = page.getByLabel('Neue Karten pro Tag', { exact: true });
  await perDay.fill('5');
  await expect(perDay).toHaveValue('5');

  await page.goto('/decks');
  await createDeck(page, 'Anatomie');
  await page.getByRole('button', { name: 'Bearbeiten', exact: true }).click();
  await page.getByRole('button', { name: 'Optionen für Anatomie' }).click();
  await page.getByRole('button', { name: 'Unterstapel anlegen' }).click();
  await page.getByRole('dialog').getByLabel('Name').fill('Herz');
  await page.getByRole('dialog').getByRole('button', { name: 'Speichern' }).click();

  await page.getByRole('link', { name: 'Anatomie', exact: true }).click();
  await page.getByRole('link', { name: 'Lerneinstellungen' }).click();
  await page.getByTestId('settings-preset').locator('summary').click();
  await page.getByLabel('Vorlage für diesen Stapel').selectOption({ label: 'Intensiv' });
  await expect(page.getByTestId('source-newPerDay')).toContainText('Aus der Vorlage „Intensiv“');

  // The sub-deck inherits the value.
  await page.getByRole('link', { name: 'Zurück zu den Stapeln' }).click();
  await page.getByRole('link', { name: 'Herz', exact: true }).click();
  await page.getByRole('link', { name: 'Lerneinstellungen' }).click();
  const childValue = page.getByLabel('Neue Karten pro Tag', { exact: true });
  await expect(childValue).toHaveValue('5');
  await expect(page.getByTestId('source-newPerDay')).toContainText(
    'Vom Stapel „Anatomie“ übernommen',
  );

  // Override for this deck only.
  await childValue.fill('9');
  await expect(page.getByTestId('source-newPerDay')).toContainText('Nur hier geändert');

  await page.reload();
  await expect(page.getByLabel('Neue Karten pro Tag', { exact: true })).toHaveValue('9');
  await expect(page.getByTestId('source-newPerDay')).toContainText('Nur hier geändert');

  // Reset: the inherited value is back, also after a reload.
  await page.getByRole('button', { name: 'Neue Karten pro Tag zurücksetzen' }).click();
  await expect(page.getByLabel('Neue Karten pro Tag', { exact: true })).toHaveValue('5');
  await page.reload();
  await expect(page.getByLabel('Neue Karten pro Tag', { exact: true })).toHaveValue('5');
  await expect(page.getByTestId('source-newPerDay')).toContainText(
    'Vom Stapel „Anatomie“ übernommen',
  );
});
