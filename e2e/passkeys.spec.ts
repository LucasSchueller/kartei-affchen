import { expect, test, type Page } from '@playwright/test';

// Passkeys against the running image (scripts/smoke.sh sets E2E_BASE_URL and E2E_PASSKEY_INVITE,
// an invitation link the server's CLI printed). Chromium's virtual authenticator plays the
// device, so the real WebAuthn calls of the browser run end to end. Without E2E_BASE_URL the
// Playwright config does not select this file.

const PASSWORD = 'Passkey-Pass-1';

/** A software authenticator that finds its credentials again (resident key) and always approves. */
async function addVirtualAuthenticator(
  page: Page,
): Promise<{ credentials: () => Promise<number> }> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('WebAuthn.enable');
  const { authenticatorId } = await cdp.send('WebAuthn.addVirtualAuthenticator', {
    options: {
      protocol: 'ctap2',
      transport: 'internal',
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  });
  return {
    credentials: async () =>
      (await cdp.send('WebAuthn.getCredentials', { authenticatorId })).credentials.length,
  };
}

test('passkeys: add one, sign out, sign in with it, rename and remove it', async ({
  page,
}, testInfo) => {
  const baseURL = testInfo.project.use.baseURL;
  const invite = process.env['E2E_PASSKEY_INVITE'];
  if (!baseURL || !invite) {
    throw new Error('E2E_BASE_URL and E2E_PASSKEY_INVITE are required (run through pnpm smoke)');
  }
  const problems: string[] = [];
  page.on('pageerror', (error) => problems.push(`pageerror: ${error.message}`));

  const authenticator = await addVirtualAuthenticator(page);
  // The explicit button is tested with autofill switched off, so that the two ways do not race.
  await page.addInitScript(() => {
    if (localStorage.getItem('e2e-no-conditional') === '1') {
      (
        window.PublicKeyCredential as unknown as {
          isConditionalMediationAvailable: () => Promise<boolean>;
        }
      ).isConditionalMediationAvailable = () => Promise.resolve(false);
    }
  });

  await test.step('register with a password through the invitation', async () => {
    await page.goto(invite);
    await expect(page.getByText(/Du wurdest mit .* eingeladen/)).toBeVisible();
    await page.getByLabel('Name').fill('Passkey-Test');
    await page.getByLabel('Passwort', { exact: true }).fill(PASSWORD);
    await page.getByRole('button', { name: 'Konto anlegen' }).click();
    await expect(page.getByText('Dein Konto ist angelegt, du bist angemeldet.')).toBeVisible();
    // the quiet offer to add a passkey is there, and Google is not (the server has none)
    await expect(page.getByRole('button', { name: 'Passkey hinzufügen' })).toBeVisible();
  });

  await test.step('add a passkey in the account settings', async () => {
    await page.goto('/konto');
    await expect(page.getByText('Noch kein Passkey hinterlegt.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Mit Google verknüpfen' })).toHaveCount(0);
    await page.getByLabel('Name des neuen Passkeys (optional)').fill('Laptop');
    await page.getByRole('button', { name: 'Passkey hinzufügen' }).click();
    await expect(page.getByText('Passkey hinzugefügt.')).toBeVisible();
    await expect(page.getByText('Laptop', { exact: true })).toBeVisible();
    expect(await authenticator.credentials()).toBe(1);
  });

  await test.step('sign out, then sign in with the passkey button', async () => {
    await page.goto('/einstellungen');
    await page.evaluate(() => localStorage.setItem('e2e-no-conditional', '1'));
    await page.getByRole('button', { name: 'Abmelden' }).click();
    await expect(page.getByRole('link', { name: /^Anmelden/ })).toBeVisible();
    await page.goto('/anmelden');
    await expect(page.getByLabel('E-Mail-Adresse')).toHaveAttribute('autocomplete', 'username');
    await page.getByRole('button', { name: 'Mit Passkey anmelden' }).click();
    await expect(page).toHaveURL(/\/einstellungen$/);
    await expect(page.getByText('Angemeldet als Passkey-Test')).toBeVisible();
  });

  await test.step('sign out, then sign in through the autofill of the e-mail field', async () => {
    await page.evaluate(() => localStorage.removeItem('e2e-no-conditional'));
    await page.getByRole('button', { name: 'Abmelden' }).click();
    await expect(page.getByRole('link', { name: /^Anmelden/ })).toBeVisible();
    await page.goto('/anmelden');
    await expect(page.getByLabel('E-Mail-Adresse')).toHaveAttribute(
      'autocomplete',
      'username webauthn',
    );
    // no click: the browser offers the saved passkey and the page signs in with it
    await expect(page).toHaveURL(/\/einstellungen$/);
    await expect(page.getByText('Angemeldet als Passkey-Test')).toBeVisible();
  });

  await test.step('rename the passkey and remove it again', async () => {
    await page.goto('/konto');
    await page.getByRole('button', { name: 'Umbenennen: Laptop' }).click();
    await page.getByLabel('Neuer Name').fill('Büro-Rechner');
    await page.getByRole('button', { name: 'Namen speichern' }).click();
    await expect(page.getByText('Büro-Rechner', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Entfernen: Büro-Rechner' }).click();
    await expect(page.getByText('Passkey entfernt.')).toBeVisible();
    await expect(page.getByText('Noch kein Passkey hinterlegt.')).toBeVisible();
  });

  expect(problems).toEqual([]);
});
