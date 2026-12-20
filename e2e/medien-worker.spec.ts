import { expect, test } from '@playwright/test';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { makePng } from '../packages/anki/src/testing/png.js';

// Plan M4 F9, ADR 0015 section 6: Anki images are encoded inside a module worker (no DOM),
// scaled to at most 2560 px, stored through the worker's own Dexie connection, and a second
// import encodes nothing. Runs in Chromium; WebKit with E2E_WEBKIT=1 (see playwright.config.ts).

const webDir = fileURLToPath(new URL('../apps/web/', import.meta.url));
const harnessEntry = fileURLToPath(
  new URL('../apps/web/src/import/testing/mediaWorkerHarness.ts', import.meta.url),
);

/** Bundles the harness with the app's Vite into one ES module (the worker runs it from a blob URL). */
async function bundleHarness(): Promise<string> {
  const vitePath = createRequire(webDir).resolve('vite');
  const { build } = (await import(pathToFileURL(vitePath).href)) as ViteBuild;
  const output = await build({
    configFile: false,
    root: webDir,
    logLevel: 'silent',
    build: {
      write: false,
      minify: false,
      lib: { entry: harnessEntry, formats: ['es'], fileName: 'harness' },
    },
  });
  const outputs = (Array.isArray(output) ? output : [output]) as { output?: BundleChunk[] }[];
  const chunks = outputs.flatMap((o) => o.output ?? []);
  const entry = chunks.find((c) => c.type === 'chunk' && c.isEntry);
  if (!entry?.code || chunks.length !== 1) throw new Error('expected one bundled worker chunk');
  return entry.code;
}

/** Shape of `HarnessResponse` in the harness (kept local: the root project cannot resolve the app). */
interface HarnessResponse {
  hasDocument: boolean;
  runs: {
    encodeCalls: number;
    results: ({ mediaId: string; mime: string; originalWidth?: number } | null)[];
    stats: Record<string, number>;
  }[];
  stored: Record<string, { type: string; width: number; height: number }>;
}

/** The part of Vite's API used here (Vite is a dependency of the web app, not of the root). */
interface ViteBuild {
  build: (config: object) => Promise<unknown>;
}

interface BundleChunk {
  type: string;
  isEntry?: boolean;
  code?: string;
}

let harness = '';
test.beforeAll(async () => {
  harness = await bundleHarness();
});

test('encodes an Anki PNG in a worker, at most 2560 px, once per content', async ({
  page,
  browserName,
}) => {
  await page.goto('/');
  const big = makePng(3000, 1500); // larger than MAX_IMAGE_EDGE, scaled down
  const small = makePng(16, 12, [200, 40, 40]);
  const files = { 'gross.png': big, 'gross-kopie.png': big, 'mitose bild.png': small };

  const response = await page.evaluate(
    async ({ code, files: raw }) => {
      const worker = new Worker(
        URL.createObjectURL(new Blob([code], { type: 'text/javascript' })),
        {
          type: 'module',
        },
      );
      const files = Object.fromEntries(
        Object.entries(raw).map(([name, bytes]) => [name, new Uint8Array(bytes)]),
      );
      const names = ['gross.png', 'gross-kopie.png', 'mitose%20bild.png', 'fehlt.png'];
      return new Promise<unknown>((resolve) => {
        worker.onmessage = (e: MessageEvent) => resolve(e.data);
        worker.onerror = (e) => resolve({ error: e.message });
        worker.postMessage({ files, names });
      });
    },
    {
      code: harness,
      files: Object.fromEntries(Object.entries(files).map(([n, b]) => [n, [...b]])),
    },
  );

  expect(response).not.toHaveProperty('error');
  const { hasDocument, runs, stored } = response as HarnessResponse;
  expect(hasDocument).toBe(false);

  const [first, second] = runs;
  expect(first?.encodeCalls).toBe(2); // big once (two names), small once
  expect(first?.stats).toEqual({ added: 2, existing: 1, missing: 1, svg: 0, rejected: 0 });
  expect(second?.encodeCalls).toBe(0);
  expect(second?.results).toEqual(first?.results);

  const [gross, kopie, mitose, fehlt] = first?.results ?? [];
  expect(kopie?.mediaId).toBe(gross?.mediaId);
  expect(fehlt).toBeNull();
  expect(gross).toMatchObject({ originalWidth: 3000, originalHeight: 1500 });

  // Chromium encodes WebP; Safari has no WebP encoder and keeps PNG for (possibly) transparent input.
  const expectedTypes = browserName === 'webkit' ? ['image/webp', 'image/png'] : ['image/webp'];
  const bigStored = stored[gross?.mediaId ?? ''];
  expect(expectedTypes).toContain(bigStored?.type);
  expect(gross?.mime).toBe(bigStored?.type);
  expect(bigStored).toMatchObject({ width: 2560, height: 1280 });
  expect(stored[mitose?.mediaId ?? '']).toMatchObject({ width: 16, height: 12 });
  expect(Object.keys(stored)).toHaveLength(2);
});
