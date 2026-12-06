import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { lernpaketJsonSchema } from './json-schema.js';

/** Repo-relative location of the published schema. */
export const SCHEMA_PATH = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '../../../docs/format/lernpaket-v1.schema.json',
);

/** Stable text of the schema file. */
export function schemaFileText(): string {
  return `${JSON.stringify(lernpaketJsonSchema(), null, 2)}\n`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  mkdirSync(dirname(SCHEMA_PATH), { recursive: true });
  writeFileSync(SCHEMA_PATH, schemaFileText());
}
