import type { Dirent } from 'node:fs';
import { readdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import type { AuthService } from '@kartei/auth';
import { dbErrorCode } from '@kartei/db';
import { readPackageInfo, type PackageInfo } from '@kartei/format/info';
import { Hono } from 'hono';
import type { AppEnv } from './app.js';
import { requireUser, type AuthVariables } from './auth/require-user.js';

type Env = { Variables: AppEnv['Variables'] & AuthVariables };

const EXTENSION = '.lernpaket';

/**
 * File names of the offered packages. Read on every request, so the operator can swap a file
 * without a restart. A missing folder means that nothing is offered.
 */
async function packageFiles(dir: string): Promise<string[]> {
  let entries: Dirent[];
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch (e) {
    if (dbErrorCode(e) === 'ENOENT') return [];
    throw e;
  }
  return entries
    .filter((e) => e.isFile() && !e.name.startsWith('.') && e.name.endsWith(EXTENSION))
    .map((e) => e.name)
    .sort((a, b) => a.localeCompare(b, 'de'));
}

/**
 * Tells which package a file is and its version (ADR 0032), so the web app can say that a newer one
 * is available. Reads a file again only after it was swapped.
 */
function packageInfos(dir: string) {
  const known = new Map<string, { stamp: string; info: PackageInfo | null }>();
  return async (file: string, stats: { size: number; mtimeMs: number }) => {
    const stamp = `${String(stats.size)}:${String(stats.mtimeMs)}`;
    const cached = known.get(file);
    if (cached?.stamp === stamp) return cached.info;
    const info = readPackageInfo(new Uint8Array(await readFile(path.join(dir, file))));
    known.set(file, { stamp, info });
    return info;
  };
}

/**
 * `GET /api/examples` and `GET /api/examples/:file`: example decks from `EXAMPLES_DIR`, only for
 * signed-in users (ADR 0025). Nothing is imported by itself, the web app offers them for import.
 */
export function exampleRoutes(auth: Pick<AuthService, 'me'>, dir: string | null): Hono<Env> {
  const app = new Hono<Env>().basePath('/api/examples');
  app.use('*', requireUser(auth));
  const infoOf = dir === null ? null : packageInfos(dir);

  app.get('/', async (c) => {
    if (dir === null || infoOf === null) return c.json({ examples: [] });
    const examples = [];
    for (const file of await packageFiles(dir)) {
      const stats = await stat(path.join(dir, file));
      const info = await infoOf(file, stats);
      examples.push({
        file,
        name: file.slice(0, -EXTENSION.length),
        size: stats.size,
        ...(info
          ? {
              packageKey: info.key,
              rootDeckIds: info.rootDeckIds,
              version: info.version,
              createdAt: info.createdAt,
            }
          : {}),
      });
    }
    return c.json({ examples });
  });

  app.get('/:file', async (c) => {
    const file = c.req.param('file');
    // Only names from the listing are served, so the parameter never forms a path of its own.
    if (dir === null || !(await packageFiles(dir)).includes(file)) {
      return c.json({ error: 'not_found' }, 404);
    }
    const bytes = await readFile(path.join(dir, file));
    return c.body(new Uint8Array(bytes), 200, { 'Content-Type': 'application/zip' });
  });

  return app;
}
