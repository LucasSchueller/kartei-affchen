import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/** `<server>/public` (Docker image), else `../web/dist` (local build), relative to the build directory. */
export function defaultWebRoot(fromDir: string = dirname(fileURLToPath(import.meta.url))): string {
  const candidates = [resolve(fromDir, '../public'), resolve(fromDir, '../../web/dist')];
  return candidates.find((p) => existsSync(p)) ?? (candidates[0] as string);
}
