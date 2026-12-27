// Generates public/vorschau.png, the picture messengers show for a shared link (own artwork).
// Usage: node scripts/make-preview.mjs (needs the Chromium of Playwright)
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const file = (path) => new URL(`../${path}`, import.meta.url);
const font = readFileSync(
  file('node_modules/@fontsource-variable/lexend/files/lexend-latin-wght-normal.woff2'),
).toString('base64');
const icon = readFileSync(file('public/favicon.svg'), 'utf8');

const html = `<!doctype html><meta charset="utf-8"><style>
  @font-face { font-family: Lexend; font-weight: 100 900; src: url(data:font/woff2;base64,${font}); }
  body { margin: 0; width: 1200px; height: 630px; display: flex; align-items: center; gap: 64px;
    padding: 0 88px; box-sizing: border-box; font-family: Lexend; color: #12304a;
    background: linear-gradient(180deg, #cde8ff 0%, #e9f5ff 38%, #f7fbff 100%); }
  svg { width: 300px; height: 300px; flex: none; }
  h1 { margin: 0 0 20px; font-size: 80px; font-weight: 600; line-height: 1.1; white-space: nowrap; }
  p { margin: 0; font-size: 36px; }
</style>${icon}<div><h1>Kartei-Äffchen</h1><p>Karteikarten lernen, auch ohne Netz.</p></div>`;

const executablePath = process.env['PLAYWRIGHT_CHROMIUM_PATH'];
const browser = await chromium.launch(executablePath ? { executablePath } : {});
const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
await page.setContent(html);
await page.evaluate(() => document.fonts.ready);
await page.screenshot({ path: fileURLToPath(file('public/vorschau.png')) });
await browser.close();
