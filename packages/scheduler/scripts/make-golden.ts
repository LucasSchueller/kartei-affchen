// Regenerates src/fixtures/golden.json. Run: pnpm --filter @kartei/scheduler make-golden
// Only run this on purpose (ts-fsrs update, adapter version bump), see ADR 0007.
import { writeFile } from 'node:fs/promises';
import { buildGolden } from '../src/fixtures/golden-cases.js';

const target = new URL('../src/fixtures/golden.json', import.meta.url);
await writeFile(target, `${JSON.stringify(await buildGolden(), null, 2)}\n`);
console.log(`wrote ${target.pathname}`);
