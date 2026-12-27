import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { createDeck } from './helpers.js';

// Accounts against the running image (scripts/smoke.sh sets E2E_BASE_URL and E2E_ADMIN_INVITE,
// the invitation link the server's CLI printed for the first admin). Without E2E_BASE_URL the
// Playwright config does not select this file.

const PASSWORD = 'Smoke-Pass-1';
const MELLI_EMAIL = 'melli@example.test';

interface Watch {
  problems: string[];
  /**
   * The browser logs every 401 answer as a console error. Expected only where the flow ends a
   * session on purpose: the client's follow-up sign-out of the already ended session, and the
   * rejected sign-in with deleted credentials.
   */
  expectFailedRequest: boolean;
}

/** A fresh browser context (own cookies and IndexedDB) that records console errors and CSP violations. */
async function newWatchedContext(
  browser: Browser,
  baseURL: string,
): Promise<{ context: BrowserContext; page: Page; watch: Watch }> {
  const context = await browser.newContext({ baseURL });
  const watch: Watch = { problems: [], expectFailedRequest: false };
  await context.exposeFunction('reportCsp', (detail: string) => {
    watch.problems.push(`CSP violation: ${detail}`);
  });
  await context.addInitScript(() => {
    document.addEventListener('securitypolicyviolation', (event) => {
      void (window as unknown as { reportCsp: (d: string) => Promise<void> }).reportCsp(
        `${event.violatedDirective} ${event.blockedURI}`,
      );
    });
  });
  const page = await context.newPage();
  page.on('pageerror', (error) => watch.problems.push(`pageerror: ${error.message}`));
  page.on('console', (message) => {
    if (message.type() !== 'error') return;
    if (watch.expectFailedRequest && message.text().includes('401')) return;
    watch.problems.push(`console: ${message.text()}`);
  });
  return { context, page, watch };
}

/** Submits the sign-in form; with `expectSuccess` it waits for the redirect to the settings. */
async function signIn(
  page: Page,
  email: string,
  password: string,
  expectSuccess = true,
): Promise<void> {
  await page.goto('/anmelden');
  await page.getByLabel('E-Mail-Adresse').fill(email);
  await page.getByLabel('Passwort', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Anmelden', exact: true }).click();
  if (expectSuccess) await expect(page).toHaveURL(/\/einstellungen$/);
}

async function acceptInvitation(page: Page, link: string, name: string): Promise<void> {
  await page.goto(link);
  await expect(page.getByText(/Du wurdest mit .* eingeladen/)).toBeVisible();
  await page.getByLabel('Name').fill(name);
  await page.getByLabel('Passwort', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Konto anlegen' }).click();
  await expect(page.getByText('Dein Konto ist angelegt, du bist angemeldet.')).toBeVisible();
}

test('accounts: invite, register, sign in, see users, sign out everywhere, delete', async ({
  browser,
}, testInfo) => {
  const baseURL = testInfo.project.use.baseURL;
  const adminInvite = process.env['E2E_ADMIN_INVITE'];
  if (!baseURL || !adminInvite) {
    throw new Error('E2E_BASE_URL and E2E_ADMIN_INVITE are required (run through pnpm smoke)');
  }

  const admin = await newWatchedContext(browser, baseURL);
  const melli = await newWatchedContext(browser, baseURL);

  await test.step('the first admin registers with the link from the CLI', async () => {
    await acceptInvitation(admin.page, adminInvite, 'Admin');
  });

  const melliLink = await test.step('the admin invites a second person', async () => {
    await admin.page.goto('/admin');
    await admin.page.getByLabel('E-Mail-Adresse der Person').fill(MELLI_EMAIL);
    await admin.page.getByRole('button', { name: 'Einladen' }).click();
    const link = await admin.page.getByRole('textbox', { name: 'Link' }).inputValue();
    expect(link).toContain('/einladung#t=');
    return link;
  });

  await test.step('the second person registers in another browser, signs out and in again', async () => {
    await acceptInvitation(melli.page, melliLink, 'Melli');
    // Learning data made on this device before the sign-out must survive everything below.
    await createDeck(melli.page, 'Lokaler Stapel');

    await melli.page.goto('/einstellungen');
    // A sync request still under way when the session ends is rightly answered with 401.
    await expect(melli.page.getByRole('button', { name: 'Abmelden' })).toBeVisible();
    await melli.page.waitForLoadState('networkidle');
    await melli.page.getByRole('button', { name: 'Abmelden' }).click();
    await expect(melli.page.getByRole('link', { name: /^Anmelden/ })).toBeVisible();

    await signIn(melli.page, MELLI_EMAIL, PASSWORD);
    await expect(melli.page.getByText('Angemeldet als Melli')).toBeVisible();
  });

  await test.step('the admin sees the new user with a session', async () => {
    await admin.page.goto('/admin');
    await expect(admin.page.getByText('Melli', { exact: true }).first()).toBeVisible();
    await expect(admin.page.getByRole('button', { name: /Reset-Link/ }).first()).toBeVisible();
  });

  await test.step('signing out on all devices keeps the local decks', async () => {
    await melli.page.goto('/konto');
    await expect(melli.page.getByText('Dieses Gerät')).toBeVisible();
    melli.watch.expectFailedRequest = true;
    await melli.page.getByRole('button', { name: 'Auf allen Geräten abmelden' }).click();
    await expect(melli.page.getByRole('link', { name: /^Anmelden/ })).toBeVisible();

    // Reads still in flight from the account page may answer 401 after the revocation.
    await melli.page.goto('/decks');
    await expect(
      melli.page.getByRole('link', { name: 'Lokaler Stapel', exact: true }),
    ).toBeVisible();
    melli.watch.expectFailedRequest = false;
  });

  await test.step('the account is deleted and the old credentials stop working', async () => {
    await signIn(melli.page, MELLI_EMAIL, PASSWORD);
    await melli.page.goto('/konto');
    await melli.page.getByRole('button', { name: 'Konto löschen' }).click();
    const dialog = melli.page.getByRole('alertdialog');
    await dialog.getByLabel('Passwort zur Bestätigung').fill(PASSWORD);
    await dialog.getByLabel(/Tippe .* zur Bestätigung/).fill('löschen');
    melli.watch.expectFailedRequest = true;
    await dialog.getByRole('button', { name: 'Konto endgültig löschen' }).click();
    await expect(
      melli.page.getByText('Dein Konto ist gelöscht. Die Daten auf diesem Gerät sind erhalten.'),
    ).toBeVisible();

    await signIn(melli.page, MELLI_EMAIL, PASSWORD, false);
    await expect(melli.page.getByText('E-Mail-Adresse oder Passwort stimmen nicht.')).toBeVisible();
    melli.watch.expectFailedRequest = false;
  });

  expect(admin.watch.problems).toEqual([]);
  expect(melli.watch.problems).toEqual([]);
  await admin.context.close();
  await melli.context.close();
});
