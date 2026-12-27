import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';

// The downloaded Claude skill works on its own: its script builds a package from the first example
// of its guide, and the app imports that package.
test('downloads the Claude skill offline, and a package built with it can be imported', async ({
  page,
  context,
}) => {
  await page.goto('/daten');
  // From here on everything comes from the service worker's cache.
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await expect
    .poll(() => page.evaluate(() => navigator.serviceWorker.controller !== null))
    .toBe(true);
  await context.setOffline(true);
  await expect(page.getByTestId('skill-download')).toBeVisible();
  const downloading = page.waitForEvent('download');
  await page.getByTestId('skill-download').click();
  const zip = await (await downloading).path();
  await expect(page.getByTestId('skill-done')).toBeVisible();

  const dir = mkdtempSync(join(tmpdir(), 'skill-'));
  execFileSync('python3', ['-m', 'zipfile', '-e', zip, dir]);
  const skill = join(dir, 'lernpaket-erstellen');
  const guide = readFileSync(join(skill, 'anleitung.md'), 'utf8');
  const [manifest, content] = [...guide.matchAll(/```json\n([\s\S]*?)```/g)].map((m) => m[1] ?? '');
  const work = join(dir, 'arbeit');
  mkdirSync(work);
  writeFileSync(join(work, 'manifest.json'), manifest ?? '');
  writeFileSync(join(work, 'content.json'), content ?? '');
  const target = join(dir, 'botanik-1.0.0.lernpaket');
  execFileSync('python3', [join(skill, 'lernpaket_bauen.py'), work, target]);

  await page.getByTestId('import-open').click();
  await page.getByTestId('import-file').setInputFiles(target);
  await expect(page.getByTestId('import-analysis')).toBeVisible();
  await page.getByTestId('import-start').click();
  await expect(page.getByTestId('import-report')).toBeVisible();
});
