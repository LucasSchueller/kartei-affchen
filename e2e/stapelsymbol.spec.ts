import { expect, test } from '@playwright/test';
import { createDeck } from './helpers.js';

test('offline: a deck symbol is searched, selected and still shown after a reload', async ({
  page,
  context,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await createDeck(page, 'Pharmakologie');

  // All icon files belong to the precache, nobody has opened the picker yet.
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));
  await page.reload();
  await expect
    .poll(() => page.evaluate(() => navigator.serviceWorker.controller !== null))
    .toBe(true);
  await context.setOffline(true);

  await page.goto('/decks');
  await page.getByRole('button', { name: 'Bearbeiten', exact: true }).click();
  await page.getByRole('button', { name: 'Pharmakologie bearbeiten' }).click();
  await page.getByRole('button', { name: 'Symbol auswählen' }).click();
  const picker = page.getByRole('dialog', { name: 'Symbol auswählen' });
  await expect(picker.getByRole('region', { name: 'Passend zu „Pharmakologie“' })).toBeVisible();

  await picker.getByRole('searchbox').fill('Vergiftungen');
  const tile = picker.locator('[data-icon="hi:poison"]');
  await expect(tile.locator('svg path').first()).toBeAttached();
  // Arrow keys walk through the results.
  const tiles = picker.locator('[data-icon]');
  await tiles.first().focus();
  await page.keyboard.press('ArrowRight');
  await expect(tiles.nth(1)).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowUp');
  await expect(tiles.nth(1)).toBeFocused();
  await tile.click();
  await expect(picker).toHaveCount(0);
  await page.getByRole('button', { name: 'Speichern' }).click();

  const symbol = page.getByTestId('deck-tree').locator('.ka-deck-dot svg');
  await expect(symbol).toHaveAttribute('viewBox', '0 0 48 48');
  await page.reload();
  await expect(symbol).toHaveAttribute('viewBox', '0 0 48 48');
  expect(errors).toEqual([]);
});
