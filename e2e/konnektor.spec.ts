import { createHash, randomBytes } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { createDeck } from './helpers.js';

// The connector for Claude against the running image (ADR 0029): scripts/smoke.sh sets
// E2E_BASE_URL and E2E_CONNECTOR_INVITE. The test plays Claude's part (OAuth client and MCP
// calls); claude.ai itself is never contacted, its callback address is answered by the test.

const PASSWORD = 'Konnektor-Pass-1';
const CLIENT_ID = 'https://claude.ai/oauth/mcp-oauth-client-metadata';
const REDIRECT_URI = 'https://claude.ai/api/mcp/auth_callback';
/** Looks like a number on purpose: it has to come back character by character. */
const STATE = '00123456789012345678901234567890';

const TITLE = 'Wichtige Knoten';
const CARDS = [
  { type: 'basic', front: 'Wofür nimmst du den **Palstek**?', back: 'Für eine feste Schlaufe.' },
  { type: 'cloze', text: 'Der {{c1::Achtknoten}} verhindert das Ausrauschen einer Leine.' },
  { type: 'basic', front: 'Welcher Knoten verbindet zwei Leinen?', back: 'Der Schotstek.' },
];

test('connector: connect, propose cards, accept them, disconnect', async ({ page }, testInfo) => {
  const baseURL = testInfo.project.use.baseURL;
  const invite = process.env['E2E_CONNECTOR_INVITE'];
  if (!baseURL || !invite) {
    throw new Error('E2E_BASE_URL and E2E_CONNECTOR_INVITE are required (run through pnpm smoke)');
  }
  const problems: string[] = [];
  page.on('pageerror', (error) => problems.push(`pageerror: ${error.message}`));
  await page.route('https://claude.ai/**', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<title>Claude</title>' }),
  );

  const deckId = await test.step('register and make a deck', async () => {
    await page.goto(invite);
    await page.getByLabel('Name').fill('Konnektor-Test');
    await page.getByLabel('Passwort', { exact: true }).fill(PASSWORD);
    await page.getByRole('button', { name: 'Konto anlegen' }).click();
    await expect(page.getByText('Dein Konto ist angelegt, du bist angemeldet.')).toBeVisible();
    return createDeck(page, 'Segeln');
  });

  const verifier = randomBytes(32).toString('base64url');
  const authorize = new URL('/verbinden', baseURL);
  const resource = new URL('/mcp', baseURL).toString();
  authorize.search = new URLSearchParams({
    response_type: 'code',
    client_id: CLIENT_ID,
    redirect_uri: REDIRECT_URI,
    code_challenge: createHash('sha256').update(verifier).digest('base64url'),
    code_challenge_method: 'S256',
    scope: 'cards:read cards:propose',
    state: STATE,
    resource,
  }).toString();

  const code = await test.step('agree to the connection', async () => {
    await page.goto(authorize.toString());
    await expect(page).toHaveURL(new URL('/verbinden', baseURL).toString());
    await expect(page.getByText(/Claude \(claude\.ai\) möchte/)).toBeVisible();
    await page.getByRole('button', { name: 'Verbinden' }).click();
    await page.waitForURL(/^https:\/\/claude\.ai\/api\/mcp\/auth_callback/);
    const answer = new URL(page.url()).searchParams;
    expect(answer.get('state')).toBe(STATE);
    return answer.get('code') ?? '';
  });

  const token = await test.step('exchange the code', async () => {
    const res = await fetch(new URL('/oauth/token', baseURL), {
      method: 'POST',
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        client_id: CLIENT_ID,
        redirect_uri: REDIRECT_URI,
        code,
        code_verifier: verifier,
        resource,
      }),
    });
    expect(res.status).toBe(200);
    return ((await res.json()) as { access_token: string }).access_token;
  });

  const callTool = (name: string, args: object) =>
    fetch(resource, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        'MCP-Protocol-Version': '2025-06-18',
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name, arguments: args },
      }),
    });

  await test.step('propose cards for the deck the app has synced', async () => {
    await expect
      .poll(async () => (await callTool('list_decks', {})).text(), { timeout: 20_000 })
      .toContain('Segeln');
    const res = await callTool('propose_cards', {
      title: TITLE,
      deck_id: deckId,
      cards: CARDS,
    });
    expect(res.status).toBe(200);
    expect(await res.text()).toContain('/vorschlaege/');
  });

  await test.step('accept two of the three cards', async () => {
    await page.goto('/decks');
    await expect(page.getByTestId('proposals-hint')).toContainText(TITLE);
    await page.getByTestId('proposals-hint').getByRole('link').click();
    await expect(page.getByText('Achtknoten')).toBeVisible();
    await page.getByRole('checkbox', { name: 'Notiz 3 übernehmen' }).uncheck();
    await page.getByRole('button', { name: '2 Notizen übernehmen' }).click();
    await expect(page.getByText('2 Notizen sind jetzt in deinem Stapel.')).toBeVisible();
    await page.getByRole('link', { name: 'Zum Stapel' }).click();
    await expect(page.getByText(/Palstek/)).toBeVisible();
    await expect(page.getByText(/Schotstek|zwei Leinen/)).toHaveCount(0);
  });

  await test.step('end the connection in the settings', async () => {
    await page.goto('/einstellungen');
    await page.getByRole('link', { name: /^Claude/ }).click();
    await page.getByRole('button', { name: 'Trennen' }).click();
    await expect(page.getByText(/Claude hat keinen Zugriff mehr/)).toBeVisible();
    expect((await callTool('list_decks', {})).status).toBe(401);
  });

  expect(problems).toEqual([]);
});
