// Packs `dist-app` for the self-update of the packaged app (ADR 0043, docs/android-app.md):
//   dist/app-stand/stand.json          what the server offers, read by KarteiUpdatesPlugin.java
//   dist/app-stand/<version>-<hash>.zip the files themselves
// Runs after both builds: `vite build` empties `dist`.
import { createHash } from 'node:crypto';
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { zipSync } from 'fflate';

const web = fileURLToPath(new URL('..', import.meta.url));
const from = `${web}dist-app`;
const to = `${web}dist/app-stand`;

const files = readdirSync(from, { recursive: true, withFileTypes: true })
  .filter((f) => f.isFile())
  .map((f) => `${f.parentPath}/${f.name}`.slice(from.length + 1).replaceAll('\\', '/'))
  // Only messengers load the link preview, no device needs it.
  .filter((name) => name !== 'vorschau.png')
  .sort();
const info = JSON.parse(readFileSync(`${from}/stand.json`, 'utf8'));
// A fixed date keeps the archive the same for the same files.
const zip = zipSync(
  Object.fromEntries(files.map((name) => [name, new Uint8Array(readFileSync(`${from}/${name}`))])),
  { level: 9, mtime: new Date(2000, 0, 1) },
);
const sha256 = createHash('sha256').update(zip).digest('hex');
const file = `${info.version}-${sha256.slice(0, 12)}.zip`;

rmSync(to, { recursive: true, force: true });
mkdirSync(to, { recursive: true });
writeFileSync(`${to}/${file}`, zip);
writeFileSync(`${to}/stand.json`, JSON.stringify({ ...info, file, size: zip.length, sha256 }));
console.log(`app-stand/${file}: ${files.length} files, ${zip.length} bytes`);
