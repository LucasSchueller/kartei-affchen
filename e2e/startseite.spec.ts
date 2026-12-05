import { expect, test } from '@playwright/test';

test('start page shows title, subtitle and manifest', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });

  await page.goto('/');

  await expect(page.locator('html')).toHaveAttribute('lang', 'de');
  await expect(page.getByRole('heading', { level: 1, name: 'Kartei-Äffchen' })).toBeVisible();
  await expect(page.getByText('Karteikarten lernen, auch ohne Netz.')).toBeVisible();
  await expect(page.locator('link[rel="manifest"]')).toHaveAttribute(
    'href',
    /manifest\.webmanifest/,
  );
  expect(errors).toEqual([]);
});

test('service worker becomes active', async ({ page }) => {
  await page.goto('/');
  const active = await page.evaluate(async () => {
    const registration = await navigator.serviceWorker.ready;
    return registration.active !== null;
  });
  expect(active).toBe(true);
});
