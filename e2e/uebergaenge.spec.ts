import { expect, test } from '@playwright/test';
import { collectErrors } from './helpers.js';

test('page changes move, stay quick to use and can be switched off', async ({ page }) => {
  const errors: string[] = [];
  collectErrors(page, errors);
  await page.addInitScript(() => {
    const calls: string[] = [];
    Object.assign(window, { transitionTypes: calls });
    const original = document.startViewTransition?.bind(document);
    if (!original) return;
    document.startViewTransition = (arg) => {
      calls.push(...((arg as { types?: string[] }).types ?? ['none']));
      return original(arg);
    };
  });
  const types = () =>
    page.evaluate(() => (window as unknown as { transitionTypes: string[] }).transitionTypes);
  const nav = page.getByRole('navigation', { name: 'Hauptnavigation' });

  await page.goto('/decks');
  // Tapping on during a running change interrupts it and must not raise an error.
  await nav.getByRole('link', { name: 'Statistik' }).click();
  await nav.getByRole('link', { name: 'Planung' }).click();
  await nav.getByRole('link', { name: 'Einstellungen' }).click();
  await expect(page).toHaveURL(/einstellungen$/);
  expect(await types()).toEqual(['ka-forward', 'ka-back', 'ka-forward']);

  await page.getByRole('link', { name: /^Aussehen/ }).click();
  await page.getByRole('checkbox', { name: /^Animationen/ }).uncheck();
  const before = (await types()).length;
  await nav.getByRole('link', { name: 'Stapel' }).click();
  await expect(page.getByRole('heading', { name: 'Hallo!' })).toBeVisible();
  expect((await types()).length).toBe(before);
  expect(errors).toEqual([]);
});
