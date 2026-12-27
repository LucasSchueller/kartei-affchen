import { expect, test } from '@playwright/test';

interface ManifestIcon {
  src: string;
  sizes: string;
  type: string;
  purpose?: string;
}

test('manifest is installable: standalone, id, icons 192 and 512 incl. maskable', async ({
  page,
  request,
}) => {
  await page.goto('/');
  const href = await page.locator('link[rel="manifest"]').getAttribute('href');
  const response = await request.get(new URL(href ?? '', page.url()).toString());
  expect(response.ok()).toBe(true);
  const manifest = (await response.json()) as {
    display: string;
    id: string;
    icons: ManifestIcon[];
  };
  expect(manifest.display).toBe('standalone');
  expect(manifest.id).toBe('/');
  const sizes = manifest.icons.map((i) => i.sizes);
  expect(sizes).toContain('192x192');
  expect(sizes).toContain('512x512');
  expect(manifest.icons.some((i) => i.purpose === 'maskable')).toBe(true);
  for (const icon of manifest.icons) {
    const r = await request.get(new URL(icon.src, page.url()).toString());
    expect(r.ok(), icon.src).toBe(true);
    expect(r.headers()['content-type']).toContain(icon.type.split('/')[1]);
  }
});

const IPHONE_UA =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';

test.describe('iOS browser tab', () => {
  test.use({ userAgent: IPHONE_UA });

  test('shows the home screen hint and remembers closing it across reloads', async ({ page }) => {
    await page.goto('/decks');
    const hint = page.getByTestId('install-hint');
    await expect(hint).toBeVisible();
    await expect(hint).toContainText('Zum Home-Bildschirm hinzufügen');
    await page.getByRole('button', { name: 'Hinweis schließen' }).click();
    await expect(hint).toBeHidden();
    await page.reload();
    await expect(page.getByRole('heading', { level: 1, name: 'Kartei-Äffchen' })).toBeVisible();
    await expect(page.getByTestId('install-hint')).toHaveCount(0);
  });
});

test('desktop browsers see no home screen hint', async ({ page }) => {
  await page.goto('/decks');
  await expect(page.getByRole('heading', { level: 1, name: 'Kartei-Äffchen' })).toBeVisible();
  await expect(page.getByTestId('install-hint')).toHaveCount(0);
});

test('settings show the storage status and creating a deck asks for persistence', async ({
  page,
}) => {
  await page.addInitScript(() => {
    let granted = false;
    const calls: boolean[] = [];
    (window as unknown as { __persistCalls: boolean[] }).__persistCalls = calls;
    Object.defineProperty(navigator, 'storage', {
      configurable: true,
      value: {
        persisted: () => Promise.resolve(granted),
        persist: () => {
          granted = true;
          calls.push(true);
          return Promise.resolve(true);
        },
      },
    });
  });
  await page.goto('/decks');
  await page.getByRole('link', { name: 'Einstellungen', exact: true }).click();
  await page.getByRole('link', { name: /^Sicherung/ }).click();
  await expect(page.getByTestId('persist-status')).toHaveText('Nicht geschützt');

  await page.getByRole('navigation').getByRole('link', { name: 'Stapel' }).click();
  await page.getByRole('button', { name: 'Neuer Stapel' }).click();
  await page.getByRole('dialog').getByLabel('Name').fill('Anatomie');
  await page.getByRole('dialog').getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByRole('link', { name: 'Anatomie', exact: true })).toBeVisible();

  await page.getByRole('link', { name: 'Einstellungen', exact: true }).click();
  await page.getByRole('link', { name: /^Sicherung/ }).click();
  await expect(page.getByTestId('persist-status')).toHaveText('Geschützt');
  expect(
    await page.evaluate(() => (window as unknown as { __persistCalls: boolean[] }).__persistCalls),
  ).toHaveLength(1);
});
