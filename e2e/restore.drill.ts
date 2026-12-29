import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { createDeck, makeImage } from './helpers.js';

// Restore drill (docs/wiederherstellung.md): two browsers stand for two devices, the server is
// backed up, destroyed and rebuilt with the very scripts the operator uses. Invented data only.
const DIR = process.env['DRILL_DIR'] ?? '';
const PASSWORD = 'Drill-Pass-1';
const EMAIL = 'admin@example.test';
const SYNC_PAGE = '/einstellungen';

const run = (cmd: string, args: string[]): string => {
  console.log(`  $ ${path.basename(cmd)} ${args.join(' ')}`);
  return execFileSync(cmd, args, {
    encoding: 'utf8',
    env: { ...process.env, BACKUP_ENV: path.join(DIR, 'backup.env') },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
};
const compose = (...args: string[]): string =>
  run('docker', ['compose', '--progress', 'quiet', '-f', 'docker/compose.drill.yaml', ...args]);
const script = (name: string, ...args: string[]): string => {
  const out = run(`docker/backup/${name}.sh`, args);
  console.log(out.replace(/^/gm, '    '));
  return out;
};
/** Tables, functions, policies and grants. pg_dump adds a random \\restrict key, which is dropped. */
const schema = (): string =>
  compose('exec', '-T', 'db', 'pg_dump', '-U', 'kartei_owner', '--schema-only', 'kartei').replace(
    /^\\(un)?restrict .*$/gm,
    '',
  );
const sqlIn = (db: string, query: string): string =>
  run('docker', [
    ...['exec', 'kartei-drill-db', 'psql', '-X', '-qAt', '-U', 'kartei_owner', '-d', db, '-c'],
    query,
  ]).trim();
const sql = (query: string): string => sqlIn('kartei', query);
/** Image files in the media volume; every one must match its name (SHA-256). */
const mediaFiles = (): number =>
  Number(
    run('docker', [
      ...['exec', 'kartei-drill-app', 'sh', '-c'],
      'cd /data/media && for f in $(find . -type f -not -path "*/.partial/*"); do ' +
        'echo "$(basename "$f")  $f"; done | sha256sum --check --quiet - >&2 && find . -type f -not -path "*/.partial/*" | wc -l',
    ]).trim(),
  );

async function device(browser: Browser): Promise<Page> {
  return (await browser.newContext()).newPage();
}

async function signIn(page: Page): Promise<void> {
  await page.goto('/anmelden');
  await page.getByLabel('E-Mail-Adresse').fill(EMAIL);
  await page.getByLabel('Passwort', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Anmelden', exact: true }).click();
  await expect(page).toHaveURL(/\/einstellungen$/);
}

/** Goes to a page inside the running app: no reload, the sync engine keeps its memory. */
async function within(page: Page, to: string): Promise<void> {
  await page.evaluate((url) => {
    history.pushState({}, '', url);
    dispatchEvent(new PopStateEvent('popstate', { state: {} }));
  }, to);
}

async function syncNow(page: Page): Promise<void> {
  await within(page, SYNC_PAGE);
  const button = page.getByRole('button', { name: 'Jetzt abgleichen' });
  await expect(button).toBeEnabled();
  await button.click();
  await expect(button).toBeEnabled();
  await expect(page.getByTestId('sync-section').getByRole('status')).toHaveText('Bereit.');
}

async function addCard(page: Page, deckId: string, front: string, size?: number): Promise<void> {
  await within(page, `/decks/${deckId}`);
  await page.getByRole('link', { name: 'Neue Karte' }).click();
  const field = page.getByLabel('Vorderseite', { exact: true });
  await field.fill(`${front} `);
  if (size) {
    const buffer = await makeImage(page, size, size);
    await page
      .getByTestId('image-file-input')
      .first()
      .setInputFiles({ name: 'bild.png', mimeType: 'image/png', buffer });
    await expect(field).toHaveValue(/media:/);
  }
  await page.getByLabel('Rückseite', { exact: true }).fill('Antwort');
  await page.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByTestId('note-list')).toContainText(front);
}

/** Opens a card and checks that its picture is really drawn. */
async function expectPicture(page: Page, deckId: string, front: string): Promise<void> {
  await within(page, `/decks/${deckId}`);
  await page
    .getByTestId('note-list')
    .getByRole('button', { name: `Optionen für ${front}` })
    .click();
  await page.getByRole('link', { name: 'Ansehen' }).click();
  const image = page.getByTestId('card-view').locator('img');
  await expect
    .poll(() => image.evaluate((img: HTMLImageElement) => img.naturalWidth))
    .toBeGreaterThan(0);
}

test('backup, total loss, restore, sync with a newer and an older device', async ({ browser }) => {
  test.skip(!DIR, 'run through scripts/restore-drill.sh');
  const laptop = await device(browser);
  const tablet = await device(browser);
  let deck = '';
  let schemaBefore = '';
  const files = [path.join(DIR, 'kartei.dump'), path.join(DIR, 'media.tar.gz')] as const;

  await test.step('two devices share one account, then the backups are made', async () => {
    const link = compose('exec', '-T', 'app', 'node', 'dist/cli.js', 'invite', EMAIL).trim();
    await laptop.goto(link);
    await laptop.getByLabel('Name').fill('Probe');
    await laptop.getByLabel('Passwort', { exact: true }).fill(PASSWORD);
    await laptop.getByRole('button', { name: 'Konto anlegen' }).click();
    await expect(laptop.getByText('Dein Konto ist angelegt')).toBeVisible();
    deck = await createDeck(laptop, 'Übungsstapel');
    await addCard(laptop, deck, 'Vor der Sicherung', 300);
    await syncNow(laptop);
    await signIn(tablet);
    await syncNow(tablet);
    await expectPicture(tablet, deck, 'Vor der Sicherung');

    schemaBefore = schema();
    expect(schemaBefore).toContain('GRANT ALL ON FUNCTION public.connector_purge_decided');
    script('backup', '--init');
    // The same two files the daily job on the server writes: custom dump and tar of the volume.
    run('bash', [
      ...['-euo', 'pipefail', '-c'],
      `docker exec kartei-drill-db pg_dump -U kartei_owner -Fc kartei > "$1" &&
       docker run --rm --volumes-from kartei-drill-app:ro postgres:18 tar -C /data -cz media > "$2"`,
      ...['_', ...files],
    ]);
  });

  await test.step('the laptop goes on after the backup, the tablet stays behind', async () => {
    await addCard(laptop, deck, 'Nach der Sicherung', 400);
    await syncNow(laptop);
    expect(mediaFiles()).toBe(2);
  });

  await test.step('the server is lost with all volumes, the laptop keeps working', async () => {
    compose('down', '-v');
    await addCard(laptop, deck, 'Ohne Server');
  });

  await test.step('the backup passes the check and is restored on an empty server', () => {
    const volumes = () => run('docker', ['volume', 'ls', '-q']);
    const before = volumes();
    expect(script('verify', '--restic')).toContain('Probe bestanden');
    expect(volumes()).toBe(before); // no copy of the data stays behind
    // A new machine gets compose file and secrets back first.
    script('restore', '--config', path.join(DIR, 'found'));
    const secret = (dir: string) =>
      readFileSync(path.join(DIR, dir, 'secrets/auth_secret'), 'utf8');
    expect(secret('found/config')).toBe(secret('server'));
    compose('up', '-d', '--wait', 'db');
    compose('up', '--no-start', 'app');
    script('restore', '--restic', 'latest', '--yes');
    expect(schema()).toBe(schemaBefore); // before the app starts and could repair anything
    compose('up', '-d', '--wait');
    expect(sql("SELECT count(*) FROM sync_record WHERE tbl = 'notes'")).toBe('1');
    expect(mediaFiles()).toBe(1);
  });

  const everything = async (page: Page): Promise<void> => {
    for (const card of ['Vor der Sicherung', 'Nach der Sicherung'])
      await expectPicture(page, deck, card);
    await within(page, `/decks/${deck}`);
    await expect(page.getByTestId('note-list')).toContainText('Ohne Server');
  };

  await test.step('the older device syncs without a question, still signed in', async () => {
    await syncNow(tablet);
    await expect(tablet.getByTestId('sync-data-loss')).toHaveCount(0);
  });

  await test.step('the newer device refills the server, pictures included', async () => {
    await within(laptop, SYNC_PAGE);
    await laptop.getByRole('button', { name: 'Jetzt abgleichen' }).click();
    const notice = laptop.getByTestId('sync-data-loss');
    await expect(notice).toBeVisible();
    await notice.getByRole('button', { name: 'Server aus diesem Gerät wiederherstellen' }).click();
    await expect(notice).toHaveCount(0);
    expect(sql("SELECT count(*) FROM sync_record WHERE tbl = 'notes'")).toBe('3');
    expect(mediaFiles()).toBe(2);
  });

  await test.step('the older device and a new one get everything', async () => {
    await syncNow(tablet);
    await everything(tablet);
    const phone = await device(browser);
    await signIn(phone);
    await syncNow(phone);
    await everything(phone);
    await phone.context().close();
  });

  await test.step('daily files over an existing database, with a new AUTH_SECRET', async () => {
    writeFileSync(path.join(DIR, 'server/secrets/auth_secret'), randomBytes(32).toString('hex'));
    compose('stop', 'app');
    script('restore', '--files', ...files, '--yes');
    compose('up', '-d', '--wait', '--force-recreate', 'app');
    const kept = sql("SELECT datname FROM pg_database WHERE datname LIKE 'kartei_vor_%'");
    expect(sqlIn(kept, "SELECT count(*) FROM sync_record WHERE tbl = 'notes'")).toBe('3');
    expect(sql("SELECT count(*) FROM sync_record WHERE tbl = 'notes'")).toBe('1');

    // The old session is gone with the secret, the password still works.
    await laptop.reload();
    await signIn(laptop);
    const notice = laptop.getByTestId('sync-data-loss');
    await expect(notice).toBeVisible();
    await notice.getByRole('button', { name: 'Server aus diesem Gerät wiederherstellen' }).click();
    await expect(notice).toHaveCount(0);
    expect(sql("SELECT count(*) FROM sync_record WHERE tbl = 'notes'")).toBe('3');
    expect(mediaFiles()).toBe(2);
  });
});
