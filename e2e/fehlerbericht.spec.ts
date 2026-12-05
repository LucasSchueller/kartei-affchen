import { expect, test } from '@playwright/test';

test('the error report view is reachable and shows a local report', async ({ page }) => {
  await page.goto('/decks');
  await expect(page.getByRole('heading', { name: 'Kartei-Äffchen' })).toBeVisible();
  await page.goto('/fehlerbericht');
  await expect(page.getByRole('heading', { name: 'Fehlerbericht' })).toBeVisible();
  await expect(page.getByTestId('error-report')).toContainText('kartei-fehlerbericht');
  await expect(page.getByRole('button', { name: 'Kopieren' })).toBeVisible();
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Herunterladen' }).click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/^fehlerbericht-\d{4}-\d{2}-\d{2}\.json$/);
});
