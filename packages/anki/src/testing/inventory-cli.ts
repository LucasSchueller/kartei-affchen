/**
 * `pnpm --filter @kartei/anki inventory <file>` prints counts and structure classes of an Anki
 * package. No names, no field text. Relative paths resolve against the caller's directory.
 */
import { readFileSync } from 'node:fs';
import { extname, resolve } from 'node:path';
import { readAnkiPackage } from '../reader.js';
import { formatInventory, inventory } from './inventory.js';

const arg = process.argv[2];
if (!arg) {
  console.error('Usage: pnpm --filter @kartei/anki inventory <file.apkg|file.colpkg>');
  process.exit(2);
}
const file = resolve(process.env.INIT_CWD ?? process.cwd(), arg);
try {
  const bytes = readFileSync(file);
  const data = new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const col = await readAnkiPackage(data, {
    container: extname(file).toLowerCase() === '.colpkg' ? 'colpkg' : 'apkg',
  });
  console.log(formatInventory(inventory(col, data.length)));
} catch (e) {
  const code = e instanceof Error && 'code' in e ? String((e as { code: unknown }).code) : 'ERROR';
  console.error(`Inventory failed (${code}).`);
  process.exit(1);
}
