import { expect, test, type Page } from '@playwright/test';

async function createDeck(page: Page, name: string) {
  await page.getByRole('button', { name: 'Neuer Stapel' }).click();
  await page.getByRole('dialog').getByLabel('Name').fill(name);
  await page.getByRole('dialog').getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByRole('link', { name, exact: true })).toBeVisible();
}

test('create decks, nest them and keep the tree after a reload (offline-first)', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });

  await page.goto('/');
  await expect(page).toHaveURL(/\/decks$/);
  await expect(page.getByText('Noch keine Stapel. Lege den ersten an.')).toBeVisible();

  await createDeck(page, 'Anatomie');
  await createDeck(page, 'Pharmakologie');

  // Sub-deck via the add button.
  await page.getByRole('button', { name: 'Bearbeiten', exact: true }).click();
  await page.getByRole('button', { name: 'Optionen für Anatomie' }).click();
  await page.getByRole('button', { name: 'Unterstapel anlegen' }).click();
  await page.getByRole('dialog').getByLabel('Name').fill('Herz');
  await page.getByRole('dialog').getByRole('button', { name: 'Speichern' }).click();

  const rows = page.getByTestId('deck-tree').getByRole('listitem');
  await expect(rows).toHaveCount(3);
  await expect(rows.nth(1)).toContainText('Herz');
  await expect(rows.nth(1)).toHaveAttribute('data-depth', '1');

  // Nest the second root deck below Anatomie by button.
  await page.getByRole('button', { name: 'Optionen für Pharmakologie' }).click();
  await page.getByRole('button', { name: 'Einrücken' }).click();
  await expect(rows.nth(2)).toHaveAttribute('data-depth', '1');

  // Everything survives a reload (IndexedDB), no server involved.
  await page.reload();
  await expect(rows).toHaveCount(3);
  await expect(rows.nth(0)).toHaveAttribute('data-depth', '0');
  await expect(rows.nth(2)).toContainText('Pharmakologie');
  await expect(rows.nth(2)).toHaveAttribute('data-depth', '1');

  // Collapsed sub-decks stay hidden after a reload; a deck dropped inside goes behind them.
  await page.getByRole('button', { name: 'Unterstapel von Anatomie' }).click();
  await expect(rows).toHaveCount(1);
  await page.reload();
  await expect(rows).toHaveCount(1);
  await createDeck(page, 'Zelle');
  await page.getByRole('button', { name: 'Bearbeiten', exact: true }).click();
  const handle = page.getByRole('button', { name: 'Zelle verschieben' });
  await handle.scrollIntoViewIfNeeded();
  const box = (await handle.boundingBox())!;
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 60, y, { steps: 6 });
  await expect(rows.nth(1)).toHaveAttribute('data-depth', '1');
  await page.mouse.up();
  await expect(rows).toHaveCount(4);
  await expect(rows.nth(3)).toContainText('Zelle');
  await expect(rows.nth(3)).toHaveAttribute('data-depth', '1');

  expect(errors).toEqual([]);
});

test('deep link to an unknown deck shows a hint instead of an error', async ({ page }) => {
  await page.goto('/decks/gibt-es-nicht');
  await expect(page.getByText('Dieser Stapel existiert nicht (mehr).')).toBeVisible();
});
