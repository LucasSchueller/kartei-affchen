// Generates every picture of the app outside the app itself from the monkey in @kartei/ui:
// favicon, home screen icons and the link preview. The drawing lives only in
// packages/ui/src/aeffchenArt.ts, so never edit the files in public/ by hand.
// Usage: pnpm --filter @kartei/ui build && node scripts/make-icons.mjs
// Needs the Chromium of Playwright (or PLAYWRIGHT_CHROMIUM_PATH).
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { colors, MONKEY_HEAD } from '@kartei/ui';

const file = (path) => new URL(`../${path}`, import.meta.url);
const sky = [colors.light['track.current'], colors.light['bg.top']];

// The head alone: with body and cloud the face would be unreadable in a browser tab.
const { art, x, y, width, height } = MONKEY_HEAD;

/** Head centred on a 512 square, `head` units wide. `radius` null leaves out the background. */
function icon(head, radius) {
  const scale = Number((head / width).toFixed(4));
  const background =
    radius === null
      ? ''
      : `<linearGradient id="sky" x2="0" y2="1"><stop stop-color="${sky[0]}"/>` +
        `<stop offset="1" stop-color="${sky[1]}"/></linearGradient>` +
        `<rect width="512" height="512" rx="${radius}" fill="url(#sky)"/>`;
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">${background}` +
    `<g transform="translate(256 256) scale(${scale}) translate(${-(x + width / 2)} ${-(y + height / 2)})">` +
    `${art}</g></svg>`
  );
}

const rounded = icon(400, 112);
const font = readFileSync(
  file('node_modules/@fontsource-variable/lexend/files/lexend-latin-wght-normal.woff2'),
).toString('base64');
const preview = `<style>
  @font-face { font-family: Lexend; font-weight: 100 900; src: url(data:font/woff2;base64,${font}); }
  body { display: flex; align-items: center; gap: 64px; padding: 0 88px; box-sizing: border-box;
    font-family: Lexend; color: ${colors.light.text}; background: ${colors.light['bg.gradient']}; }
  svg { width: 300px; height: 300px; flex: none; }
  h1 { margin: 0 0 20px; font-size: 80px; font-weight: 600; line-height: 1.1; white-space: nowrap; }
  p { margin: 0; font-size: 36px; }
</style>${rounded}<div><h1>Kartei-Äffchen</h1><p>Karteikarten lernen, auch ohne Netz.</p></div>`;

const executablePath = process.env['PLAYWRIGHT_CHROMIUM_PATH'];
const browser = await chromium.launch(executablePath ? { executablePath } : {});
const page = await browser.newPage();

async function shoot(name, w, h, body) {
  await page.setViewportSize({ width: w, height: h });
  await page.setContent(
    `<!doctype html><meta charset="utf-8"><style>body { margin: 0; width: ${w}px; height: ${h}px; }
     svg { display: block; width: 100%; height: 100%; }</style>${body}`,
  );
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: fileURLToPath(file(`public/${name}`)), omitBackground: true });
}

// A tab is tiny, so the favicon is the head without a background and fills the square.
writeFileSync(file('public/favicon.svg'), `${icon(504, null)}\n`);
await shoot('aeffchen-192.png', 192, 192, rounded);
await shoot('aeffchen-512.png', 512, 512, rounded);
// Android cuts its own shape and keeps only the middle circle (80 %), iOS rounds the corners.
await shoot('aeffchen-randlos-512.png', 512, 512, icon(330, 0));
await shoot('apple-touch-icon.png', 180, 180, icon(400, 0));
await shoot('vorschau.png', 1200, 630, preview);
await browser.close();
