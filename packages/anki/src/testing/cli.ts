/**
 * `pnpm --filter @kartei/anki fixtures [dir]` writes all test packages to `dir`
 * (default `.fixtures/`, git-ignored).
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildFixtures } from './fixtures.js';
import { buildRichFixtures } from './fixtures.rich.js';

const outDir = process.argv[2] ?? '.fixtures';
mkdirSync(outDir, { recursive: true });
const all = { ...(await buildFixtures()), ...(await buildRichFixtures()) };
for (const [name, data] of Object.entries(all)) {
  const ext = name.startsWith('colpkg') ? 'colpkg' : 'apkg';
  const file = join(outDir, `${name}.${ext}`);
  writeFileSync(file, data);
  console.log(`${file} (${data.length} bytes)`);
}
